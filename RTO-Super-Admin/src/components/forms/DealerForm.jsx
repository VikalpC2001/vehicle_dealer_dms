import { useMemo } from 'react'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { StateCitySelect } from '@/components/common/StateCitySelect'
import { MobileInput } from '@/components/common/MobileInput'
import { mobileField, optionalMobileField } from '@/lib/inputMasks'
import { parseValidationErrors } from '@/lib/authErrors'
import { t } from '@/i18n'

export const dealerSchema = z.object({
  firmName: z.string().min(2, t('Firm name is required')),
  dealerName: z.string().min(2, t('Dealer name is required')),
  address: z.string().min(5, t('Address is required')),
  city: z.string().min(2, t('City is required')),
  state: z.string().min(2, t('State is required')),
  pincode: z.string().regex(/^\d{6}$/, t('Pincode must be 6 digits')),
  mobileNo: mobileField,
  emailId: z.string().email(t('Please enter a valid email')),
  displayName: z.string().min(2, t('Display name is required')),
  whatsappNo: optionalMobileField,
  isSubscribe: z.boolean(),
})

export const defaultDealerValues = {
  firmName: '',
  dealerName: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  mobileNo: '',
  emailId: '',
  displayName: '',
  whatsappNo: '',
  isSubscribe: false,
}

/**
 * @param {object} props
 * @param {import('react-hook-form').DefaultValues<z.infer<typeof dealerSchema>>} [props.defaultValues]
 * @param {(values: z.infer<typeof dealerSchema>) => void | Promise<void>} props.onSubmit
 * @param {boolean} [props.loading]
 * @param {string} [props.submitLabel]
 */
export function DealerForm({ defaultValues, onSubmit, loading, submitLabel = t('Save Dealer') }) {
  // `values` reactively syncs the form (incl. Controller-bound state/city) to `defaultValues` when a
  // dialog opens or the edited record changes — reset-in-effect didn't re-seed the controlled fields.
  const formValues = useMemo(() => ({ ...defaultDealerValues, ...defaultValues }), [defaultValues])

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(dealerSchema),
    values: formValues,
  })

  const isSubscribe = watch('isSubscribe')

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit({
        ...values,
        whatsappNo: values.whatsappNo || values.mobileNo,
      })
    } catch (err) {
      const fieldErrors = parseValidationErrors(err)
      Object.entries(fieldErrors).forEach(([field, message]) => {
        setError(field, { message })
      })
    }
  }

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label={t('Firm Name')} id="firmName" error={errors.firmName?.message}>
          <Input id="firmName" placeholder={t('ABC Motors')} {...register('firmName')} />
        </Field>
        <Field label={t('Dealer Name')} id="dealerName" error={errors.dealerName?.message}>
          <Input id="dealerName" placeholder={t('John Dealer')} {...register('dealerName')} />
        </Field>
        <Field label={t('Display Name')} id="displayName" error={errors.displayName?.message}>
          <Input id="displayName" placeholder={t('ABC Motors')} {...register('displayName')} />
        </Field>
        <Field label={t('Email')} id="emailId" error={errors.emailId?.message}>
          <Input id="emailId" type="email" placeholder="dealer@example.com" {...register('emailId')} />
        </Field>
        <Field label={t('Mobile Number')} id="mobileNo" error={errors.mobileNo?.message}>
          <MobileInput id="mobileNo" {...register('mobileNo')} />
        </Field>
        <Field label={t('WhatsApp Number')} id="whatsappNo" error={errors.whatsappNo?.message}>
          <MobileInput id="whatsappNo" {...register('whatsappNo')} />
        </Field>
      </div>

      <Field label={t('Address')} id="address" error={errors.address?.message}>
        <Input id="address" placeholder={t('123 Main St')} {...register('address')} />
      </Field>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Controller
          control={control}
          name="state"
          render={({ field: stateField }) => (
            <Controller
              control={control}
              name="city"
              render={({ field: cityField }) => (
                <StateCitySelect
                  stateValue={stateField.value || ''}
                  cityValue={cityField.value || ''}
                  onStateChange={stateField.onChange}
                  onCityChange={cityField.onChange}
                  stateError={errors.state?.message}
                  cityError={errors.city?.message}
                />
              )}
            />
          )}
        />
        <Field label={t('Pincode')} id="pincode" error={errors.pincode?.message}>
          <Input id="pincode" placeholder="400001" maxLength={6} {...register('pincode')} />
        </Field>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-border bg-muted/30 p-4">
        <div>
          <p className="text-sm font-medium">{t('Subscription Active')}</p>
          <p className="text-xs text-muted-foreground">{t('Enable dealer subscription status')}</p>
        </div>
        <Switch checked={isSubscribe} onCheckedChange={(v) => setValue('isSubscribe', v)} />
      </div>

      <Button type="submit" className="w-full" disabled={loading}>
        {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving...')}</> : submitLabel}
      </Button>
    </form>
  )
}

function Field({ label, id, error, children }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
