import { useMemo } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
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
import { FlowAmount } from '@/components/payments/MoneyFlow'
import { FormField, MethodSelect } from '@/components/payments/PaymentFormFields'
import { defaultSettlementValues, settlementSchema } from '@/components/payments/paymentSchemas'
import { parseValidationErrors } from '@/lib/authErrors'
import { formatMoney, isValidAmount, round2, todayIso } from '@/lib/payments'
import { localDigits, t } from '@/i18n'

// Vehicle | Buyer | Pending | Amount — shared by the header row and every line (md and up) so they line up.
const LINE_COLUMNS = 'md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)_9rem_10rem]'

/**
 * Records ONE payment received from a bank that covers one or more of its financed vehicles. Each
 * selected vehicle gets a row whose amount starts at its pending loan (lower it for a part payment;
 * it may not go above the pending or be 0). The total updates as you type.
 *
 * Wide on desktop (one row per vehicle: vehicle, buyer, pending, amount); on a phone each vehicle
 * stacks (vehicle and pending, then buyer, then the amount). The header and the total + save footer
 * stay in place while the body scrolls.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} [props.bankName]
 * @param {Array<{ processId: string, registrationNumber?: string, vehicle?: string, buyerName?: string, pending: number }>} props.loans - the selected unsettled loans
 * @param {(payload: object) => Promise<unknown>} props.onSubmit - receives the POST /settlements body
 * @param {boolean} [props.loading]
 */
export function BankSettlementDialog({ open, onOpenChange, bankName, loans, onSubmit, loading }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Header and footer (total + save) stay put; only the body scrolls. */}
      <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl lg:max-w-4xl">
        <DialogHeader className="shrink-0 border-b border-border pb-4 pl-4 pr-12 pt-5 text-left sm:pl-6 sm:pt-6">
          <DialogTitle>{t('Record bank payment')}</DialogTitle>
          <DialogDescription>
            {bankName
              ? loans.length === 1
                ? t('One payment from {bank} for {count} vehicle. Lower an amount for a part payment.', { bank: bankName, count: loans.length })
                : t('One payment from {bank} for {count} vehicles. Lower an amount for a part payment.', { bank: bankName, count: loans.length })
              : loans.length === 1
                ? t('One payment from the bank for {count} vehicle. Lower an amount for a part payment.', { count: loans.length })
                : t('One payment from the bank for {count} vehicles. Lower an amount for a part payment.', { count: loans.length })}
          </DialogDescription>
        </DialogHeader>
        {loans.length > 0 && <SettlementForm loans={loans} onSubmit={onSubmit} loading={loading} />}
      </DialogContent>
    </Dialog>
  )
}

function SettlementForm({ loans, onSubmit, loading }) {
  const pendingById = useMemo(() => new Map(loans.map((l) => [l.processId, Number(l.pending ?? 0)])), [loans])

  // Each line is capped by its own vehicle's pending loan.
  const schema = useMemo(
    () =>
      settlementSchema.superRefine((v, ctx) => {
        v.lines.forEach((line, i) => {
          const max = pendingById.get(line.processId)
          if (max != null && isValidAmount(line.amount) && round2(line.amount) > round2(max)) {
            ctx.addIssue({
              code: 'custom',
              path: ['lines', i, 'amount'],
              message: t('More than the pending {amount}', { amount: formatMoney(max) }),
            })
          }
        })
      }),
    [pendingById]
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
      ...defaultSettlementValues,
      paidOn: todayIso(),
      lines: loans.map((l) => ({ processId: l.processId, amount: String(round2(l.pending)) })),
    },
  })

  const lines = useWatch({ control, name: 'lines' })
  const total = round2((lines ?? []).reduce((sum, l) => sum + (isValidAmount(l?.amount) ? Number(l.amount) : 0), 0))
  const totalPending = round2(loans.reduce((sum, l) => sum + Number(l.pending ?? 0), 0))

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit({
        paidOn: values.paidOn,
        method: values.method || null,
        reference: values.reference?.trim() || null,
        note: values.note?.trim() || null,
        lines: values.lines.map((l) => ({ processId: l.processId, amount: Number(l.amount) })),
      })
    } catch (err) {
      Object.entries(parseValidationErrors(err)).forEach(([field, message]) => setError(field, { message }))
    }
  }

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <FormField label={t('Date')} id="settlement-date" error={errors.paidOn?.message}>
            <Input id="settlement-date" type="date" aria-invalid={errors.paidOn ? true : undefined} {...register('paidOn')} />
          </FormField>
          <FormField label={t('Method')} id="settlement-method" error={errors.method?.message}>
            <Controller
              control={control}
              name="method"
              render={({ field }) => <MethodSelect id="settlement-method" value={field.value} onChange={field.onChange} />}
            />
          </FormField>
          <FormField
            label={t('Reference (optional)')}
            id="settlement-reference"
            error={errors.reference?.message}
            hint={t('UTR or cheque number')}
            className="sm:col-span-2 lg:col-span-1"
          >
            <Input id="settlement-reference" placeholder={t('e.g. {number}', { number: 'HDFCN26112912345' })} {...register('reference')} />
          </FormField>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-sm font-medium">
              {t('Vehicles')} <span className="text-muted-foreground">({localDigits(loans.length)})</span>
            </p>
            <p className="text-xs text-muted-foreground">{t('{amount} pending in all', { amount: formatMoney(totalPending) })}</p>
          </div>
          <div className="overflow-hidden rounded-lg border border-border">
            <div
              aria-hidden="true"
              className={`hidden gap-x-4 border-b border-border bg-muted/40 px-4 py-2 text-xs font-medium text-muted-foreground md:grid ${LINE_COLUMNS}`}
            >
              <span>{t('Vehicle')}</span>
              <span>{t('Buyer')}</span>
              <span className="text-right">{t('Pending')}</span>
              <span>{t('Amount (₹)')}</span>
            </div>
            <div className="divide-y divide-border">
              {loans.map((loan, i) => {
                const error = errors.lines?.[i]?.amount?.message
                const inputId = `settlement-line-${i}`
                return (
                  // Phone: vehicle | pending, then buyer, then the amount (full width). md+: one row of
                  // four columns. `relative` keeps the sr-only labels positioned inside the scrolling body.
                  <div
                    key={loan.processId}
                    className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 p-3 md:items-center md:gap-x-4 md:px-4 ${LINE_COLUMNS}`}
                  >
                    <input type="hidden" {...register(`lines.${i}.processId`)} />
                    <div className="min-w-0">
                      <label htmlFor={inputId} className="block cursor-pointer font-semibold wrap-anywhere">
                        {loan.registrationNumber || t('Vehicle')}
                      </label>
                      {loan.vehicle && <p className="text-xs text-muted-foreground wrap-anywhere">{loan.vehicle}</p>}
                    </div>
                    <p className="order-2 col-span-2 min-w-0 text-sm wrap-anywhere md:order-none md:col-span-1">
                      <span className="text-muted-foreground md:sr-only">{t('Buyer:')} </span>
                      {loan.buyerName || <span className="text-muted-foreground">—</span>}
                    </p>
                    <div className="order-1 text-right md:order-none">
                      <p className="text-xs text-muted-foreground md:sr-only">{t('Pending')}</p>
                      <FlowAmount direction="in" amount={loan.pending} />
                    </div>
                    <div className="order-3 col-span-2 md:order-none md:col-span-1">
                      <MoneyInput
                        id={inputId}
                        placeholder="0.00"
                        max={loan.pending}
                        aria-label={loan.registrationNumber ? t('Amount for {vehicle}', { vehicle: loan.registrationNumber }) : t('Amount for this vehicle')}
                        aria-invalid={error ? true : undefined}
                        {...register(`lines.${i}.amount`)}
                      />
                      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {errors.lines?.message && <p className="text-sm text-destructive">{errors.lines.message}</p>}
        </div>

        <FormField label={t('Note (optional)')} id="settlement-note" error={errors.note?.message}>
          <Textarea id="settlement-note" rows={2} placeholder={t('e.g. Disbursement for November')} {...register('note')} />
        </FormField>
      </div>

      <div className="flex shrink-0 flex-col gap-3 border-t border-border bg-muted/30 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center justify-between gap-3 sm:justify-start" aria-live="polite">
          <span className="text-sm text-muted-foreground">{t('Total')}</span>
          <FlowAmount direction="in" amount={total} className="text-lg" />
        </div>
        <Button type="submit" className="h-auto min-h-10 w-full whitespace-normal sm:w-auto" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving...')}
            </>
          ) : (
            t('Save bank payment of {amount}', { amount: formatMoney(total) })
          )}
        </Button>
      </div>
    </form>
  )
}
