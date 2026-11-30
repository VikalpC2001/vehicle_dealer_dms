import { useState } from 'react'
import { CalendarRange } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { DATE_PRESETS, presetRange, startOfDay, endOfDay, parseLocalDate } from '@/lib/dateRanges'
import { t } from '@/i18n'

/**
 * Analytics date-range filter with quick presets (Today/Yesterday/Tomorrow, This/Last week,
 * This/Last month, This/Last year) + Custom (two date inputs) + All time. Calls `onChange(range)` where
 * `range` is `null` (All time) or `{ from: Date, to: Date, label: string }` (inclusive).
 *
 * It starts on `defaultPreset` (All time unless set) and does not report that first value: start the
 * page's own state from `presetRange(defaultPreset)` so both agree.
 *
 * @param {object} props
 * @param {(range: {from: Date, to: Date, label: string} | null) => void} props.onChange
 * @param {string} [props.defaultPreset] - Preset key shown first, e.g. `'thisYear'`.
 */
export function DateRangePicker({ onChange, defaultPreset = 'all' }) {
  const [preset, setPreset] = useState(defaultPreset)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  const emitCustom = (fromStr, toStr) => {
    let from = parseLocalDate(fromStr)
    let to = parseLocalDate(toStr)
    if (!from || !to) {
      onChange(null) // incomplete custom range → show all until both dates are set
      return
    }
    if (from > to) [from, to] = [to, from] // tolerate reversed inputs
    onChange({ from: startOfDay(from), to: endOfDay(to), label: t('Custom') })
  }

  const handlePreset = (key) => {
    setPreset(key)
    if (key === 'custom') {
      emitCustom(customFrom, customTo)
      return
    }
    onChange(presetRange(key))
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <CalendarRange className="h-4 w-4 shrink-0 text-muted-foreground" />
      <Select value={preset} onValueChange={handlePreset}>
        <SelectTrigger className="w-40" aria-label={t('Date range')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {DATE_PRESETS.map((p) => (
            <SelectItem key={p.key} value={p.key}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={customFrom}
            max={customTo || undefined}
            onChange={(e) => {
              setCustomFrom(e.target.value)
              emitCustom(e.target.value, customTo)
            }}
            className="w-40"
            aria-label={t('From date')}
          />
          <span className="text-sm text-muted-foreground">{t('to')}</span>
          <Input
            type="date"
            value={customTo}
            min={customFrom || undefined}
            onChange={(e) => {
              setCustomTo(e.target.value)
              emitCustom(customFrom, e.target.value)
            }}
            className="w-40"
            aria-label={t('To date')}
          />
        </div>
      )}
    </div>
  )
}
