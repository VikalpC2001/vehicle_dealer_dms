import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { IndianRupee, Pencil, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { MoneyInput } from '@/components/common/MoneyInput'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { dayOf, formatDay, localDay } from '@/lib/payments'
import { vehicleProcessService } from '@/services/vehicleProcessService'
import { processExpenseService } from '@/services/processExpenseService'
import { getErrorMessage } from '@/lib/authErrors'
import { useMoneyVisibility } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { localDigits, t } from '@/i18n'

/** 2-decimal INR formatter (the shared `formatCurrency` is whole-rupee). */
const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatMoney = (n) => localDigits(inr.format(Number(n ?? 0)))

/** Empty is allowed (clears the price); otherwise up to 2 decimals. */
const isValidPrice = (v) => v.trim() === '' || /^\d+(\.\d{1,2})?$/.test(v.trim())

/**
 * The "Deal" card: shows a process's purchase/sale price and date (the sale date is the sold date;
 * neither is the created date) + gross margin, and lets the dealer
 * set/clear them inline (e.g. record the sale price once a buyer is added). A price can only
 * be set when its counterparty exists — purchase needs a seller, sale needs a buyer — matching
 * the backend invariant. Self-contained: owns its own fetch (`getById`, which carries persons
 * + prices) and refreshes the detail view on save.
 *
 * Money follows what the user may see (the API sends hidden figures as null): the purchase price and
 * its input need the purchase switch, the sale price and its input the sale switch, and the margin /
 * net profit need the profit switch (net profit and the expense total also need the expenses view).
 * A hidden figure is left out — never shown as "not set" — and is not sent on save.
 *
 * @param {object} props
 * @param {string} props.processId
 * @param {string} [props.dealerId] - Managed dealer scope when an agent edits a placeholder's process.
 * @param {() => void} [props.onEdit] - When given (dealer Payments tab), Edit opens the "Edit deal"
 *   dialog — prices together with how they are paid — instead of the inline price fields.
 * @param {boolean} [props.canEdit] - Hide the Edit button (read-only viewers).
 * @param {boolean} [props.compact] - Small fixed card with tighter spacing (Payments tab, next to the
 *   Pending card).
 * @param {{purchase: boolean, sale: boolean, profit: boolean}} [props.money] - Money the user may see on
 *   THIS process, when it differs from the user's own switches (an agent on a real dealer's process
 *   sees none). Defaults to the switches.
 */
export function DealPricePanel({ processId, dealerId, onEdit, canEdit = true, compact = false, money }) {
  const queryClient = useQueryClient()
  const ownMoney = useMoneyVisibility()
  const showPurchase = (money ?? ownMoney).purchase
  const showSale = (money ?? ownMoney).sale
  const showProfit = (money ?? ownMoney).profit
  // Net profit subtracts the expenses, so it (and the expense total) needs the expenses list too.
  const showExpenses = ownMoney.expenses
  const [editing, setEditing] = useState(false)
  const [purchase, setPurchase] = useState('')
  const [sale, setSale] = useState('')

  // getById + updateDeal are authorized for a managing agent via the process's own dealer
  // (assertManagedDealerMatches), so they need no dealerId. Only the expenses read is dealer-scoped.
  const { data: process, isLoading } = useQuery({
    queryKey: ['vehicle-process', processId],
    queryFn: () => vehicleProcessService.getById(processId),
    enabled: Boolean(processId),
  })

  // Shared query with ExpensesPanel → adding/removing an expense there refreshes net profit here.
  const { data: expenses = [] } = useQuery({
    queryKey: ['process-expenses', processId],
    queryFn: () => processExpenseService.getByProcess(processId, dealerId),
    enabled: Boolean(processId) && showProfit && showExpenses,
  })

  // A price can only be set when its counterparty exists (purchase↔seller, sale↔buyer) — the same
  // invariant `buildProcessPatch` enforces (it silently drops an orphan price). Gate the inputs so a
  // price is never entered-then-dropped with a false "saved" confirmation.
  const persons = process?.persons ?? []
  const hasSeller = persons.some((p) => p.personType === 'SELLER')
  const hasBuyer = persons.some((p) => p.personType === 'BUYER')

  // Round money to whole cents before any sign test/display so binary float drift
  // (e.g. 1000.30 − 1000.00 = 0.2999…) can't paint a break-even deal red or flip a sign.
  const round2 = (n) => Math.round(n * 100) / 100
  const purchasePrice = showPurchase && process?.purchasePrice != null ? Number(process.purchasePrice) : null
  const salePrice = showSale && process?.salePrice != null ? Number(process.salePrice) : null
  // The day it was bought (a DATE) and the day it was sold (the sold date) — not the created date.
  const purchaseDay = dayOf(process?.purchaseDate)
  const saleDay = localDay(process?.soldDate)
  const margin = showProfit && purchasePrice != null && salePrice != null ? round2(salePrice - purchasePrice) : null
  const expenseTotal = round2(expenses.reduce((sum, e) => sum + Number(e.amount ?? 0), 0))
  const netProfit = margin != null && showExpenses ? round2(margin - expenseTotal) : null
  // Nothing about the prices may be shown: only the dates (if any) and a short note.
  const pricesHidden = !showPurchase && !showSale

  const startEdit = () => {
    setPurchase(purchasePrice != null ? String(purchasePrice) : '')
    setSale(salePrice != null ? String(salePrice) : '')
    setEditing(true)
  }

  const mutation = useMutation({
    // Only the prices the user may see are sent; the stored hidden price is kept as it is.
    mutationFn: () =>
      vehicleProcessService.updateDeal(processId, {
        ...(showPurchase && { purchasePrice: purchase }),
        ...(showSale && { salePrice: sale }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId, 'details'] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      // Prices feed the Vehicle History summary (gross-margin / net-profit) — refresh it so the
      // History tab updates without a page reload (queries have a 5-min staleTime).
      queryClient.invalidateQueries({ queryKey: ['vehicle-history'] })
      // Prices are the agreed amounts of the Payments tab (agreed / pending) and its lists/totals.
      queryClient.invalidateQueries({ queryKey: ['process-payments', processId] })
      queryClient.invalidateQueries({ queryKey: ['payments-pending'] })
      queryClient.invalidateQueries({ queryKey: ['payments-overview'] })
      queryClient.invalidateQueries({ queryKey: ['dealer-banks'] }) // a bank's loans list shows the sale price
      toast({ title: t('Deal updated'), variant: 'success' })
      setEditing(false)
    },
    onError: (err) =>
      toast({ title: t('Could not update deal'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const invalid = !isValidPrice(purchase) || !isValidPrice(sale)

  return (
    <Card className={cn(compact && 'h-full')}>
      <CardHeader className={cn('flex-row items-center justify-between space-y-0', compact && 'p-4 pb-3')}>
        <CardTitle className="flex items-center gap-2 text-base">
          <IndianRupee className="h-4 w-4 text-muted-foreground" /> {t('Deal')}
        </CardTitle>
        {!editing && !isLoading && canEdit && !pricesHidden && (
          <Button variant="outline" size="sm" className={cn(compact && 'h-8')} onClick={onEdit ?? startEdit}>
            <Pencil className="mr-1.5 h-4 w-4" /> {t('Edit')}
          </Button>
        )}
      </CardHeader>
      <CardContent className={cn(compact && 'p-4 pt-0')}>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
        ) : editing ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {showPurchase && (
                <div className="space-y-2">
                  <Label htmlFor="deal-purchase">{t('Purchase price (₹)')}</Label>
                  <MoneyInput
                    id="deal-purchase"
                    placeholder="0.00"
                    value={purchase}
                    onChange={(e) => setPurchase(e.target.value)}
                    disabled={!hasSeller}
                  />
                  {!hasSeller && (
                    <p className="text-xs text-muted-foreground">{t('Record the seller first to set a purchase price.')}</p>
                  )}
                </div>
              )}
              {showSale && (
                <div className="space-y-2">
                  <Label htmlFor="deal-sale">{t('Sale price (₹)')}</Label>
                  <MoneyInput
                    id="deal-sale"
                    placeholder="0.00"
                    value={sale}
                    onChange={(e) => setSale(e.target.value)}
                    disabled={!hasBuyer}
                  />
                  {!hasBuyer && (
                    <p className="text-xs text-muted-foreground">{t('Add a buyer first to set a sale price.')}</p>
                  )}
                </div>
              )}
            </div>
            {invalid && <p className="text-xs text-destructive">{t('Enter valid amounts (up to {count} decimals).', { count: 2 })}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => mutation.mutate()} disabled={invalid || mutation.isPending}>
                {mutation.isPending ? (
                  <>
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> {t('Saving…')}
                  </>
                ) : (
                  t('Save')
                )}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={mutation.isPending}>
                {t('Cancel')}
              </Button>
            </div>
          </div>
        ) : pricesHidden && !purchaseDay && !saleDay ? (
          <p className="text-sm text-muted-foreground">{t('Hidden by your role')}</p>
        ) : purchasePrice == null && salePrice == null && !purchaseDay && !saleDay ? (
          <p className="text-sm text-muted-foreground">
            {t('No prices recorded yet. Use Edit to add the purchase or sale price.')}
          </p>
        ) : (
          <dl
            className={cn(
              'grid gap-x-6 gap-y-3',
              compact ? 'grid-cols-2 gap-x-4 xl:grid-cols-4' : 'grid-cols-2 lg:grid-cols-4'
            )}
          >
            {showPurchase && (
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Purchase price')}</dt>
                <dd className="text-sm font-medium">{purchasePrice != null ? formatMoney(purchasePrice) : '—'}</dd>
              </div>
            )}
            <div className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{t('Purchase date')}</dt>
              <dd className="text-sm font-medium">{purchaseDay ? formatDay(purchaseDay) : '—'}</dd>
            </div>
            {showSale && (
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Sale price')}</dt>
                <dd className="text-sm font-medium">{salePrice != null ? formatMoney(salePrice) : '—'}</dd>
              </div>
            )}
            <div className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{t('Sale date')}</dt>
              <dd className="text-sm font-medium">{saleDay ? formatDay(saleDay) : '—'}</dd>
            </div>
            {margin != null && (
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Gross margin')}</dt>
                <dd className={cn('text-sm font-semibold', margin >= 0 ? 'text-success' : 'text-destructive')}>
                  {formatMoney(margin)}
                </dd>
              </div>
            )}
            {margin != null && expenseTotal > 0 && (
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Expenses')}</dt>
                <dd className="text-sm font-medium">{formatMoney(expenseTotal)}</dd>
              </div>
            )}
            {netProfit != null && (
              <div className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{t('Net profit')}</dt>
                <dd className={cn('text-sm font-semibold', netProfit >= 0 ? 'text-success' : 'text-destructive')}>
                  {formatMoney(netProfit)}
                </dd>
              </div>
            )}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
