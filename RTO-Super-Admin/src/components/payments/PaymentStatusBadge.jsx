import { Badge } from '@/components/ui/badge'
import { STATUS_COLORS } from '@/lib/constants'
import { LOAN_STATE_META, PAYMENT_STATUS_META } from '@/lib/payments'
import { cn } from '@/lib/utils'

/**
 * A vehicle's overall payment state as a pill: Settled (success), Pending (warning) or Overdue
 * (destructive). Renders nothing for `NONE` (no prices yet) or a missing status, so callers can
 * drop it in unconditionally.
 *
 * @param {object} props
 * @param {'NONE'|'SETTLED'|'PENDING'|'OVERDUE'|null|undefined} props.status
 * @param {string} [props.className]
 */
export function PaymentStatusBadge({ status, className }) {
  const meta = PAYMENT_STATUS_META[status]
  if (!meta) return null
  return (
    <Badge variant={meta.variant} className={cn('whitespace-nowrap normal-case', className)}>
      {meta.label}
    </Badge>
  )
}

/**
 * How much of a bank loan has come in: Pending (warning), Part paid (primary) or Settled (success).
 *
 * @param {object} props
 * @param {'PENDING'|'PART_PAID'|'SETTLED'|null|undefined} props.state
 * @param {string} [props.className]
 */
export function LoanStateBadge({ state, className }) {
  const meta = LOAN_STATE_META[state]
  if (!meta) return null
  return (
    <Badge
      variant={meta.variant}
      className={cn('whitespace-nowrap normal-case', meta.statusColor && STATUS_COLORS[meta.statusColor], className)}
    >
      {meta.label}
    </Badge>
  )
}
