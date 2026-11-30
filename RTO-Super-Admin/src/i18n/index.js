import { Fragment, createElement, isValidElement } from 'react'

/**
 * App language (English / Gujarati).
 *
 * The English text in the code IS the key: `t('Save references')` returns the Gujarati entry from
 * `./gu/*.js` when Gujarati is chosen, and the English text otherwise (also when an entry is missing).
 *
 * The language is read once at startup. `main.jsx` awaits `loadLanguage()` before it imports the app,
 * so `t()` also works at module level (column lists, Zod messages, constants). Changing the language
 * saves it in this browser and reloads the page — nothing has to re-render on the fly.
 *
 * See `src/i18n/README.md` for the rules and the Gujarati glossary.
 */

const STORAGE_KEY = 'app.language'

/** The languages offered in the language dropdown (label is always shown in its own script). */
export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'gu', label: 'ગુજરાતી' },
]

const SUPPORTED = new Set(LANGUAGES.map((l) => l.code))

function readStoredLanguage() {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY)
    return SUPPORTED.has(v) ? v : 'en'
  } catch {
    return 'en'
  }
}

let current = typeof window === 'undefined' ? 'en' : readStoredLanguage()
let dictionary = {}

/** Dev aid: English keys asked for in Gujarati mode that have no entry (`window.__i18nMissing`). */
const missing = import.meta.env?.DEV && typeof window !== 'undefined' ? (window.__i18nMissing = new Set()) : null

/** Current language code: `'en'` (default) or `'gu'`. */
export function getLanguage() {
  return current
}

/** True when the app runs in Gujarati. */
export function isGujarati() {
  return current === 'gu'
}

/**
 * Loads the dictionary of the saved language. Call (and await) once, before the app modules load.
 * A failed load falls back to English so the app always starts.
 */
export async function loadLanguage() {
  if (current === 'gu') {
    try {
      dictionary = (await import('./gu/index.js')).default
    } catch {
      current = 'en'
      dictionary = {}
    }
  }
  if (typeof document !== 'undefined') document.documentElement.lang = current
}

/** Saves the language in this browser and reloads the page so every screen picks it up. */
export function setLanguage(code) {
  if (!SUPPORTED.has(code) || code === current) return
  try {
    window.localStorage.setItem(STORAGE_KEY, code)
  } catch {
    // Storage blocked (private mode): the choice can't be remembered, so there is nothing to reload into.
    return
  }
  window.location.reload()
}

const GU_DIGITS = ['૦', '૧', '૨', '૩', '૪', '૫', '૬', '૭', '૮', '૯']

/**
 * Shown numbers in the current language: 0–9 become ૦–૯ in Gujarati. Use it for amounts, counts and
 * dates on screen — NOT for identifiers (vehicle numbers, mobile numbers, OTPs, IDs) or input values.
 */
export function localDigits(value) {
  if (value === null || value === undefined) return ''
  const s = String(value)
  return current === 'gu' ? s.replace(/[0-9]/g, (d) => GU_DIGITS[d]) : s
}

/** `Intl` locale for dates/times: Gujarati month names + Gujarati digits, or English (India). */
export function getDateLocale() {
  return current === 'gu' ? 'gu-IN-u-nu-gujr' : 'en-IN'
}

function lookup(text) {
  if (current !== 'gu') return text
  const hit = dictionary[text]
  if (hit) return hit
  if (missing && text) missing.add(text)
  return text
}

const PLACEHOLDER = /\{(\w+)\}/g

function formatVar(value) {
  // Numbers are shown in the current digits; strings (names, vehicle numbers, pre-formatted money) as is.
  return typeof value === 'number' ? localDigits(value) : value
}

/**
 * Translates `text` (the English text is the key). `{name}` placeholders are filled from `vars`;
 * number values are shown in the current digits. Non-string input is returned unchanged.
 *
 * @example t('Up to {amount}', { amount: formatMoney(max) })
 * @param {string} text
 * @param {Record<string, string|number>} [vars]
 * @returns {string}
 */
export function t(text, vars) {
  if (typeof text !== 'string') return text
  const out = lookup(text)
  if (!vars) return out
  return out.replace(PLACEHOLDER, (m, key) => (key in vars ? String(formatVar(vars[key]) ?? '') : m))
}

/**
 * `t()` for a word whose meaning depends on where it is shown. English shows `text` unchanged; Gujarati
 * uses the dictionary entry `'<context>|<text>'` (e.g. `'document side|Back'` → પાછળની બાજુ, while plain
 * `'Back'` stays પાછા). A missing context entry shows the English text.
 *
 * @example tc('document side', 'Back')
 * @param {string} context
 * @param {string} text
 * @param {Record<string, string|number>} [vars]
 * @returns {string}
 */
export function tc(context, text, vars) {
  if (current !== 'gu') return t(text, vars)
  const key = `${context}|${text}`
  const hit = dictionary[key]
  if (!hit && missing) missing.add(key)
  const out = hit || text
  return vars ? out.replace(PLACEHOLDER, (m, k) => (k in vars ? String(formatVar(vars[k]) ?? '') : m)) : out
}

/**
 * Like `t()`, but placeholders can be React elements, e.g. a bold name inside a sentence.
 * Returns a React node.
 *
 * @example tn('Revoke {name} to reopen it.', { name: <strong>{buyerName}</strong> })
 */
export function tn(text, vars) {
  const out = lookup(text)
  if (!vars) return out
  const parts = []
  let last = 0
  let index = 0
  out.replace(PLACEHOLDER, (m, key, offset) => {
    if (offset > last) parts.push(out.slice(last, offset))
    const value = key in vars ? formatVar(vars[key]) : m
    parts.push(isValidElement(value) ? createElement(Fragment, { key: `v${index++}` }, value) : String(value ?? ''))
    last = offset + m.length
    return m
  })
  if (last < out.length) parts.push(out.slice(last))
  return createElement(Fragment, null, ...parts)
}
