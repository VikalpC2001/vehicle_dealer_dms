import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { FlowIcon } from '@/components/payments/MoneyFlow'
import { paymentService } from '@/services/paymentService'
import { formatMoney } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

const vehicles = (n) => (n === 1 ? t('{count} vehicle', { count: 1 }) : t('{count} vehicles', { count: n ?? 0 }))

/**
 * The three dealer-wide money totals — to pay sellers (red ↑), from buyers (green ↓, with what is
 * overdue) and from banks (green ↓) — from `GET /process-payments/overview` (query `['payments-overview']`).
 *
 * Two modes: `linked` cards are links into `/dealer/payments?tab=…` (dashboard); otherwise they are
 * buttons that call `onSelect(tab)` and highlight `activeTab` (the Payments page itself).
 *
 * @param {object} props
 * @param {boolean} [props.linked]
 * @param {'sellers'|'buyers'|'banks'} [props.activeTab]
 * @param {(tab: 'sellers'|'buyers'|'banks') => void} [props.onSelect]
 * @param {string} [props.className]
 */
export function PaymentOverviewCards({ linked = false, activeTab, onSelect, className }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['payments-overview'],
    queryFn: () => paymentService.getOverview(),
  })

  if (isError) return null

  const cards = [
    {
      tab: 'sellers',
      label: t('To pay sellers'),
      direction: 'out',
      amount: data?.toPay?.amount,
      sub: vehicles(data?.toPay?.count),
    },
    {
      tab: 'buyers',
      label: t('From buyers'),
      direction: 'in',
      amount: data?.fromBuyers?.amount,
      sub: vehicles(data?.fromBuyers?.count),
      overdue:
        data?.fromBuyers?.overdueCount > 0
          ? t('{count} overdue · {amount}', { count: data.fromBuyers.overdueCount, amount: formatMoney(data.fromBuyers.overdueAmount) })
          : null,
    },
    {
      tab: 'banks',
      label: t('From banks'),
      direction: 'in',
      amount: data?.fromBanks?.amount,
      sub: vehicles(data?.fromBanks?.count),
    },
  ]

  return (
    <div className={cn('grid grid-cols-1 gap-4 sm:grid-cols-3', className)}>
      {cards.map((card, index) => {
        const open = Number(card.amount ?? 0) > 0
        const active = !linked && activeTab === card.tab
        const body = (
          <Card className={cn('h-full transition-colors hover:border-primary/50', active && 'border-primary ring-1 ring-primary')}>
            <CardContent className="flex items-center gap-3 p-5">
              <FlowIcon direction={card.direction} className="h-11 w-11 [&>svg]:h-5 [&>svg]:w-5" />
              <div className="min-w-0">
                <p className="truncate text-xs text-muted-foreground">{card.label}</p>
                {isLoading ? (
                  <Skeleton className="mt-1 h-7 w-28" />
                ) : (
                  <p
                    className={cn(
                      'truncate text-xl font-bold leading-tight tabular-nums',
                      open && (card.direction === 'out' ? 'text-destructive' : 'text-success')
                    )}
                    title={formatMoney(card.amount)}
                  >
                    {formatMoney(card.amount)}
                  </p>
                )}
                {!isLoading && (
                  <p className="truncate text-xs text-muted-foreground">
                    {card.sub}
                    {card.overdue && <span className="font-medium text-destructive"> · {card.overdue}</span>}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        )
        const itemClass =
          'block h-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
        return (
          <motion.div
            key={card.tab}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.06, duration: 0.35 }}
          >
            {linked ? (
              <Link to={`/dealer/payments?tab=${card.tab}`} className={itemClass}>
                {body}
              </Link>
            ) : (
              <button type="button" onClick={() => onSelect?.(card.tab)} aria-pressed={active} className={cn(itemClass, 'w-full')}>
                {body}
              </button>
            )}
          </motion.div>
        )
      })}
    </div>
  )
}
