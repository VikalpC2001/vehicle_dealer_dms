import { useState } from 'react'
import { Check, Pencil, RotateCcw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { CATALOG_LABEL_MAX, catalogLabel } from '@/components/access/accessShared'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

/**
 * One row of the super-admin permission list (a module, page or action): the shown name with inline
 * rename and "Reset" back to the name from the code, the code itself, extra details (`meta`), and the
 * on/off switch.
 *
 * @param {object} props
 * @param {'module'|'page'|'action'} props.kind
 * @param {{ label: string, defaultLabel: string, code: string, isActive: boolean }} props.row
 * @param {React.ReactNode} [props.meta] - Badges / details shown under the name.
 * @param {string|null} [props.hiddenReason] - Why the row is hidden anyway (its parent is off).
 * @param {boolean} [props.pending] - A change of this row is being saved.
 * @param {(payload: { label?: string|null, isActive?: boolean }) => Promise<unknown>} props.onChange
 * @param {string} [props.className]
 */
export function CatalogRow({ kind, row, meta, hiddenReason, pending, onChange, className }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const renamed = row.label !== row.defaultLabel
  const shown = catalogLabel(row)

  const startEdit = () => {
    setValue(row.label)
    setEditing(true)
  }

  const save = async () => {
    const next = value.trim()
    if (next === row.label) {
      setEditing(false)
      return
    }
    try {
      // An empty name, or the name from the code, means "no rename".
      await onChange({ label: !next || next === row.defaultLabel ? null : next })
      setEditing(false)
    } catch {
      // The page shows the error toast; keep the box open so the text is not lost.
    }
  }

  const onKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      save()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setEditing(false)
    }
  }

  return (
    <div
      className={cn(
        'flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        (!row.isActive || hiddenReason) && 'bg-muted/40',
        className
      )}
    >
      <div className={cn('min-w-0 flex-1 space-y-1', !row.isActive && 'opacity-70')}>
        {editing ? (
          <div className="flex items-center gap-1">
            <Input
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={onKeyDown}
              maxLength={CATALOG_LABEL_MAX}
              autoFocus
              disabled={pending}
              aria-label={t('New name for {name}', { name: shown })}
              className="h-9 max-w-sm"
            />
            <Button size="icon" className="h-9 w-9 shrink-0" onClick={save} disabled={pending} aria-label={t('Save name')}>
              <Check className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={() => setEditing(false)}
              disabled={pending}
              aria-label={t('Cancel')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={cn(kind === 'module' ? 'font-semibold' : kind === 'page' ? 'font-medium' : 'text-sm')}>
              {shown}
            </span>
            <code className="font-mono text-xs text-muted-foreground">{row.code}</code>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={startEdit}
              disabled={pending}
              aria-label={t('Rename {name}', { name: shown })}
              title={t('Rename')}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            {renamed && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={() => onChange({ label: null }).catch(() => {})}
                disabled={pending}
                title={t('Back to “{name}”', { name: t(row.defaultLabel) })}
              >
                <RotateCcw className="h-3.5 w-3.5" /> {t('Reset')}
              </Button>
            )}
          </div>
        )}
        {renamed && !editing && (
          <p className="text-xs text-muted-foreground">{t('Name in the code: {name}', { name: t(row.defaultLabel) })}</p>
        )}
        {meta && <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">{meta}</div>}
        {hiddenReason && <p className="text-xs text-warning">{hiddenReason}</p>}
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <span className="text-xs text-muted-foreground">{row.isActive ? t('On') : t('Off')}</span>
        <Switch
          checked={row.isActive}
          disabled={pending}
          onCheckedChange={(checked) => onChange({ isActive: checked }).catch(() => {})}
          aria-label={t('Show {name} to firms', { name: shown })}
        />
      </div>
    </div>
  )
}
