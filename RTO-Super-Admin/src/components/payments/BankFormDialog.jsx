import { useForm } from 'react-hook-form'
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
import { MobileInput } from '@/components/common/MobileInput'
import { Textarea } from '@/components/ui/textarea'
import { FormField } from '@/components/payments/PaymentFormFields'
import { bankSchema, defaultBankValues } from '@/components/payments/paymentSchemas'
import { parseValidationErrors } from '@/lib/authErrors'
import { normalizeMobile } from '@/lib/inputMasks'
import { t } from '@/i18n'

/** Blank optional text → `null` (clears it on the server). */
const orNull = (v) => v?.trim() || null

/**
 * Adds or edits a bank / finance company (name, branch, contact, note).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {object|null} [props.bank] - The bank being edited; omit to add one.
 * @param {(payload: object) => Promise<unknown>} props.onSubmit
 * @param {boolean} [props.loading]
 */
export function BankFormDialog({ open, onOpenChange, bank, onSubmit, loading }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{bank ? t('Edit bank') : t('Add bank')}</DialogTitle>
          <DialogDescription>{t('A bank or finance company that pays the loan for your financed sales.')}</DialogDescription>
        </DialogHeader>
        <BankForm bank={bank} onSubmit={onSubmit} loading={loading} />
      </DialogContent>
    </Dialog>
  )
}

function BankForm({ bank, onSubmit, loading }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(bankSchema),
    defaultValues: {
      ...defaultBankValues,
      ...(bank
        ? {
            name: bank.name ?? '',
            branch: bank.branch ?? '',
            contactName: bank.contactName ?? '',
            contactNumber: normalizeMobile(bank.contactNumber),
            note: bank.note ?? '',
          }
        : {}),
    },
  })

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit({
        name: values.name.trim(),
        branch: orNull(values.branch),
        contactName: orNull(values.contactName),
        contactNumber: orNull(values.contactNumber),
        note: orNull(values.note),
      })
    } catch (err) {
      Object.entries(parseValidationErrors(err)).forEach(([field, message]) => setError(field, { message }))
    }
  }

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4" noValidate>
      <FormField label={t('Bank name')} id="bank-name" error={errors.name?.message}>
        <Input
          id="bank-name"
          placeholder={t('e.g. HDFC Bank')}
          aria-invalid={errors.name ? true : undefined}
          {...register('name')}
        />
      </FormField>
      <FormField label={t('Branch (optional)')} id="bank-branch" error={errors.branch?.message}>
        <Input id="bank-branch" placeholder={t('e.g. MG Road')} {...register('branch')} />
      </FormField>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FormField label={t('Contact person (optional)')} id="bank-contact-name" error={errors.contactName?.message}>
          <Input id="bank-contact-name" placeholder={t('e.g. Rahul Sharma')} {...register('contactName')} />
        </FormField>
        <FormField label={t('Contact number (optional)')} id="bank-contact-number" error={errors.contactNumber?.message}>
          <MobileInput
            id="bank-contact-number"
            placeholder={t('e.g. {number}', { number: '9876543210' })}
            aria-invalid={errors.contactNumber ? true : undefined}
            {...register('contactNumber')}
          />
        </FormField>
      </div>
      <FormField label={t('Note (optional)')} id="bank-note" error={errors.note?.message}>
        <Textarea id="bank-note" rows={2} placeholder={t('e.g. Loan officer visits on Mondays')} {...register('note')} />
      </FormField>
      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving...')}
          </>
        ) : bank ? (
          t('Save changes')
        ) : (
          t('Add bank')
        )}
      </Button>
    </form>
  )
}
