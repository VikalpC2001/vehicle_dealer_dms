import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { FormField } from '@/components/payments/PaymentFormFields'
import { defaultVoidValues, voidSchema } from '@/components/payments/paymentSchemas'
import { parseValidationErrors } from '@/lib/authErrors'
import { t } from '@/i18n'

/**
 * Voids a payment (or a bank payment) with a required reason. Payments are never edited or
 * deleted: a voided one stays in the history, struck through, and no longer counts in any total.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.title
 * @param {React.ReactNode} [props.description]
 * @param {(reason: string) => Promise<unknown>} props.onSubmit
 * @param {boolean} [props.loading]
 * @param {string} [props.confirmLabel]
 */
export function VoidDialog({ open, onOpenChange, title, description, onSubmit, loading, confirmLabel = t('Void payment') }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {description ?? t('It stays in the history, struck through, and no longer counts in the totals.')}
          </DialogDescription>
        </DialogHeader>
        <VoidForm onSubmit={onSubmit} onCancel={() => onOpenChange(false)} loading={loading} confirmLabel={confirmLabel} />
      </DialogContent>
    </Dialog>
  )
}

function VoidForm({ onSubmit, onCancel, loading, confirmLabel }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(voidSchema), defaultValues: defaultVoidValues })

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit(values.reason.trim())
    } catch (err) {
      Object.entries(parseValidationErrors(err)).forEach(([field, message]) => setError(field, { message }))
    }
  }

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4" noValidate>
      <FormField label={t('Reason')} id="void-reason" error={errors.reason?.message}>
        <Textarea
          id="void-reason"
          rows={2}
          placeholder={t('e.g. Entered twice by mistake')}
          aria-invalid={errors.reason ? true : undefined}
          {...register('reason')}
        />
      </FormField>
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          {t('Cancel')}
        </Button>
        <Button type="submit" variant="destructive" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Voiding...')}
            </>
          ) : (
            confirmLabel
          )}
        </Button>
      </DialogFooter>
    </form>
  )
}
