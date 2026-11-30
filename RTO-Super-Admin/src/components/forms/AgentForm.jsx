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
import { optionalMobileField } from '@/lib/inputMasks'
import { parseValidationErrors } from '@/lib/authErrors'
import { t } from '@/i18n'

const optionalPincode = z.string().refine((val) => val === '' || /^\d{6}$/.test(val), {
  message: t('Pincode must be 6 digits'),
})
const optionalEmail = z.string().refine((val) => val === '' || z.string().email().safeParse(val).success, {
  message: t('Please enter a valid email'),
})

export const agentSchema = z.object({
  firmName: z.string().min(2, t('Firm name is required')),
  agentName: z.string().min(2, t('Agent name is required')),
  displayName: z.string().min(2, t('Display name is required')),
  address: z.string().optional().default(''),
  city: z.string().optional().default(''),
  state: z.string().optional().default(''),
  pincode: optionalPincode,
  mobileNo: optionalMobileField,
  emailId: optionalEmail,
  whatsappNo: optionalMobileField,
  isSubscribe: z.boolean(),
})

export const defaultAgentValues = {
  firmName: '',
  agentName: '',
  displayName: '',
  address: '',
  city: '',
  state: '',
  pincode: '',
  mobileNo: '',
  emailId: '',
  whatsappNo: '',
  isSubscribe: false,
}

/**
 * @param {object} props
 * @param {import('react-hook-form').DefaultValues<z.infer<typeof agentSchema>>} [props.defaultValues]
 * @param {(values: z.infer<typeof agentSchema>) => void | Promise<void>} props.onSubmit
 * @param {boolean} [props.loading]
 * @param {string} [props.submitLabel]
 */
export function AgentForm({ defaultValues, onSubmit, loading, submitLabel = t('Save Agent') }) {
  // `values` reactively syncs the form (incl. Controller-bound state/city) to `defaultValues`.
  const formValues = useMemo(() => ({ ...defaultAgentValues, ...defaultValues }), [defaultValues])

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(agentSchema),
    values: formValues,
  })

  const isSubscribe = watch('isSubscribe')

  const handleFormSubmit = async (values) => {
    try {
      await onSubmit(values)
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
          <Input id="firmName" placeholder={t('ABC RTO Services')} {...register('firmName')} />
        </Field>
        <Field label={t('Agent Name')} id="agentName" error={errors.agentName?.message}>
          <Input id="agentName" placeholder={t('John Agent')} {...register('agentName')} />
        </Field>
        <Field label={t('Display Name')} id="displayName" error={errors.displayName?.message}>
          <Input id="displayName" placeholder={t('ABC RTO Services')} {...register('displayName')} />
        </Field>
        <Field label={t('Email')} id="emailId" error={errors.emailId?.message}>
          <Input id="emailId" type="email" placeholder="agent@example.com" {...register('emailId')} />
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
          <p className="text-xs text-muted-foreground">{t('Enable agent subscription status')}</p>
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
