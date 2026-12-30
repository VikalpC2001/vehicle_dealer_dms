import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, ExternalLink, History, Hourglass, Landmark, Loader2, Pencil, Plus, X } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { DataTable } from '@/components/tables/DataTable'
import { PaymentStatusBadge } from '@/components/payments/PaymentStatusBadge'
import { PaymentFormDialog } from '@/components/payments/PaymentFormDialog'
import { DealEditorDialog } from '@/components/payments/DealEditorDialog'
import { DealPricePanel } from '@/components/vehicle-process/DealPricePanel'
import { VoidDialog } from '@/components/payments/VoidDialog'
import { FlowAmount, FlowIcon, FlowWord } from '@/components/payments/MoneyFlow'
import { paymentService, getPaymentId } from '@/services/paymentService'
import { useAccess } from '@/hooks/useAccess'
import { getErrorMessage } from '@/lib/authErrors'
import {
  METHOD_LABEL,
  PARTY_LABEL,
  SALE_MODE_LABEL,
  formatDay,
  formatMoney,
  invalidatePaymentQueries,
  firstName,
  partyFlow,
  percentOf,
  round2,
} from '@/lib/payments'
import { PAGE_SIZE } from '@/lib/pagination'
import { cn, formatDate } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const NOTE_MAX = 255

/** One label/value pair of a money card (`strong` = larger, for the pending amount). */
function Amount({ label, value, strong }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('truncate text-sm font-medium', strong && 'text-base font-semibold')}>
        {value}
      </dd>
    </div>
  )
}

/** A paid-so-far bar with its percentage (full bars turn green). `label`: the English key 'Paid' or 'Received'. */
function PaidBar({ paid, total, label }) {
  const pct = percentOf(paid, total)
  return (
    <div className="space-y-1">
      <Progress
        value={pct}
        aria-label={t(label)}
        indicatorClassName={pct >= 100 ? 'bg-success' : undefined}
      />
      <p className="text-xs text-muted-foreground">
        {label === 'Received'
          ? t('{percent}% received', { percent: Math.round(pct) })
          : t('{percent}% paid', { percent: Math.round(pct) })}
      </p>
    </div>
  )
}

/** Shown in a card whose price is not set yet: prices are set with Edit deal (Deal card above). */
function PriceMissing({ text, onEditDeal }) {
  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 text-sm">
      <p className="text-muted-foreground">{text}</p>
      {onEditDeal ? (
        <Button variant="link" size="sm" className="mt-1 h-auto px-0" onClick={onEditDeal}>
          {t('Add price')}
        </Button>
      ) : (
        <p className="mt-1 text-muted-foreground">{t('It is set in the Deal card above.')}</p>
      )}
    </div>
  )
}

/**
 * Small "Pending" card next to the Deal card: what the dealer still has to pay (red ↑) and still has to
 * receive (green ↓) on this vehicle, with the overall status.
 */
function PendingCard({ summary }) {
  const none = summary.status === 'NONE'
  const rows = [
    { key: 'pay', direction: 'out', label: t('Still to pay'), amount: summary.totals.toPay },
    { key: 'receive', direction: 'in', label: t('Still to receive'), amount: summary.totals.toReceive },
  ]
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0 p-4 pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Hourglass className="h-4 w-4 text-muted-foreground" /> {t('Pending')}
        </CardTitle>
        {!none && <PaymentStatusBadge status={summary.status} />}
      </CardHeader>
      <CardContent className="p-4 pt-0">
        {none ? (
          <p className="text-sm text-muted-foreground">{t('No prices yet, so nothing is pending.')}</p>
        ) : (
          <>
            <ul className="divide-y divide-border">
              {rows.map((row) => {
                const open = Number(row.amount ?? 0) > 0
                return (
                  <li key={row.key} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <FlowIcon direction={row.direction} muted={!open} />
                      <span className="truncate text-sm text-muted-foreground">{row.label}</span>
                    </span>
                    <span
                      className={cn(
                        'whitespace-nowrap text-base font-semibold tabular-nums',
                        !open ? 'text-muted-foreground' : row.direction === 'out' ? 'text-destructive' : 'text-success'
                      )}
                    >
                      {formatMoney(row.amount)}
                    </span>
                  </li>
                )
              })}
            </ul>
            {summary.sale?.overdue && summary.sale.dueDate && (
              <p className="mt-2 text-xs font-medium text-destructive">
                {t('The buyer was due to pay by {date}.', { date: formatDay(summary.sale.dueDate) })}
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

/** A pending amount: red ↑ still to pay, green ↓ still to receive, grey once nothing is left. */
function PendingAmount({ direction, amount }) {
  return <FlowAmount direction={direction} amount={amount} muted={!(Number(amount ?? 0) > 0)} />
}

/**
 * The "Payments" tab of a dealer's vehicle process: what was agreed, paid and is still pending on
 * the purchase (to the seller, with the reason money is held back) and the sale (from the buyer and,
 * for a financed sale, from the bank), the sale terms, and the full payment history. Payments are
 * never edited or deleted — a mistake is voided (kept, struck through, out of the totals).
 *
 * Reads need the `payments` page's `view` permission (the tab is hidden without it). Write buttons
 * follow their own permission: `record` (pay / receive), `void`, and `edit-deal` (prices, sale terms
 * and the reason money is held). The Deal card (prices; Edit opens prices with how they are paid) sits at the top,
 * next to the Pending card. Money out is red ↑ (debit), money in is green ↓ (credit) — see MoneyFlow.
 *
 * @param {object} props
 * @param {string} props.processId
 */
export function PaymentsPanel({ processId }) {
  const queryClient = useQueryClient()
  const { can } = useAccess()
  const canRecord = can('payments', 'record')
  const canVoid = can('payments', 'void')
  const canEditDeal = can('payments', 'edit-deal')

  const [payParty, setPayParty] = useState(null) // 'SELLER' | 'BUYER' | 'BANK' | null
  const [dealTab, setDealTab] = useState(null) // Edit deal open on 'purchase' | 'sale'; null = closed
  const [voidTarget, setVoidTarget] = useState(null)
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['process-payments', processId],
    queryFn: () => paymentService.getByProcess(processId),
    enabled: Boolean(processId),
  })
  const summary = data?.summary
  const payments = data?.payments ?? []
  const purchase = summary?.purchase
  const sale = summary?.sale
  const finance = sale?.finance

  // Every write answers with the fresh `{ summary, payments }`: show it at once, then refresh the
  // lists, totals and badges it moves.
  const applyResult = (result) => {
    if (result?.summary) queryClient.setQueryData(['process-payments', processId], result)
    invalidatePaymentQueries(queryClient, processId)
  }

  const paymentMutation = useMutation({
    mutationFn: ({ party, ...values }) => paymentService.create({ processId, party, ...values }),
    onSuccess: (result) => {
      applyResult(result)
      toast({ title: t('Payment saved'), variant: 'success' })
      setPayParty(null)
    },
    onError: (err) => toast({ title: t('Could not save payment'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const voidMutation = useMutation({
    mutationFn: ({ paymentId, reason }) => paymentService.voidPayment(paymentId, reason),
    onSuccess: (result) => {
      applyResult(result)
      toast({ title: t('Payment voided'), variant: 'success' })
      setVoidTarget(null)
    },
    onError: (err) => toast({ title: t('Could not void payment'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const noteMutation = useMutation({
    mutationFn: (note) => paymentService.updateTerms({ processId, purchasePendingNote: note }),
    onSuccess: (result) => {
      applyResult(result)
      toast({ title: t('Reason saved'), variant: 'success' })
      setEditingNote(false)
    },
    onError: (err) => toast({ title: t('Could not save reason'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const startNoteEdit = () => {
    setNoteDraft(purchase?.note ?? '')
    setEditingNote(true)
  }

  const pendingFor = (party) =>
    party === 'SELLER' ? purchase?.pending : party === 'BUYER' ? sale?.buyerPending : finance?.pending

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
        <Skeleton className="h-40 w-full rounded-xl" />
      </div>
    )
  }

  if (isError || !summary) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="font-bold">{t('Could not load payments')}</p>
          <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            {t('Try again')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  // Money in (credit) and out (debit) on this vehicle so far; voided payments do not count.
  const historyTotals = payments.reduce(
    (acc, p) => {
      if (!p.voided) acc[partyFlow(p.party)] = round2(acc[partyFlow(p.party)] + Number(p.amount ?? 0))
      return acc
    },
    { in: 0, out: 0 }
  )

  const historyColumns = [
    {
      key: 'paidOn',
      label: t('Date'),
      render: (p) => (
        <span className={cn('whitespace-nowrap', p.voided && 'text-muted-foreground line-through')}>
          {formatDay(p.paidOn)}
        </span>
      ),
    },
    {
      key: 'party',
      label: t('Type'),
      render: (p) => (
        <div className="flex min-w-[12rem] items-start gap-2.5">
          <FlowIcon direction={partyFlow(p.party)} muted={p.voided} />
          <div className="min-w-0">
            <p className={cn(p.voided && 'text-muted-foreground line-through')}>{PARTY_LABEL[p.party] ?? p.party}</p>
            <FlowWord direction={partyFlow(p.party)} muted={p.voided} />
            {p.settlement && (
              <p className="wrap-anywhere text-xs text-muted-foreground">
                <Link
                  to={`/dealer/banks/${p.settlement.bankId}`}
                  className="font-medium text-primary hover:underline"
                >
                  {p.settlement.bankName}
                </Link>
                {p.settlement.reference && <span> · {t('Ref {reference}', { reference: p.settlement.reference })}</span>}
                {p.settlement.vehicleCount > 1 && <span> · {t('covers {count} vehicles', { count: p.settlement.vehicleCount })}</span>}
              </p>
            )}
            {p.voided && (
              <Badge variant="secondary" className="mt-1 normal-case">
                {t('Voided')}
              </Badge>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'amount',
      label: t('Amount'),
      render: (p) => <FlowAmount direction={partyFlow(p.party)} amount={p.amount} muted={p.voided} strike={p.voided} />,
    },
    {
      key: 'method',
      label: t('Method'),
      render: (p) => (
        <span className={cn('whitespace-nowrap', p.voided && 'text-muted-foreground line-through')}>
          {METHOD_LABEL[p.method] ?? '—'}
        </span>
      ),
    },
    {
      key: 'createdBy',
      label: t('Added by'),
      render: (p) => {
        const name = firstName(p.createdBy?.name)
        return name ? (
          <span className={cn('whitespace-nowrap', p.voided && 'text-muted-foreground line-through')} title={p.createdBy.name}>
            {name}
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )
      },
    },
    {
      key: 'note',
      label: t('Note'),
      render: (p) => (
        <div className="min-w-[8rem] max-w-[16rem] space-y-1">
          <p className={cn('wrap-anywhere text-sm', p.voided && 'text-muted-foreground line-through')}>{p.note || '—'}</p>
          {p.voided && (
            <p className="wrap-anywhere text-xs text-destructive">
              {p.voidedAt
                ? t('Voided on {date}: {reason}', { date: formatDate(p.voidedAt), reason: p.voidReason || t('no reason') })
                : t('Voided: {reason}', { reason: p.voidReason || t('no reason') })}
            </p>
          )}
        </div>
      ),
    },
    ...(canVoid
      ? [
          {
            label: t('Action'),
            render: (p) => {
              if (p.voided) return <span className="text-muted-foreground">—</span>
              // A bank payment covering several vehicles is voided as a whole, on the bank's page.
              if (p.party === 'BANK' && p.settlement?.vehicleCount > 1) {
                return (
                  <Button variant="ghost" size="sm" asChild>
                    <Link to={`/dealer/banks/${p.settlement.bankId}`}>
                      <ExternalLink className="h-3.5 w-3.5" /> {t('Void on bank page')}
                    </Link>
                  </Button>
                )
              }
              return (
                <Button variant="ghost" size="sm" onClick={() => setVoidTarget(p)} aria-label={t('Void payment')}>
                  <Ban className="h-3.5 w-3.5 text-destructive" /> {t('Void')}
                </Button>
              )
            },
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-6">
      {/* One row: the deal (prices and profit; Edit opens prices with how they are paid) on the left,
          what is still pending on the right. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <DealPricePanel processId={processId} canEdit={canEditDeal} onEdit={() => setDealTab('purchase')} compact />
        <PendingCard summary={summary} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Purchase — money to the seller */}
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <FlowIcon direction="out" className="h-6 w-6" /> {t('Purchase')}
            </CardTitle>
            {canRecord && purchase.agreed != null && purchase.pending > 0 && (
              <Button size="sm" onClick={() => setPayParty('SELLER')}>
                <Plus className="h-4 w-4" /> {t('Pay seller')}
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {purchase.agreed == null ? (
              <PriceMissing text={t('The purchase price is not set yet.')} onEditDeal={canEditDeal ? () => setDealTab('purchase') : undefined} />
            ) : (
              <>
                <dl className="grid grid-cols-3 gap-3">
                  <Amount label={t('Agreed')} value={formatMoney(purchase.agreed)} />
                  <Amount label={t('Paid')} value={formatMoney(purchase.paid)} />
                  <Amount label={t('Pending')} value={<PendingAmount direction="out" amount={purchase.pending} />} strong />
                </dl>
                <PaidBar paid={purchase.paid} total={purchase.agreed} label="Paid" />

                {(purchase.pending > 0 || purchase.note || editingNote) && (
                  <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
                    <p className="text-xs text-muted-foreground">{t('Reason for holding money')}</p>
                    {editingNote ? (
                      <form
                        className="flex flex-col gap-2 sm:flex-row"
                        onSubmit={(e) => {
                          e.preventDefault()
                          noteMutation.mutate(noteDraft.trim() || null)
                        }}
                      >
                        <Input
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          maxLength={NOTE_MAX}
                          placeholder={t('e.g. RC book not handed over yet')}
                          aria-label={t('Reason for holding money')}
                          autoFocus
                        />
                        <div className="flex gap-1">
                          <Button type="submit" size="icon" disabled={noteMutation.isPending} aria-label={t('Save reason')}>
                            {noteMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => setEditingNote(false)}
                            disabled={noteMutation.isPending}
                            aria-label={t('Cancel')}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <p className={cn('min-w-0 flex-1 wrap-anywhere text-sm', !purchase.note && 'text-muted-foreground')}>
                          {purchase.note || t('No reason added')}
                        </p>
                        {canEditDeal && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 shrink-0"
                            onClick={startNoteEdit}
                            aria-label={purchase.note ? t('Edit reason') : t('Add reason')}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {purchase.pending === 0 && <p className="text-sm font-medium text-success">{t('Seller fully paid')}</p>}
              </>
            )}
          </CardContent>
        </Card>

        {/* Sale — money from the buyer (and the bank for a financed sale) */}
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <FlowIcon direction="in" className="h-6 w-6" /> {t('Sale')}
            </CardTitle>
            {canEditDeal && sale.price != null && (
              <Button variant="outline" size="sm" onClick={() => setDealTab('sale')}>
                <Pencil className="h-4 w-4" /> {t('Edit deal')}
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {sale.price == null ? (
              <PriceMissing text={t('The sale price is not set yet.')} onEditDeal={canEditDeal ? () => setDealTab('sale') : undefined} />
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Amount label={t('Sale price')} value={formatMoney(sale.price)} strong />
                  <Amount label={t('Payment mode')} value={SALE_MODE_LABEL[sale.mode] ?? t('Not set')} />
                  <div className="flex min-w-0 flex-col">
                    <dt className="text-xs text-muted-foreground">{t('Due date')}</dt>
                    <dd className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      {sale.dueDate ? formatDay(sale.dueDate) : '—'}
                      {sale.overdue && <PaymentStatusBadge status="OVERDUE" />}
                    </dd>
                  </div>
                </dl>
                {!sale.mode && (
                  <p className="text-xs text-muted-foreground">
                    {t('No payment mode set: the buyer pays the full price. Use Edit deal for part payment or finance.')}
                  </p>
                )}

                {/* Buyer share */}
                <div className="space-y-3 rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{finance ? t('Down payment from buyer') : t('From buyer')}</p>
                    {canRecord && sale.buyerPending > 0 && (
                      <Button size="sm" onClick={() => setPayParty('BUYER')}>
                        <Plus className="h-4 w-4" /> {t('Receive from buyer')}
                      </Button>
                    )}
                  </div>
                  <dl className="grid grid-cols-3 gap-3">
                    <Amount label={t('Buyer pays')} value={formatMoney(sale.buyerDue)} />
                    <Amount label={t('Received')} value={formatMoney(sale.buyerReceived)} />
                    <Amount label={t('Pending')} value={<PendingAmount direction="in" amount={sale.buyerPending} />} strong />
                  </dl>
                  {Number(sale.buyerDue) > 0 && <PaidBar paid={sale.buyerReceived} total={sale.buyerDue} label="Received" />}
                </div>

                {/* Bank loan (Finance) */}
                {finance && (
                  <div className="space-y-3 rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                        <Landmark className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <Link to={`/dealer/banks/${finance.bankId}`} className="truncate text-primary hover:underline">
                          {finance.bankName}
                        </Link>
                      </p>
                      {canRecord && finance.pending > 0 && (
                        <Button size="sm" onClick={() => setPayParty('BANK')}>
                          <Plus className="h-4 w-4" /> {t('Receive from bank')}
                        </Button>
                      )}
                    </div>
                    <dl className="grid grid-cols-3 gap-3">
                      <Amount label={t('Loan')} value={formatMoney(finance.loanAmount)} />
                      <Amount label={t('Received from bank')} value={formatMoney(finance.received)} />
                      <Amount label={t('Pending from bank')} value={<PendingAmount direction="in" amount={finance.pending} />} strong />
                    </dl>
                    <PaidBar paid={finance.received} total={finance.loanAmount} label="Received" />
                  </div>
                )}

                {sale.pending === 0 && <p className="text-sm font-medium text-success">{t('Sale fully received')}</p>}
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* History — every payment, newest first, voided ones struck through */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-2 space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4 text-muted-foreground" /> {t('Payment history')}
          </CardTitle>
          {payments.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-label={t('Totals, voided payments left out')}>
              <span className="flex items-center gap-1.5">
                <span className="text-muted-foreground">{t('Credit')}</span>
                <FlowAmount direction="in" amount={historyTotals.in} />
              </span>
              <span className="flex items-center gap-1.5">
                <span className="text-muted-foreground">{t('Debit')}</span>
                <FlowAmount direction="out" amount={historyTotals.out} />
              </span>
            </div>
          )}
        </CardHeader>
        <CardContent>
          <DataTable
            mode="client"
            columns={historyColumns}
            data={payments}
            pageSize={PAGE_SIZE.crud}
            itemLabel="payments"
            emptyTitle={t('No payments yet')}
            emptyDescription={t('Payments to the seller and from the buyer or bank show here.')}
            showExport={false}
            selectable={false}
            getRowId={getPaymentId}
          />
        </CardContent>
      </Card>

      <PaymentFormDialog
        open={Boolean(payParty)}
        onOpenChange={(open) => !open && setPayParty(null)}
        party={payParty}
        pending={payParty ? pendingFor(payParty) : null}
        bankName={finance?.bankName}
        onSubmit={(values) => paymentMutation.mutateAsync({ party: payParty, ...values })}
        loading={paymentMutation.isPending}
      />

      <DealEditorDialog
        open={Boolean(dealTab)}
        onOpenChange={(open) => !open && setDealTab(null)}
        processId={processId}
        initialTab={dealTab ?? 'purchase'}
      />

      <VoidDialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => !open && setVoidTarget(null)}
        title={t('Void {amount} payment', { amount: formatMoney(voidTarget?.amount) })}
        description={t('{party} on {date}. It stays in the history, struck through, and no longer counts in the totals.', {
          party: PARTY_LABEL[voidTarget?.party] ?? t('Payment'),
          date: formatDay(voidTarget?.paidOn),
        })}
        onSubmit={(reason) => voidMutation.mutateAsync({ paymentId: getPaymentId(voidTarget), reason })}
        loading={voidMutation.isPending}
      />
    </div>
  )
}
