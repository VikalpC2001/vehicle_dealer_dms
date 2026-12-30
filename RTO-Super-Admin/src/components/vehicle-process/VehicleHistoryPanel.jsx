import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { History } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import { DataTable } from '@/components/tables/DataTable'
import { vehicleHistoryService } from '@/services/vehicleHistoryService'
import { getErrorMessage } from '@/lib/authErrors'
import { useMoneyVisibility } from '@/hooks/useAccess'
import { formatDate } from '@/lib/utils'
import { localDigits, t } from '@/i18n'

/** 2-decimal INR formatter (the shared `formatCurrency` is whole-rupee). */
const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatMoney = (n) => localDigits(inr.format(Number(n ?? 0)))

/** A 404 (code 4047) means the dealer has no recorded history for this vehicle. */
const isNotFound = (error) => error?.response?.status === 404 || error?.response?.data?.code === 4047

const signedClass = (value) =>
  value == null
    ? 'text-sm font-semibold text-muted-foreground'
    : value >= 0
      ? 'text-sm font-semibold text-success'
      : 'text-sm font-semibold text-destructive'

/**
 * Vehicle history for one registration number — the dealer's buy/sell timeline across ALL their
 * processes for the vehicle, plus a profit summary and cross-dealer "changed hands" info. Reuses the
 * shipped `GET /vehicles/history` feature; rendered inside the History tab of the process detail page.
 * Money follows the user's switches (the API sends hidden figures as null): a BUY amount needs the
 * purchase price, a SELL amount the sale price, and the totals need profit.
 *
 * @param {object} props
 * @param {string} props.registrationNumber
 * @param {string} [props.currentProcessId] Highlighted in the timeline as "This process".
 */
export function VehicleHistoryPanel({ registrationNumber, currentProcessId }) {
  const money = useMoneyVisibility()
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['vehicle-history', registrationNumber],
    queryFn: () => vehicleHistoryService.getHistory(registrationNumber),
    enabled: Boolean(registrationNumber),
    retry: false,
  })

  const summary = data?.summary ?? null
  const market = data?.market ?? null
  const events = data?.events ?? []

  // A BUY row's amount is the purchase price; a SELL row's is the sale price.
  const amountShown = (row) => (row.kind === 'SELL' ? money.sale : money.purchase)

  const columns = [
    {
      key: 'date',
      label: t('Date'),
      render: (row) => <span className="whitespace-nowrap">{row.date ? formatDate(row.date) : '—'}</span>,
    },
    {
      key: 'kind',
      label: t('Type'),
      render: (row) => <Badge variant={row.kind === 'SELL' ? 'success' : 'secondary'}>{t(row.kind)}</Badge>,
    },
    {
      key: 'counterpartyName',
      label: t('Counterparty'),
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.counterpartyName || '—'}</span>
          {row.counterpartyMobile && <span className="text-xs text-muted-foreground">{row.counterpartyMobile}</span>}
        </div>
      ),
    },
    {
      key: 'referenceName',
      label: t('Reference'),
      render: (row) =>
        row.referenceName ? (
          <span className="font-medium">{row.referenceName}</span>
        ) : (
          <Badge variant="secondary">{t('Self')}</Badge>
        ),
    },
    ...(money.purchase || money.sale
      ? [
          {
            key: 'amount',
            label: t('Amount'),
            render: (row) =>
              !amountShown(row) ? (
                <span className="text-muted-foreground">—</span>
              ) : row.amount != null ? (
                <span className="whitespace-nowrap font-medium">{formatMoney(row.amount)}</span>
              ) : (
                <span className="text-muted-foreground">{t('Not recorded')}</span>
              ),
          },
        ]
      : []),
    {
      label: t('Process'),
      render: (row) =>
        row.processId === currentProcessId ? (
          <Badge variant="outline">{t('This process')}</Badge>
        ) : (
          <Button asChild variant="ghost" size="sm">
            <Link to={`/dealer/processes/${row.processId}`}>{t('View')}</Link>
          </Button>
        ),
    },
  ]

  if (!registrationNumber) {
    return <EmptyState title={t('No history')} description={t('This vehicle has no registration number to look up history.')} />
  }

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    )
  }

  if (isError) {
    return isNotFound(error) ? (
      <EmptyState title={t('No history yet')} description={t('No buy/sell history has been recorded for this vehicle.')} />
    ) : (
      <Card>
        <CardContent className="p-6">
          <p className="text-sm text-destructive">{getErrorMessage(error)}</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      {market && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <History className="h-4 w-4" />
          <span>
            {market.changedHands === 1
              ? market.dealersInvolved === 1
                ? t('Changed hands {count} time across {dealers} dealership', { count: market.changedHands, dealers: market.dealersInvolved })
                : t('Changed hands {count} time across {dealers} dealerships', { count: market.changedHands, dealers: market.dealersInvolved })
              : market.dealersInvolved === 1
                ? t('Changed hands {count} times across {dealers} dealership', { count: market.changedHands, dealers: market.dealersInvolved })
                : t('Changed hands {count} times across {dealers} dealerships', { count: market.changedHands, dealers: market.dealersInvolved })}
          </span>
        </div>
      )}

      {summary && (
        <Card>
          <CardHeader className="space-y-0">
            <CardTitle className="text-base">{t('Your dealership')}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
              {money.profit && (
                <>
                  <div className="flex flex-col">
                    <dt className="text-xs text-muted-foreground">{t('Gross margin (total)')}</dt>
                    <dd className={signedClass(summary.grossMarginTotal)}>
                      {summary.grossMarginTotal == null ? t('Not recorded') : formatMoney(summary.grossMarginTotal)}
                    </dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-muted-foreground">{t('Expenses (total)')}</dt>
                    <dd className="text-sm font-medium">{formatMoney(summary.expenseTotal)}</dd>
                  </div>
                  <div className="flex flex-col">
                    <dt className="text-xs text-muted-foreground">{t('Net profit (total)')}</dt>
                    <dd className={signedClass(summary.netProfitTotal)}>
                      {summary.netProfitTotal == null ? t('Not recorded') : formatMoney(summary.netProfitTotal)}
                    </dd>
                  </div>
                </>
              )}
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Processes')}</dt>
                <dd className="text-sm font-medium">
                  {summary.processCount === 1
                    ? t('{count} process', { count: summary.processCount })
                    : t('{count} processes', { count: summary.processCount })}
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex-row items-center gap-2 space-y-0">
          <History className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base">{t('Timeline')}</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            mode="client"
            columns={columns}
            data={events}
            itemLabel="events"
            emptyTitle={t('No events')}
            emptyDescription={t('No buy/sell events recorded for this vehicle.')}
            showExport={false}
            selectable={false}
            getRowId={(row) => `${row.processId}-${row.kind}`}
          />
        </CardContent>
      </Card>
    </div>
  )
}
