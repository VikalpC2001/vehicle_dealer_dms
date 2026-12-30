import { useFormContext } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/common/MoneyInput'
import { Field, RefSelect } from './verifyFields'
import { PurchasePaymentFields, SalePaymentFields } from '@/components/payments/DealPaymentFields'
import { parsePrice } from '@/components/payments/dealPlan'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

/** Splits `purchase.x` / `sale.x` plan errors into one map per side. */
const sideErrors = (errors, side) =>
  Object.fromEntries(
    Object.entries(errors ?? {})
      .filter(([k]) => k.startsWith(`${side}.`))
      .map(([k, v]) => [k.slice(side.length + 1), v])
  )

/**
 * Step 4 — References & Price. Purchase price + purchase date + seller reference sit on one row; sale
 * price + sale date + buyer reference (also one row) appear ONLY when a buyer was added (`addBuyer`, set in step 3
 * by a buyer-ID upload/scan or manual entry). Everything here is optional — leave any field blank and
 * continue. Reference dropdowns only render when the dealer has references (agent mode has none, so
 * the row shows the price field alone).
 *
 * @param {object} props
 * @param {Array<{referenceId,referenceName,referenceNumber}>} [props.references]
 * @param {boolean} [props.showPurchasePrice] - The user may see (and so enter) the purchase price.
 * @param {boolean} [props.showSalePrice] - The user may see (and so enter) the sale price.
 * @param {boolean} [props.showPayments] - Dealer who can record payments: show how each price is paid.
 *   The payment fields of a side show only with its price.
 * @param {{purchase: object, sale: object}} [props.paymentPlan] - See components/payments/dealPlan.js.
 * @param {(side: 'purchase'|'sale', patch: object) => void} [props.onPaymentPlanChange]
 * @param {Record<string,string>} [props.paymentErrors]
 */
export function StepReferencesPrices({
  references = [],
  showPurchasePrice = true,
  showSalePrice = true,
  showPayments = false,
  paymentPlan,
  onPaymentPlanChange,
  paymentErrors,
}) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext()

  const sellerReferenceId = watch('sellerReferenceId')
  const buyerReferenceId = watch('buyerReferenceId')
  const addBuyer = watch('addBuyer')
  const purchasePrice = parsePrice(watch('purchasePrice'))
  const salePrice = parsePrice(watch('salePrice'))
  // Price, date (and the reference when the dealer has references) on one row.
  const rowClass = cn('grid grid-cols-1 gap-4 sm:grid-cols-2', references.length > 0 && 'lg:grid-cols-3')

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground">{t('Seller')}</h3>
          <p className="text-xs text-muted-foreground">
            {showPurchasePrice
              ? t('Record what you paid the seller and, optionally, who referred them. All optional — leave blank and continue.')
              : t('Record the purchase date and, optionally, who referred the seller. All optional — leave blank and continue.')}
          </p>
        </div>
        <div className={rowClass}>
          {showPurchasePrice && (
            <Field label={t('Purchase price (₹)')} id="purchasePrice" error={errors.purchasePrice?.message}>
              <MoneyInput id="purchasePrice" placeholder="0.00" {...register('purchasePrice')} />
            </Field>
          )}
          <Field label={t('Purchase date')} id="purchaseDate" error={errors.purchaseDate?.message}>
            <Input id="purchaseDate" type="date" {...register('purchaseDate')} />
          </Field>
          {references.length > 0 && (
            <RefSelect
              id="sellerReferenceId"
              label={t('Seller reference (optional)')}
              value={sellerReferenceId}
              onValueChange={(val) => setValue('sellerReferenceId', val, { shouldDirty: true })}
              references={references}
            />
          )}
        </div>
        {showPayments && showPurchasePrice && paymentPlan && (
          <PurchasePaymentFields
            idPrefix="wizard-purchase"
            price={purchasePrice}
            value={paymentPlan.purchase}
            onChange={(patch) => onPaymentPlanChange?.('purchase', patch)}
            errors={sideErrors(paymentErrors, 'purchase')}
          />
        )}
      </section>

      {addBuyer && (
        <section className="space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-muted-foreground">{t('Buyer')}</h3>
            <p className="text-xs text-muted-foreground">
              {showSalePrice
                ? t('Record what the buyer paid and, optionally, who referred them.')
                : t('Record the sale date and, optionally, who referred the buyer.')}
            </p>
          </div>
          <div className={rowClass}>
            {showSalePrice && (
              <Field label={t('Sale price (₹)')} id="salePrice" error={errors.salePrice?.message}>
                <MoneyInput id="salePrice" placeholder="0.00" {...register('salePrice')} />
              </Field>
            )}
            <Field label={t('Sale date')} id="saleDate" error={errors.saleDate?.message}>
              <Input id="saleDate" type="date" aria-describedby="saleDate-hint" {...register('saleDate')} />
              <p id="saleDate-hint" className="text-xs text-muted-foreground">
                {t('Saved as the sold date when the status is Sold or Complete.')}
              </p>
            </Field>
            {references.length > 0 && (
              <RefSelect
                id="buyerReferenceId"
                label={t('Buyer reference (optional)')}
                value={buyerReferenceId}
                onValueChange={(val) => setValue('buyerReferenceId', val, { shouldDirty: true })}
                references={references}
              />
            )}
          </div>
          {showPayments && showSalePrice && paymentPlan && (
            <SalePaymentFields
              idPrefix="wizard-sale"
              price={salePrice}
              value={paymentPlan.sale}
              onChange={(patch) => onPaymentPlanChange?.('sale', patch)}
              errors={sideErrors(paymentErrors, 'sale')}
            />
          )}
        </section>
      )}
    </div>
  )
}
