import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PAYMENT_METHODS } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

/**
 * Label + control + error line, the same pattern as DealerForm's `Field`, with an optional hint
 * shown while there is no error.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.id - id of the control the label points at
 * @param {string} [props.error]
 * @param {React.ReactNode} [props.hint]
 * @param {string} [props.className]
 * @param {React.ReactNode} props.children
 */
export function FormField({ label, id, error, hint, className, children }) {
  return (
    <div className={cn('space-y-2', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : (
        hint && <p className="text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  )
}

/**
 * Payment-method picker (Cash / UPI / Bank transfer / Cheque / Other). Optional: `''` shows the
 * placeholder and is sent as `null`.
 *
 * @param {object} props
 * @param {string} props.id
 * @param {string} props.value
 * @param {(value: string) => void} props.onChange
 */
export function MethodSelect({ id, value, onChange }) {
  return (
    <Select value={value ?? ''} onValueChange={onChange}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={t('Choose (optional)')} />
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_METHODS.map((m) => (
          <SelectItem key={m.value} value={m.value}>
            {m.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
