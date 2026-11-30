import { useState } from 'react'
import { nowAmount, parsePrice, saleNowInput, saleNumbers } from '@/components/payments/dealPlan'
import { SALE_MODE_LABEL, formatDay, formatMoney, round2 } from '@/lib/payments'
import { FileText } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PhotoGalleryDialog } from './PhotoGalleryDialog'
import { saleDateKept, toAppImageUrl } from '@/lib/vehicleProcess'
import { formatCurrency } from '@/lib/utils'
import { PROCESS_STATUS_LABEL, PROCESS_STATUS_COLOUR } from '@/lib/processStatus'
import { localDigits, t } from '@/i18n'

/** Amber "Open" swatch — matches the Open card in StepStatus (there is no terminal colour for it). */
const OPEN_COLOUR = '#f59e0b'

/**
 * Step 6 — read-only review of everything before the single create call.
 *
 * @param {object} props
 * @param {object} props.values - Wizard form values.
 * @param {Record<string, object>} props.slots - Upload slots (uploaded ones are shown).
 * @param {Array<{referenceId,referenceName,referenceNumber}>} props.references
 * @param {{purchase: object, sale: object}|null} [props.paymentPlan] - How each price is paid (dealers).
 */
export function StepReviewSubmit({ values, slots, references = [], paymentPlan = null }) {
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [galleryIndex, setGalleryIndex] = useState(0)
  const uploaded = Object.values(slots).filter((s) => s.status === 'uploaded')
  const dealNumber = (values.dealNumber ?? '').trim()
  // Mapped to the same shape DocumentsPanel/PhotoGalleryDialog use, so the review preview matches the
  // vehicle-details Documents tab (image + PDF viewer with navigation, print, download).
  const photos = uploaded.map((slot) => ({
    photoUrl: slot.publicUrl,
    category: slot.category,
    imageName: slot.fileKey,
  }))
  const sellerRef = references.find((r) => r.referenceId === values.sellerReferenceId)
  const buyerRef = references.find((r) => r.referenceId === values.buyerReferenceId)
  // A non-empty price string is always a valid number (the step-4 schema enforces it), so show it.
  const purchasePrice = (values.purchasePrice ?? '').trim()
  const salePrice = (values.salePrice ?? '').trim()
  // The BUYER person is created only when addBuyer AND both name + mobile are present (see
  // assembleStartPayload), so gate the buyer card on the same condition to stay consistent.
  const hasBuyer = Boolean(values.addBuyer && values.buyerName?.trim() && values.buyerMobile?.trim())

  const vehicleRows = [
    [t('Registration Number'), values.registrationNumber],
    [t('Registration Date'), localDigits(values.registrationDate)],
    [t('Make'), values.make],
    [t('Model'), values.model],
    [t('Chassis Number'), values.chassisNumber],
    [t('Engine Number'), values.engineNumber],
    [t('Vehicle Type'), values.vehicleType],
    [t('Mfg. Month / Year'), localDigits([values.manufactureMonth, values.manufactureYear].filter(Boolean).join(' / '))],
  ].filter(([, value]) => value)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">{t('Status:')}</span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs font-medium">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: values.status ? PROCESS_STATUS_COLOUR[values.status] : OPEN_COLOUR }}
            />
            {values.status ? PROCESS_STATUS_LABEL[values.status] ?? values.status : t('Open')}
          </span>
        </div>
        {dealNumber && (
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">{t('Deal Number:')}</span>
            <span className="font-medium">{dealNumber}</span>
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('Vehicle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {vehicleRows.map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="text-sm font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {(values.sellerName || values.sellerMobile || values.sellerAddress) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('Seller / Owner')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {values.sellerName && <p className="font-medium">{values.sellerName}</p>}
            {values.sellerMobile && <p className="text-muted-foreground">{values.sellerMobile}</p>}
            {values.sellerAlternateMobile?.trim() && (
              <p className="text-muted-foreground">{t('Other number: {number}', { number: values.sellerAlternateMobile.trim() })}</p>
            )}
            {values.sellerAddress && <p className="text-muted-foreground">{values.sellerAddress}</p>}
          </CardContent>
        </Card>
      )}

      {hasBuyer && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('Buyer')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">{values.buyerName}</p>
            <p className="text-muted-foreground">{values.buyerMobile}</p>
            {values.buyerAlternateMobile?.trim() && (
              <p className="text-muted-foreground">{t('Other number: {number}', { number: values.buyerAlternateMobile.trim() })}</p>
            )}
            {values.buyerAddress && <p className="text-muted-foreground">{values.buyerAddress}</p>}
          </CardContent>
        </Card>
      )}

      {(purchasePrice || salePrice || values.purchaseDate || values.saleDate) && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
          {values.purchaseDate && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{t('Purchase date:')}</span>
              <span className="font-medium">{formatDay(values.purchaseDate)}</span>
            </div>
          )}
          {purchasePrice && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{t('Purchase price:')}</span>
              <span className="font-medium">{formatCurrency(Number(purchasePrice))}</span>
            </div>
          )}
          {salePrice && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{t('Sale price:')}</span>
              <span className="font-medium">{formatCurrency(Number(salePrice))}</span>
            </div>
          )}
          {hasBuyer && values.saleDate && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">{t('Sale date:')}</span>
              {saleDateKept(values) ? (
                <span className="font-medium">{formatDay(values.saleDate)}</span>
              ) : (
                <span className="text-muted-foreground">{t('not saved (the status is not Sold or Complete)')}</span>
              )}
            </div>
          )}
        </div>
      )}

      {paymentPlan && <PaymentPlanSummary values={values} plan={paymentPlan} />}

      {(sellerRef || buyerRef) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t('References:')}</span>
          {sellerRef && (
            <Badge variant="secondary">
              {t('Seller: {name} ({number})', { name: sellerRef.referenceName, number: sellerRef.referenceNumber })}
            </Badge>
          )}
          {buyerRef && (
            <Badge variant="secondary">
              {t('Buyer: {name} ({number})', { name: buyerRef.referenceName, number: buyerRef.referenceNumber })}
            </Badge>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('Documents ({count})', { count: uploaded.length })}</CardTitle>
        </CardHeader>
        <CardContent>
          {uploaded.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('No documents uploaded.')}</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {uploaded.map((slot, i) => (
                <figure key={slot.category} className="space-y-1">
                  <div className="group relative aspect-square overflow-hidden rounded-md border border-border bg-muted/30">
                    {slot.isPdf ? (
                      <object
                        data={`${toAppImageUrl(slot.publicUrl)}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
                        type="application/pdf"
                        aria-label={slot.category}
                        className="pointer-events-none h-full w-full bg-white"
                      >
                        <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted-foreground">
                          <FileText className="h-6 w-6" />
                          <span className="text-[11px] font-medium">PDF</span>
                        </div>
                      </object>
                    ) : (
                      <img
                        src={slot.previewUrl || slot.publicUrl}
                        alt={slot.category}
                        className="pointer-events-none h-full w-full object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setGalleryIndex(i)
                        setGalleryOpen(true)
                      }}
                      className="absolute inset-0 cursor-pointer transition group-hover:bg-black/5"
                      aria-label={t('Preview {name}', { name: slot.category })}
                    />
                  </div>
                  <figcaption className="truncate text-xs text-muted-foreground">{slot.category}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <PhotoGalleryDialog
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        photos={photos}
        index={galleryIndex}
        onIndexChange={setGalleryIndex}
      />
    </div>
  )
}

/** One line per side: what is paid now and what stays pending (and how the buyer pays). */
function PaymentPlanSummary({ values, plan }) {
  const purchasePrice = parsePrice(values.purchasePrice)
  const salePrice = values.addBuyer ? parsePrice(values.salePrice) : null
  const lines = []
  if (purchasePrice > 0) {
    const paid = round2(nowAmount(plan.purchase.paidNow, purchasePrice))
    const left = round2(purchasePrice - paid)
    const note = plan.purchase.note?.trim()
    const amounts = { paid: formatMoney(paid), left: formatMoney(left), note }
    lines.push(
      left > 0
        ? note
          ? t('Seller: paid now {paid} · {left} pending ({note})', amounts)
          : t('Seller: paid now {paid} · {left} pending', amounts)
        : t('Seller: paid now {paid}', amounts)
    )
  }
  if (salePrice > 0) {
    const { loan, buyerShare } = saleNumbers(salePrice, plan.sale)
    const got = round2(nowAmount(saleNowInput(plan.sale), buyerShare))
    const left = round2(buyerShare - got)
    const how =
      plan.sale.mode === 'FINANCE'
        ? t('Finance: {bank} loan {loan}, down payment {down}', {
            bank: plan.sale.bankName || t('bank'),
            loan: formatMoney(loan),
            down: formatMoney(buyerShare),
          })
        : SALE_MODE_LABEL[plan.sale.mode]
    const amounts = { how, got: formatMoney(got), left: formatMoney(left) }
    lines.push(
      left > 0
        ? plan.sale.dueDate
          ? t('Buyer: {how} · received now {got} · {left} pending by {date}', { ...amounts, date: formatDay(plan.sale.dueDate) })
          : t('Buyer: {how} · received now {got} · {left} pending', amounts)
        : t('Buyer: {how} · received now {got}', amounts)
    )
  }
  if (lines.length === 0) return null
  return (
    <div className="space-y-1 rounded-lg border border-border bg-muted/20 p-3 text-sm wrap-anywhere">
      <p className="font-medium">{t('Payments')}</p>
      {lines.map((line) => (
        <p key={line} className="text-muted-foreground">
          {line}
        </p>
      ))}
    </div>
  )
}
