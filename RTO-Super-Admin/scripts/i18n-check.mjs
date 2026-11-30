#!/usr/bin/env node
/**
 * Language check (see src/i18n/README.md).
 *
 *   npm run i18n:check                      # whole app: missing Gujarati entries + `t` name clashes
 *   npm run i18n:check -- src/pages/Ledger.jsx src/components/payments
 *   npm run i18n:check -- --untranslated src/pages/Ledger.jsx   # also list English text not in t()
 *   npm run i18n:check -- --strict          # exit 1 when anything is missing or clashes
 *
 * Uses @babel/core (installed with @vitejs/plugin-react) to read the code, so it sees every t()/tn()
 * call, wherever it is.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseSync, traverse } from '@babel/core'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const args = process.argv.slice(2)
const flags = new Set(args.filter((a) => a.startsWith('--')))
const targets = args.filter((a) => !a.startsWith('--'))
const showUntranslated = flags.has('--untranslated')
const strict = flags.has('--strict')

const SKIP_DIRS = new Set(['stories', 'i18n'])
function listFiles(path) {
  const abs = resolve(ROOT, path)
  const st = statSync(abs)
  if (st.isFile()) return /\.(jsx?|mjs)$/.test(abs) ? [abs] : []
  return readdirSync(abs).flatMap((name) => {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) return []
    return listFiles(join(abs, name))
  })
}

const files = (targets.length ? targets : ['src']).flatMap(listFiles)
// Each dictionary file is loaded on its own, so one half-written file (another person editing it) only
// skips that file instead of stopping the whole check. common.js last, like gu/index.js.
const GU_DIR = join(ROOT, 'src/i18n/gu')
const dictFiles = readdirSync(GU_DIR)
  .filter((f) => f.endsWith('.js') && f !== 'index.js')
  .sort((a, b) => (a === 'common.js') - (b === 'common.js'))
const dictionary = {}
for (const f of dictFiles) {
  try {
    Object.assign(dictionary, (await import(pathToFileURL(join(GU_DIR, f)).href)).default)
  } catch (err) {
    console.error(`! src/i18n/gu/${f} could not be loaded (skipped): ${err.message}`)
  }
}

// Text that is clearly not shown to a person: enum values, keys, classes, paths, formats.

const LETTERS = /[A-Za-z]{2,}/
const TEXT_PROPS = new Set([
  'label', 'title', 'description', 'placeholder', 'message', 'emptyText', 'hint', 'helper', 'helperText',
  'text', 'subtitle', 'heading', 'tooltip', 'confirmText', 'cancelText', 'confirmLabel', 'cancelLabel',
  'errorMessage', 'successMessage', 'caption', 'summary', 'short', 'long', 'empty', 'question',
])
const TEXT_ATTRS = new Set([
  'placeholder', 'title', 'aria-label', 'alt', 'label', 'description', 'emptyText', 'hint', 'confirmText',
  'cancelText', 'confirmLabel', 'cancelLabel', 'message', 'subtitle', 'heading', 'tooltip', 'text',
  'aria-description', 'aria-valuetext',
])
const ZOD_METHODS = new Set(['min', 'max', 'length', 'email', 'regex', 'refine', 'nonempty', 'url', 'uuid', 'gte', 'lte', 'gt', 'lt', 'positive', 'int', 'superRefine', 'startsWith', 'endsWith', 'includes'])

const CLASS_TOKEN = /^[a-z0-9:/[\]().%!_.-]+$/
const looksLikeText = (s) => {
  const v = s.trim()
  if (!v || !LETTERS.test(v)) return false
  if (/^[A-Z0-9_]+$/.test(v) || /^(https?:|\/|#|\.)/.test(v)) return false // ENUM, URL, path, colour
  const words = v.split(/\s+/)
  if (!/^[A-Z]/.test(v) && words.every((w) => CLASS_TOKEN.test(w))) {
    // Lower-case tokens: an identifier or a class list ("flex items-center"), unless it reads as a sentence.
    if (words.length === 1 || words.some((w) => /[-:[\]]/.test(w))) return false
  }
  return true
}

const missing = []
const dynamic = []
const clashes = []
const untranslated = []
let callCount = 0

function isTCall(node) {
  return node?.type === 'CallExpression' && node.callee.type === 'Identifier' && ['t', 'tn', 'tc'].includes(node.callee.name)
}

function insideTCall(path) {
  return Boolean(path.findParent((p) => isTCall(p.node)))
}

function insideNonTextCall(path) {
  // cn('…'), clsx, queryKey arrays, comparisons etc. — a string inside any other call is not shown text
  // unless it is a toast/alert argument.
  const call = path.findParent((p) => p.isCallExpression())
  if (!call) return false
  const callee = call.node.callee
  const name = callee.type === 'Identifier' ? callee.name : callee.type === 'MemberExpression' && callee.property.type === 'Identifier' ? callee.property.name : ''
  return !['toast', 'alert', 'confirm', 'Error', 'setError', 'push'].includes(name)
}

for (const file of files) {
  const code = readFileSync(file, 'utf8')
  const rel = relative(ROOT, file)
  let ast
  try {
    ast = parseSync(code, {
      filename: file,
      babelrc: false,
      configFile: false,
      sourceType: 'module',
      parserOpts: { plugins: ['jsx'] },
    })
  } catch (err) {
    console.error(`✗ ${rel}: cannot parse — ${err.message}`)
    process.exitCode = 1
    continue
  }

  let importsT = false
  traverse(ast, {
    ImportDeclaration(path) {
      if (path.node.source.value === '@/i18n' || path.node.source.value.endsWith('/i18n')) {
        if (path.node.specifiers.some((s) => ['t', 'tn', 'tc'].includes(s.local?.name))) importsT = true
      }
    },
  })

  traverse(ast, {
    CallExpression(path) {
      if (!isTCall(path.node)) return
      callCount++
      const line = path.node.loc?.start.line
      // tc(context, text) looks up 'context|text'.
      const isTc = path.node.callee.name === 'tc'
      const ctx = isTc ? path.node.arguments[0] : null
      if (isTc && ctx?.type !== 'StringLiteral') {
        dynamic.push({ file: rel, line, key: 'tc() context must be a plain string' })
        return
      }
      const arg = isTc ? { ...path.node.arguments[1] } : path.node.arguments[0]
      if (isTc && arg?.type === 'StringLiteral') arg.value = `${ctx.value}|${arg.value}`
      if (arg?.type === 'StringLiteral') {
        if (!(arg.value in dictionary)) missing.push({ file: rel, line, key: arg.value })
      } else if (arg?.type === 'TemplateLiteral') {
        if (arg.expressions.length) dynamic.push({ file: rel, line, key: code.slice(arg.start, arg.end) })
        else {
          const key = arg.quasis[0].value.cooked
          if (!(key in dictionary)) missing.push({ file: rel, line, key })
        }
      }
    },
    'Function|CatchClause|VariableDeclarator'(path) {
      if (!importsT) return
      const ids = path.isVariableDeclarator() ? [path.node.id] : path.isCatchClause() ? [path.node.param] : path.node.params
      for (const id of ids) {
        if (id?.type === 'Identifier' && ['t', 'tn', 'tc'].includes(id.name)) {
          clashes.push({ file: rel, line: id.loc?.start.line })
        }
      }
    },
    JSXText(path) {
      if (!showUntranslated) return
      const v = path.node.value.replace(/\s+/g, ' ').trim()
      if (LETTERS.test(v)) untranslated.push({ file: rel, line: path.node.loc?.start.line, text: v })
    },
    JSXAttribute(path) {
      if (!showUntranslated) return
      const name = path.node.name.type === 'JSXIdentifier' ? path.node.name.name : ''
      const val = path.node.value
      if (TEXT_ATTRS.has(name) && val?.type === 'StringLiteral' && LETTERS.test(val.value)) {
        untranslated.push({ file: rel, line: val.loc?.start.line, text: `${name}="${val.value}"` })
      }
    },
    StringLiteral(path) {
      if (!showUntranslated || insideTCall(path)) return
      const v = path.node.value
      if (!LETTERS.test(v)) return
      const parent = path.parent
      const line = path.node.loc?.start.line
      // { label: 'Sold' } and toast({ title: '…' })
      if (parent.type === 'ObjectProperty' && parent.value === path.node) {
        const key = parent.key.type === 'Identifier' ? parent.key.name : parent.key.value
        if (TEXT_PROPS.has(key) && looksLikeText(v)) untranslated.push({ file: rel, line, text: `${key}: '${v}'` })
        return
      }
      // z.string().min(1, 'Name is required')
      if (parent.type === 'CallExpression' && parent.callee.type === 'MemberExpression' && ZOD_METHODS.has(parent.callee.property.name) && parent.arguments.includes(path.node) && /\s/.test(v)) {
        untranslated.push({ file: rel, line, text: `${parent.callee.property.name}(… '${v}')` })
        return
      }
      // new Error('…') shown to the user
      if (parent.type === 'NewExpression' && parent.callee.name === 'Error') {
        untranslated.push({ file: rel, line, text: `new Error('${v}')` })
        return
      }
      // {cond ? 'Yes' : 'No'} inside JSX children
      const container = path.findParent((p) => p.isJSXExpressionContainer())
      if (container && (container.parent.type === 'JSXElement' || container.parent.type === 'JSXFragment') && !insideNonTextCall(path) && looksLikeText(v)) {
        untranslated.push({ file: rel, line, text: `{'${v}'}` })
      }
    },
  })
}

const byFile = (list, fmt) => {
  const groups = new Map()
  for (const item of list) {
    if (!groups.has(item.file)) groups.set(item.file, [])
    groups.get(item.file).push(item)
  }
  for (const [file, items] of groups) {
    console.log(`  ${file}`)
    for (const item of items) console.log(`    ${item.line}: ${fmt(item)}`)
  }
}

const digitValues = Object.entries(dictionary).filter(([, v]) => /[0-9]/.test(v))

console.log(`Checked ${files.length} files · ${callCount} t()/tn() calls · ${Object.keys(dictionary).length} Gujarati entries`)
if (missing.length) {
  console.log(`\n✗ ${missing.length} text(s) with no Gujarati entry:`)
  byFile(missing, (m) => JSON.stringify(m.key))
}
if (clashes.length) {
  console.log(`\n✗ ${clashes.length} variable(s) named t/tn in files that import t — rename them:`)
  byFile(clashes, () => 't / tn used as a variable or parameter')
}
if (dynamic.length) {
  console.log(`\n! ${dynamic.length} t() call(s) with a built key (use {placeholders} instead):`)
  byFile(dynamic, (d) => d.key)
}
if (digitValues.length) {
  console.log(`\n! ${digitValues.length} Gujarati entr(ies) contain 0–9 digits (pass numbers as {placeholders}):`)
  for (const [k] of digitValues.slice(0, 30)) console.log(`    ${JSON.stringify(k)}`)
}
if (showUntranslated) {
  if (untranslated.length) {
    console.log(`\n? ${untranslated.length} English text(s) not wrapped in t() (check each; some are not shown text):`)
    byFile(untranslated, (u) => u.text)
  } else console.log('\n✓ No unwrapped English text found')
}
if (!missing.length && !clashes.length) console.log('\n✓ Every t() text has a Gujarati entry')
if (strict && (missing.length || clashes.length)) process.exitCode = 1
