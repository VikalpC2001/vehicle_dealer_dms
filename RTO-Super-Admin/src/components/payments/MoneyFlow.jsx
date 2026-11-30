import { ArrowDown, ArrowUp } from 'lucide-react'
import { formatMoney } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

/**
 * The one look for which way money moves, used across the payment screens:
 * - `out` — the dealer pays (to a seller; "still to pay"): a debit, red, arrow up.
 * - `in`  — the dealer receives (from a buyer or bank; "still to receive"): a credit, green, arrow down.
 * `partyFlow(party)` in `@/lib/payments` maps a payment party to its direction.
 */
const FLOW = {
  out: { Icon: ArrowUp, text: 'text-destructive', chip: 'bg-destructive/10 text-destructive', word: t('Debit') },
  in: { Icon: ArrowDown, text: 'text-success', chip: 'bg-success/10 text-success', word: t('Credit') },
}

const flowOf = (direction) => FLOW[direction] ?? FLOW.in

/**
 * Round badge with the direction arrow.
 *
 * @param {object} props
 * @param {'in'|'out'} props.direction
 * @param {boolean} [props.muted] - Grey (nothing pending, or a voided payment).
 * @param {string} [props.className] - Size overrides (default 28px).
 */
export function FlowIcon({ direction, muted = false, className }) {
  const { Icon, chip } = flowOf(direction)
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
        muted ? 'bg-muted text-muted-foreground' : chip,
        className
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </span>
  )
}

/**
 * An amount with its arrow, in the direction colour. Screen readers hear "Credit" / "Debit" first.
 *
 * @param {object} props
 * @param {'in'|'out'} props.direction
 * @param {number|string} props.amount
 * @param {boolean} [props.muted] - Grey instead of red/green.
 * @param {boolean} [props.strike] - Struck through (voided).
 * @param {string} [props.className]
 */
export function FlowAmount({ direction, amount, muted = false, strike = false, className }) {
  const { Icon, text, word } = flowOf(direction)
  return (
    // `relative` keeps the screen-reader word positioned inside this span: an absolutely positioned
    // `sr-only` with no positioned ancestor sits on the page itself, and inside a scrolling tab panel it
    // made the WHOLE page scroll (vehicle Payments tab).
    <span
      className={cn(
        'relative inline-flex items-center gap-1 whitespace-nowrap font-semibold tabular-nums',
        muted ? 'text-muted-foreground' : text,
        strike && 'line-through',
        className
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="sr-only">{word} </span>
      {formatMoney(amount)}
    </span>
  )
}

/**
 * The word "Credit" or "Debit" in the direction colour.
 *
 * @param {object} props
 * @param {'in'|'out'} props.direction
 * @param {boolean} [props.muted]
 * @param {string} [props.className]
 */
export function FlowWord({ direction, muted = false, className }) {
  const { text, word } = flowOf(direction)
  return <span className={cn('text-xs font-medium', muted ? 'text-muted-foreground' : text, className)}>{word}</span>
}
