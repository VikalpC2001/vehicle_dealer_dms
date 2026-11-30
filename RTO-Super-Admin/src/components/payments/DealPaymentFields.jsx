import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Check, Landmark, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/common/MoneyInput'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { FormField, MethodSelect } from '@/components/payments/PaymentFormFields'
import { nowAmount, nowForMode, purchasePending, saleNowInput, saleNumbers } from '@/components/payments/dealPlan'
import { bankService, getBankId } from '@/services/bankService'
import { SALE_MODES, formatMoney, round2 } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

/**
 * Amount box of a plan (the plan keeps the typed text): numbers only, and never above `max` — typing
 * past it stops at the limit, which the hint under the box names.
 */
function PlanMoneyInput({ id, value, onChange, error, max }) {
  return (
    <MoneyInput
      id={id}
      value={value}
      max={max}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={error ? true : undefined}
      aria-describedby={max != null ? `${id}-max` : undefined}
    />
  )
}

/** "Up to ₹X" under an amount box with a limit. */
function MaxHint({ id, max }) {
  if (max == null) return null
  return (
    <p id={`${id}-max`} className="text-xs text-muted-foreground">
      {t('Up to {amount}', { amount: formatMoney(max) })}
    </p>
  )
}

/** "Pending after this: ₹X" (or "Nothing pending") under a paid-now amount. */
function LeftAfter({ left, label = t('Pending after this') }) {
  if (left == null || Number.isNaN(left)) return null
  return left > 0 ? (
    <p className="text-sm" aria-live="polite">
      <span className="text-muted-foreground">{label}: </span>
      <span className="font-semibold text-warning">{formatMoney(left)}</span>
    </p>
  ) : (
    <p className="text-sm text-success" aria-live="polite">
      {t('Nothing pending after this.')}
    </p>
  )
}

/**
 * What is paid to the seller now, under the purchase price. Starts at the whole pending amount (the
 * dealer lowers it when holding money back) and asks for the reason while something stays pending.
 *
 * @param {object} props
 * @param {string} props.idPrefix - Unique prefix for input ids.
 * @param {number|null} props.price - Purchase price (nothing shows until it is above 0).
 * @param {number} [props.alreadyPaid] - Paid to the seller before.
 * @param {object} props.value - Purchase plan (see dealPlan.js).
 * @param {(patch: object) => void} props.onChange
 * @param {Record<string,string>} [props.errors] - Keyed by plan field.
 */
export function PurchasePaymentFields({ idPrefix, price, alreadyPaid = 0, value, onChange, errors = {} }) {
  if (!(price > 0)) return null
  const pending = purchasePending(price, alreadyPaid)
  if (pending <= 0) {
    return <p className="text-sm text-success">{t('The seller is fully paid ({amount}).', { amount: formatMoney(alreadyPaid) })}</p>
  }
  const now = nowAmount(value.paidNow, pending)
  const left = Number.isNaN(now) ? null : round2(pending - now)
  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
      <p className="text-xs font-medium text-muted-foreground">
        {alreadyPaid > 0
          ? t('Already paid {paid} · {pending} still to pay', { paid: formatMoney(alreadyPaid), pending: formatMoney(pending) })
          : t('Payment to the seller')}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <FormField label={t('Paid now (₹)')} id={`${idPrefix}-paid-now`} error={errors.paidNow}>
          <PlanMoneyInput
            id={`${idPrefix}-paid-now`}
            value={value.paidNow ?? String(pending)}
            onChange={(v) => onChange({ paidNow: v })}
            error={errors.paidNow}
            max={pending}
          />
          <MaxHint id={`${idPrefix}-paid-now`} max={pending} />
        </FormField>
        <FormField label={t('Date')} id={`${idPrefix}-paid-on`} error={errors.paidOn}>
          <Input
            id={`${idPrefix}-paid-on`}
            type="date"
            value={value.paidOn ?? ''}
            onChange={(e) => onChange({ paidOn: e.target.value })}
          />
        </FormField>
        <FormField label={t('Method')} id={`${idPrefix}-method`}>
          <MethodSelect id={`${idPrefix}-method`} value={value.method} onChange={(m) => onChange({ method: m })} />
        </FormField>
      </div>
      <LeftAfter left={left} />
      {left > 0 && (
        <FormField label={t('Reason for holding money (optional)')} id={`${idPrefix}-note`}>
          <Input
            id={`${idPrefix}-note`}
            maxLength={255}
            placeholder={t('e.g. RC book not handed over yet')}
            value={value.note ?? ''}
            onChange={(e) => onChange({ note: e.target.value })}
          />
        </FormField>
      )}
    </div>
  )
}

/**
 * Full payment / Part payment / Finance (loan) as three radio cards.
 *
 * @param {object} props
 * @param {string} props.value
 * @param {(mode: string) => void} props.onChange
 * @param {string} props.labelId - id of the visible group label.
 */
export function SaleModeCards({ value, onChange, labelId }) {
  return (
    <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {SALE_MODES.map((opt) => {
        const selected = value === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(opt.value)}
            className={cn(
              'relative rounded-lg border p-3 text-left text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              selected ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted/40'
            )}
          >
            {selected && <Check className="absolute right-2 top-2 h-4 w-4 text-primary" aria-hidden="true" />}
            <span className="block pr-5 font-semibold text-foreground">{opt.label}</span>
            <span className="mt-1 block text-xs">{opt.description}</span>
          </button>
        )
      })}
    </div>
  )
}

/**
 * How the buyer pays, under the sale price: the mode, the bank and loan for finance (with the down
 * payment worked out), the due date of what stays pending, and what the buyer pays now. Full payment
 * has no amount box, only "the buyer paid the full amount now" (ticked for a new price); part payment
 * asks for the amount received now (starts empty); finance asks for the down payment received now.
 *
 * @param {object} props
 * @param {string} props.idPrefix
 * @param {number|null} props.price - Sale price (nothing shows until it is above 0).
 * @param {{buyer?:number, bank?:number}} [props.already] - Received before.
 * @param {object} props.value - Sale plan (see dealPlan.js).
 * @param {(patch: object) => void} props.onChange
 * @param {Record<string,string>} [props.errors]
 * @param {{bankId:string, bankName:string}|null} [props.currentFinance] - Keeps a since-deactivated bank selectable.
 */
export function SalePaymentFields({ idPrefix, price, already = {}, value, onChange, errors = {}, currentFinance = null }) {
  const isFinance = value.mode === 'FINANCE'
  const { data: ddl = [], isLoading: banksLoading } = useQuery({
    queryKey: ['dealer-banks', 'ddl'],
    queryFn: () => bankService.getDdl(),
    enabled: price > 0 && isFinance,
  })
  const bankOptions = useMemo(() => {
    if (!currentFinance || ddl.some((b) => getBankId(b) === currentFinance.bankId)) return ddl
    return [...ddl, { bankId: currentFinance.bankId, name: t('{bank} (inactive)', { bank: currentFinance.bankName }) }]
  }, [ddl, currentFinance])

  if (!(price > 0)) return null
  const { loan, buyerShare, buyerPending } = saleNumbers(price, value, already)
  const isFull = value.mode === 'FULL'
  const fullNow = value.receivedNow == null // full payment: paid in full now (no amount box)
  const now = nowAmount(saleNowInput(value), buyerPending)
  const left = Number.isNaN(now) ? null : round2(buyerPending - now)
  const showDueDate = value.mode === 'PARTIAL' || (left != null && left > 0)
  const modeLabelId = `${idPrefix}-mode-label`
  const setMode = (mode) => {
    if (mode !== value.mode) onChange({ mode, receivedNow: nowForMode(value, mode) })
  }

  const dateField = (
    <FormField label={t('Date')} id={`${idPrefix}-received-on`} error={errors.receivedOn}>
      <Input
        id={`${idPrefix}-received-on`}
        type="date"
        value={value.receivedOn ?? ''}
        onChange={(e) => onChange({ receivedOn: e.target.value })}
      />
    </FormField>
  )
  const methodField = (
    <FormField label={t('Method')} id={`${idPrefix}-received-method`}>
      <MethodSelect id={`${idPrefix}-received-method`} value={value.method} onChange={(m) => onChange({ method: m })} />
    </FormField>
  )

  return (
    <div className="space-y-4 rounded-lg border border-border bg-muted/20 p-3">
      <div className="space-y-2">
        <Label id={modeLabelId}>{t('How the buyer pays')}</Label>
        <SaleModeCards labelId={modeLabelId} value={value.mode} onChange={setMode} />
      </div>

      {isFinance && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Landmark className="h-4 w-4 text-muted-foreground" /> {t('Loan')}
          </p>
          {!banksLoading && bankOptions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-3 text-sm">
              <p className="text-muted-foreground">{t('You have no bank yet.')}</p>
              <Link to="/dealer/banks" className="mt-1 inline-block font-medium text-primary hover:underline">
                {t('Add a bank on the Banks page')}
              </Link>
              {errors.bankId && <p className="mt-1 text-sm text-destructive">{errors.bankId}</p>}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormField label={t('Bank')} id={`${idPrefix}-bank`} error={errors.bankId}>
                <Select
                  value={value.bankId || ''}
                  onValueChange={(id) =>
                    onChange({ bankId: id, bankName: bankOptions.find((b) => getBankId(b) === id)?.name ?? '' })
                  }
                  disabled={banksLoading}
                >
                  <SelectTrigger id={`${idPrefix}-bank`} aria-invalid={errors.bankId ? true : undefined}>
                    <SelectValue placeholder={banksLoading ? t('Loading banks…') : t('Choose the bank')} />
                  </SelectTrigger>
                  <SelectContent>
                    {bankOptions.map((b) => (
                      <SelectItem key={getBankId(b)} value={getBankId(b)}>
                        {b.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField label={t('Loan amount (₹)')} id={`${idPrefix}-loan`} error={errors.loanAmount}>
                <PlanMoneyInput
                  id={`${idPrefix}-loan`}
                  value={value.loanAmount ?? ''}
                  onChange={(v) => onChange({ loanAmount: v })}
                  error={errors.loanAmount}
                  max={price}
                />
                <MaxHint id={`${idPrefix}-loan`} max={price} />
              </FormField>
            </div>
          )}
          <p className="rounded-md bg-muted/40 px-3 py-2 text-sm" aria-live="polite">
            <span className="text-muted-foreground">{t('Down payment =')} </span>
            {formatMoney(price)} − {loan > 0 ? formatMoney(loan) : t('₹ loan')} ={' '}
            <span className={cn('font-semibold', buyerShare != null && buyerShare < 0 && 'text-destructive')}>
              {loan > 0 && buyerShare != null ? formatMoney(buyerShare) : '—'}
            </span>
            {already.bank > 0 && (
              <span className="block text-xs text-muted-foreground">
                {t('The bank already paid {amount}.', { amount: formatMoney(already.bank) })}
              </span>
            )}
          </p>
        </div>
      )}

      {buyerPending > 0 ? (
        <div className="space-y-3">
          <p className="text-xs font-medium text-muted-foreground">
            {already.buyer > 0
              ? t('The buyer already paid {paid} · {pending} still to receive', {
                  paid: formatMoney(already.buyer),
                  pending: formatMoney(buyerPending),
                })
              : isFinance
                ? t('Down payment from the buyer')
                : t('Payment from the buyer')}
          </p>
          {isFull ? (
            <>
              <div className="flex items-start gap-2">
                <Checkbox
                  id={`${idPrefix}-full-now`}
                  className="mt-0.5"
                  checked={fullNow}
                  onCheckedChange={(checked) => onChange({ receivedNow: checked === true ? null : '' })}
                />
                <Label htmlFor={`${idPrefix}-full-now`} className="cursor-pointer font-normal leading-snug">
                  {t('The buyer paid the full {amount} now', { amount: formatMoney(buyerPending) })}
                </Label>
              </div>
              {fullNow ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {dateField}
                  {methodField}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {t('Not received yet: {amount} stays pending. Record it later with “Receive from buyer” on the vehicle’s Payments tab.', {
                    amount: formatMoney(buyerPending),
                  })}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <FormField
                  label={isFinance ? t('Down payment received now (₹)') : t('Received now (₹)')}
                  id={`${idPrefix}-received-now`}
                  error={errors.receivedNow}
                >
                  <PlanMoneyInput
                    id={`${idPrefix}-received-now`}
                    value={value.receivedNow ?? String(buyerPending)}
                    onChange={(v) => onChange({ receivedNow: v })}
                    error={errors.receivedNow}
                    max={buyerPending}
                  />
                  <MaxHint id={`${idPrefix}-received-now`} max={buyerPending} />
                </FormField>
                {dateField}
                {methodField}
              </div>
              <LeftAfter left={left} label={t('Buyer still owes after this')} />
            </>
          )}
        </div>
      ) : (
        buyerShare != null && (
          <p className="text-sm text-success">{t('The buyer has paid everything they owe.')}</p>
        )
      )}

      {showDueDate && (
        <FormField
          label={left != null && left >= buyerPending ? t('Due date (optional)') : t('Due date for the rest (optional)')}
          id={`${idPrefix}-due`}
          hint={t('If the buyer still owes money after this date, it shows as overdue.')}
        >
          <div className="flex gap-2">
            <Input
              id={`${idPrefix}-due`}
              type="date"
              className="sm:max-w-[12rem]"
              value={value.dueDate ?? ''}
              onChange={(e) => onChange({ dueDate: e.target.value })}
            />
            {value.dueDate && (
              <Button type="button" variant="ghost" size="icon" onClick={() => onChange({ dueDate: '' })} aria-label={t('Clear due date')}>
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </FormField>
      )}
    </div>
  )
}
