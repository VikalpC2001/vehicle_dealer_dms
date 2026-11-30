import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/common/MoneyInput'
import { FormField } from '@/components/payments/PaymentFormFields'
import { FlowIcon } from '@/components/payments/MoneyFlow'
import { SuccessCheck } from '@/components/common/SuccessCheck'
import { PurchasePaymentFields, SalePaymentFields } from '@/components/payments/DealPaymentFields'
import {
  buildDealBody,
  defaultPurchasePlan,
  defaultSalePlan,
  parsePrice,
  validateDealPlan,
} from '@/components/payments/dealPlan'
import { vehicleProcessService } from '@/services/vehicleProcessService'
import { paymentService } from '@/services/paymentService'
import { getErrorMessage } from '@/lib/authErrors'
import { dayOf, invalidatePaymentQueries, localDay } from '@/lib/payments'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

/** Splits `purchase.x` / `sale.x` error keys into one map per side. */
function errorsFor(errors, side) {
  return Object.fromEntries(
    Object.entries(errors)
      .filter(([k]) => k.startsWith(`${side}.`))
      .map(([k, v]) => [k.slice(side.length + 1), v])
  )
}

/** Which tab an error key belongs to (`purchasePrice`, `purchase.paidNow`, `saleDate`, …). */
const tabOfError = (key) => (key.startsWith('purchase') ? 'purchase' : 'sale')

/**
 * "Edit deal", in two tabs: Purchase (price, purchase date, what is paid to the seller now and why
 * money is held back) and Sale (price, sale date, how the buyer pays — full / part with a due date /
 * finance with bank and loan — and what the buyer pays now). For a price added here, "Paid now" starts
 * at the whole amount, dated today; for a price set before, it starts empty. Saves both tabs in one
 * call (all or nothing).
 *
 * The sale date is the process's sold date, so it can only be set once the vehicle is marked Sold.
 *
 * `saleOnly` shows just the sale (no tabs) with "Skip for now", and both save and skip end on a success
 * screen — step 2 of marking a vehicle Sold (after the buyer was added in step 1).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.processId
 * @param {'purchase'|'sale'} [props.initialTab] - Tab shown first (e.g. 'sale' from the Sale card).
 * @param {boolean} [props.saleOnly] - Only the sale part, ending on a success screen.
 * @param {string} [props.title]
 * @param {string} [props.description]
 * @param {string} [props.successTitle] - `saleOnly`: heading of the success screen.
 * @param {string} [props.successDescription]
 */
export function DealEditorDialog({
  open,
  onOpenChange,
  processId,
  initialTab = 'purchase',
  saleOnly = false,
  title,
  description,
  successTitle,
  successDescription,
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        {open && (
          <DealEditorBody
            processId={processId}
            initialTab={initialTab}
            saleOnly={saleOnly}
            title={title}
            description={description}
            successTitle={successTitle}
            successDescription={successDescription}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

/** Header + form, or (sale-only, after save/skip) the success screen. Remounts on every open. */
function DealEditorBody({ processId, initialTab, saleOnly, title, description, successTitle, successDescription, onClose }) {
  const [done, setDone] = useState(false)
  if (done) {
    return (
      <div className="flex flex-col items-center gap-4 py-6 text-center">
        <SuccessCheck />
        <div className="space-y-1.5">
          <DialogTitle>{successTitle || t('Saved')}</DialogTitle>
          <DialogDescription>{successDescription || t('All done.')}</DialogDescription>
        </div>
        <Button className="w-full sm:w-auto sm:min-w-40" onClick={onClose}>
          {t('Done')}
        </Button>
      </div>
    )
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title || t('Edit deal')}</DialogTitle>
        <DialogDescription>{description || t('Prices, dates, and how each one is paid.')}</DialogDescription>
      </DialogHeader>
      <DealEditorForm
        processId={processId}
        initialTab={initialTab}
        saleOnly={saleOnly}
        onSaved={saleOnly ? () => setDone(true) : onClose}
        onCancel={saleOnly ? () => setDone(true) : onClose}
      />
    </>
  )
}

function DealEditorForm({ processId, initialTab, saleOnly, onSaved, onCancel }) {
  const queryClient = useQueryClient()
  // Always fresh: the dialog may open right after the buyer was added / the vehicle marked Sold.
  const processQuery = useQuery({
    queryKey: ['vehicle-process', processId],
    queryFn: () => vehicleProcessService.getById(processId),
    refetchOnMount: 'always',
  })
  const paymentsQuery = useQuery({
    queryKey: ['process-payments', processId],
    queryFn: () => paymentService.getByProcess(processId),
    refetchOnMount: 'always',
  })
  const process = processQuery.data
  const payments = paymentsQuery.data
  if (!processQuery.isFetchedAfterMount || !paymentsQuery.isFetchedAfterMount || !process || !payments) {
    if (processQuery.isError || paymentsQuery.isError) {
      return (
        <p className="py-6 text-sm text-destructive">
          {getErrorMessage(processQuery.error ?? paymentsQuery.error)}
        </p>
      )
    }
    return <p className="py-6 text-sm text-muted-foreground">{t('Loading…')}</p>
  }
  return (
    <DealEditorFields
      process={process}
      summary={payments.summary}
      processId={processId}
      initialTab={initialTab}
      saleOnly={saleOnly}
      onSaved={onSaved}
      onCancel={onCancel}
      queryClient={queryClient}
    />
  )
}

function DealEditorFields({ process, summary, processId, initialTab, saleOnly, onSaved, onCancel, queryClient }) {
  const persons = process.persons ?? []
  const hasSeller = persons.some((p) => p.personType === 'SELLER' && p.status !== 'CANCELLED')
  const hasBuyer = persons.some((p) => p.personType === 'BUYER' && p.status !== 'CANCELLED')
  const isSold = Boolean(process.soldDate)
  const already = {
    seller: summary.purchase.paid ?? 0,
    buyer: summary.sale.buyerReceived ?? 0,
    bank: summary.sale.finance?.received ?? 0,
  }
  const originalPurchaseDate = dayOf(process.purchaseDate)
  const originalSaleDate = localDay(process.soldDate)

  const [tab, setTab] = useState(saleOnly || initialTab === 'sale' ? 'sale' : 'purchase')
  const [purchaseText, setPurchaseText] = useState(summary.purchase.agreed != null ? String(summary.purchase.agreed) : '')
  const [saleText, setSaleText] = useState(summary.sale.price != null ? String(summary.sale.price) : '')
  const [purchaseDate, setPurchaseDate] = useState(originalPurchaseDate)
  const [saleDate, setSaleDate] = useState(originalSaleDate)
  // A price set before keeps "paid now" empty: opening the dialog to change one thing must not record
  // a payment. A new price starts at the full amount, dated today.
  const [purchase, setPurchase] = useState(() =>
    defaultPurchasePlan(summary.purchase.note ?? '', { startEmpty: summary.purchase.agreed != null })
  )
  const [sale, setSale] = useState(() => defaultSalePlan(summary.sale, { startEmpty: summary.sale.price != null }))
  const [errors, setErrors] = useState({})

  const purchasePrice = parsePrice(purchaseText)
  const salePrice = parsePrice(saleText)
  const tabHasError = (name) => Object.keys(errors).some((k) => tabOfError(k) === name)

  const mutation = useMutation({
    mutationFn: (body) => paymentService.saveDeal(body),
    onSuccess: (data) => {
      queryClient.setQueryData(['process-payments', processId], data)
      invalidatePaymentQueries(queryClient, processId)
      // Also refreshes ['vehicle-process', id, 'details'] (dates and sold date in the page header).
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-history'] })
      if (!saleOnly) toast({ title: t('Deal saved'), variant: 'success' })
      onSaved()
    },
    onError: (err) => toast({ title: t('Could not save the deal'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const save = () => {
    const next = {}
    if (Number.isNaN(purchasePrice)) next.purchasePrice = t('Enter a valid price (up to {places} decimals)', { places: 2 })
    if (Number.isNaN(salePrice)) next.salePrice = t('Enter a valid price (up to {places} decimals)', { places: 2 })
    if (isSold && !saleDate) next.saleDate = t('Choose the sale date')
    else if (isSold && purchaseDate && saleDate < purchaseDate) next.saleDate = t('The sale date is before the purchase date')
    Object.assign(next, validateDealPlan({ purchasePrice, salePrice, purchase, sale, already }))
    setErrors(next)
    const keys = Object.keys(next)
    if (keys.length > 0) {
      // Show the tab with the problem when the open tab has none.
      if (!saleOnly && !keys.some((k) => tabOfError(k) === tab)) setTab(tabOfError(keys[0]))
      return
    }
    const body = buildDealBody({ processId, purchasePrice, salePrice, purchase, sale, already, includePrices: true })
    if (saleOnly) {
      // Sale only: leave the purchase side exactly as it is.
      delete body.purchasePrice
      delete body.purchasePendingNote
      delete body.sellerPayment
    } else if (purchaseDate !== originalPurchaseDate) {
      body.purchaseDate = purchaseDate || null
    }
    if (isSold && saleDate !== originalSaleDate) body.saleDate = saleDate
    mutation.mutate(body)
  }

  const purchaseSection = (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label={t('Purchase price (₹)')}
          id="deal-purchase-price"
          error={errors.purchasePrice}
          hint={!hasSeller ? t('Record the seller first to set a purchase price.') : undefined}
        >
          <MoneyInput
            id="deal-purchase-price"
            placeholder="0.00"
            value={purchaseText}
            onChange={(e) => setPurchaseText(e.target.value)}
            disabled={!hasSeller}
          />
        </FormField>
        <FormField label={t('Purchase date')} id="deal-purchase-date" error={errors.purchaseDate}>
          <Input
            id="deal-purchase-date"
            type="date"
            value={purchaseDate}
            onChange={(e) => setPurchaseDate(e.target.value)}
          />
        </FormField>
      </div>
      <PurchasePaymentFields
        idPrefix="deal-purchase"
        price={purchasePrice}
        alreadyPaid={already.seller}
        value={purchase}
        onChange={(patch) => setPurchase((p) => ({ ...p, ...patch }))}
        errors={errorsFor(errors, 'purchase')}
      />
    </>
  )
  const saleSection = (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField
          label={t('Sale price (₹)')}
          id="deal-sale-price"
          error={errors.salePrice}
          hint={!hasBuyer ? t('Add a buyer first to set a sale price.') : undefined}
        >
          <MoneyInput
            id="deal-sale-price"
            placeholder="0.00"
            value={saleText}
            onChange={(e) => setSaleText(e.target.value)}
            disabled={!hasBuyer}
          />
        </FormField>
        <FormField
          label={t('Sale date')}
          id="deal-sale-date"
          error={errors.saleDate}
          hint={
            isSold
              ? t('Also shown as the sold date at the top of the page.')
              : t('Mark the vehicle as Sold (status at the top of the page) to set the sale date.')
          }
        >
          <Input
            id="deal-sale-date"
            type="date"
            value={saleDate}
            onChange={(e) => setSaleDate(e.target.value)}
            disabled={!isSold}
          />
        </FormField>
      </div>
      <SalePaymentFields
        idPrefix="deal-sale"
        price={salePrice}
        already={already}
        value={sale}
        onChange={(patch) => setSale((s) => ({ ...s, ...patch }))}
        errors={errorsFor(errors, 'sale')}
        currentFinance={summary.sale.finance}
      />
    </>
  )

  return (
    <div className="space-y-5">
      {saleOnly ? (
        <div className="space-y-4">{saleSection}</div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="grid w-full grid-cols-2">
            {[
              { value: 'purchase', label: t('Purchase'), direction: 'out' },
              { value: 'sale', label: t('Sale'), direction: 'in' },
            ].map((item) => (
              <TabsTrigger key={item.value} value={item.value} className="gap-2">
                <FlowIcon direction={item.direction} className="h-5 w-5" />
                {item.label}
                {tabHasError(item.value) && (
                  <span className="h-2 w-2 rounded-full bg-destructive" aria-label={t('has errors')} role="img" />
                )}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="purchase" className="mt-4 space-y-4">
            {purchaseSection}
          </TabsContent>
          <TabsContent value="sale" className="mt-4 space-y-4">
            {saleSection}
          </TabsContent>
        </Tabs>
      )}

      <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {saleOnly ? t('You can change these later with Edit deal.') : t('Saves the purchase and the sale together.')}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="ghost" onClick={onCancel} disabled={mutation.isPending}>
            {saleOnly ? t('Skip for now') : t('Cancel')}
          </Button>
          <Button onClick={save} disabled={mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}
              </>
            ) : saleOnly ? (
              t('Save sale details')
            ) : (
              t('Save deal')
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}
