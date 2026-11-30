import { useEffect } from 'react'
import { useFormContext } from 'react-hook-form'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { MobileInput } from '@/components/common/MobileInput'
import { Field } from './verifyFields'
import { t } from '@/i18n'

/**
 * Step 3 — Seller & Buyer. The seller (= vehicle owner) is always shown and required. The buyer
 * block is ALWAYS shown; the buyer is entered manually (name + mobile; address optional). When a
 * buyer ID was uploaded in step 1 its OCR pre-fills the buyer name/address (see the wizard's runOcr) —
 * there is no in-step buyer-ID upload/scan control. `buyerIdUploaded` reflects whether a buyer ID was
 * ACTUALLY uploaded in step 1 (not merely configured); it tailors the helper text and keeps a
 * captured buyer marked. `addBuyer` tracks whether the process has a buyer — true iff the buyer ID
 * was uploaded in step 1 OR a buyer name/mobile/other number is present — so `assembleStartPayload`
 * emits the BUYER and step 4 reveals the buyer price/reference. It is recomputed on every change (both
 * directions): clearing the buyer flips it back off and discards the now-orphaned sale price / buyer
 * reference, keeping the process seller-only.
 *
 * Each person has an optional "Other number" (a second phone) next to the mobile; it can't repeat
 * that person's mobile (see the schema's superRefine).
 *
 * @param {object} props
 * @param {boolean} [props.buyerIdUploaded] - Whether a Buyer-ID document was uploaded in step 1.
 */
export function StepPersons({ buyerIdUploaded = false }) {
  const {
    register,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext()

  const buyerName = watch('buyerName')
  const buyerMobile = watch('buyerMobile')
  const buyerAlternateMobile = watch('buyerAlternateMobile')

  // addBuyer mirrors the actual buyer state so the payload/step-4/review stay consistent: on when the
  // buyer ID was uploaded in step 1 or a buyer name/mobile/other number exists, off otherwise (an other
  // number alone turns it on so the schema asks for the name + mobile instead of dropping it). When
  // there's no buyer, drop the buyer-only downstream fields so a stale sale price / buyer reference
  // can't leak.
  useEffect(() => {
    const hasBuyer = Boolean(
      buyerIdUploaded || buyerName?.trim() || buyerMobile?.trim() || buyerAlternateMobile?.trim()
    )
    setValue('addBuyer', hasBuyer, { shouldDirty: true })
    if (!hasBuyer) {
      setValue('salePrice', '', { shouldDirty: true })
      setValue('buyerReferenceId', '', { shouldDirty: true })
    }
  }, [buyerIdUploaded, buyerName, buyerMobile, buyerAlternateMobile, setValue])

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground">{t('Seller / Owner')}</h3>
          <p className="text-xs text-muted-foreground">
            {t("The vehicle owner is the seller — name & address auto-fill from the RC book. The RC has no phone, so enter the seller's mobile. Seller details are required.")}
          </p>
        </div>
        <Field label={t('Name')} id="sellerName" required error={errors.sellerName?.message}>
          <Input id="sellerName" placeholder={t('Owner name')} {...register('sellerName')} />
        </Field>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('Mobile Number')} id="sellerMobile" required error={errors.sellerMobile?.message}>
            <MobileInput id="sellerMobile" {...register('sellerMobile')} />
          </Field>
          <Field label={t('Other number (optional)')} id="sellerAlternateMobile" error={errors.sellerAlternateMobile?.message}>
            <MobileInput id="sellerAlternateMobile" autoComplete="off" {...register('sellerAlternateMobile')} />
          </Field>
        </div>
        <Field label={t('Address')} id="sellerAddress" error={errors.sellerAddress?.message}>
          <Textarea id="sellerAddress" placeholder={t('House no, street, area, city, state - pincode')} {...register('sellerAddress')} />
        </Field>
      </section>

      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-muted-foreground">{t('Buyer')}</h3>
          <p className="text-xs text-muted-foreground">
            {buyerIdUploaded
              ? t('Buyer ID was uploaded in step {step} — verify the details below and add the mobile number.', { step: 1 })
              : t('Enter the buyer details below, or leave blank if there is no buyer.')}
          </p>
        </div>
        <Field label={t('Name')} id="buyerName" error={errors.buyerName?.message}>
          <Input id="buyerName" placeholder={t('Buyer name')} {...register('buyerName')} />
        </Field>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Field label={t('Mobile Number')} id="buyerMobile" error={errors.buyerMobile?.message}>
            <MobileInput id="buyerMobile" {...register('buyerMobile')} />
          </Field>
          <Field label={t('Other number (optional)')} id="buyerAlternateMobile" error={errors.buyerAlternateMobile?.message}>
            <MobileInput id="buyerAlternateMobile" autoComplete="off" {...register('buyerAlternateMobile')} />
          </Field>
        </div>
        <Field label={t('Address')} id="buyerAddress" error={errors.buyerAddress?.message}>
          <Textarea id="buyerAddress" placeholder={t('Buyer address')} {...register('buyerAddress')} />
        </Field>
      </section>
    </div>
  )
}
