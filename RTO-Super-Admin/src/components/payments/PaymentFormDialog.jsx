import { useMemo } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/common/MoneyInput'
import { Textarea } from '@/components/ui/textarea'
import { FormField, MethodSelect } from '@/components/payments/PaymentFormFields'
import { defaultPaymentValues, paymentSchema } from '@/components/payments/paymentSchemas'
import { parseValidationErrors } from '@/lib/authErrors'
import { formatMoney, isValidAmount, round2, todayIso } from '@/lib/payments'
import { t } from '@/i18n'

const COPY = {
  SELLER: { title: t('Pay seller'), description: t('Record money you paid to the seller.'), submit: t('Save payment') },
  BUYER: { title: t('Receive from buyer'), description: t('Record money you received from the buyer.'), submit: t('Save payment') },
  BANK: { title: t('Receive from bank'), description: t('Record money the bank paid for this vehicle.'), submit: t('Save payment') },
}

/**
 * Records one payment for a vehicle: to the seller, from the buyer or from the finance bank. The
 * amount starts at what is still pending for that party and may not go above it; the date starts at
 * today. The form mounts fresh every time the dialog opens, so it always starts from these defaults.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {'SELLER'|'BUYER'|'BANK'|null} props.party
 * @param {number|null} [props.pending] - What is still pending for this party.
 * @param {string} [props.bankName] - Shown for a BANK payment.
 * @param {string} [props.vehicleLabel] - Which vehicle this is for (e.g. its number), shown above the
 *   description when the dialog opens away from that vehicle's page (the Payments lists).
 * @param {(values: { amount: number, paidOn: string, method: string|null, note: string|null }) => Promise<unknown>} props.onSubmit
 * @param {boolean} [props.loading]
 */
export function PaymentFormDialog({ open, onOpenChange, party, pending, bankName, vehicleLabel, onSubmit, loading }) {
  const copy = COPY[party] ?? COPY.SELLER
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>
            {vehicleLabel && <span className="block font-semibold text-foreground wrap-anywhere">{vehicleLabel}</span>}
            {party === 'BANK' && bankName ? t('Record money {bank} paid for this vehicle.', { bank: bankName }) : copy.description}
          </DialogDescription>
        </DialogHeader>
        {pending != null && (
          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm">
            <span className="text-muted-foreground">{t('Pending')}</span>
            <span className="font-semibold">{formatMoney(pending)}</span>
          </div>
        )}
        <PaymentForm pending={pending} onSubmit={onSubmit} loading={loading} submitLabel={copy.submit} />
      </DialogContent>
    </Dialog>
  )
}

function PaymentForm({ pending, onSubmit, loading, submitLabel }) {
  // The pending cap depends on the vehicle, so it is added on top of the shared schema.
  const schema = useMemo(
    () =>
      paymentSchema.refine((v) => pending == null || !isValidAmount(v.amount) || round2(v.amount) <= round2(pending), {
        path: ['amount'],
        message: t('Amount is more than the pending {amount}', { amount: formatMoney(pending) }),
      }),
    [pending]
  )

  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      ...defaultPaymentValues,
      amount: pending > 0 ? String(round2(pending)) : '',
      paidOn: todayIso(),
    },
  })

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit({
        amount: Number(values.amount),
        paidOn: values.paidOn,
        method: values.method || null,
        note: values.note?.trim() || null,
      })
    } catch (err) {
      Object.entries(parseValidationErrors(err)).forEach(([field, message]) => setError(field, { message }))
    }
  }

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4" noValidate>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label={t('Amount (₹)')} id="payment-amount" error={errors.amount?.message}>
          <MoneyInput
            id="payment-amount"
            placeholder="0.00"
            max={pending ?? undefined}
            aria-invalid={errors.amount ? true : undefined}
            {...register('amount')}
          />
        </FormField>
        <FormField label={t('Date')} id="payment-date" error={errors.paidOn?.message}>
          <Input
            id="payment-date"
            type="date"
            aria-invalid={errors.paidOn ? true : undefined}
            {...register('paidOn')}
          />
        </FormField>
      </div>
      <FormField label={t('Method')} id="payment-method" error={errors.method?.message}>
        <Controller
          control={control}
          name="method"
          render={({ field }) => <MethodSelect id="payment-method" value={field.value} onChange={field.onChange} />}
        />
      </FormField>
      <FormField label={t('Note (optional)')} id="payment-note" error={errors.note?.message}>
        <Textarea id="payment-note" rows={2} placeholder={t('e.g. Paid in cash at the showroom')} {...register('note')} />
      </FormField>
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving...')}
          </>
        ) : (
          submitLabel
        )}
      </Button>
    </form>
  )
}
