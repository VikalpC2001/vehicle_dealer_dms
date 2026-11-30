import { useState } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { motion } from 'framer-motion'
import { Shield, Loader2, Eye, EyeOff, AlertTriangle, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { StateCitySelect } from '@/components/common/StateCitySelect'
import { MobileInput } from '@/components/common/MobileInput'
import { agentInvitationService } from '@/services/agentInvitationService'
import { useAuth } from '@/context/AuthContext'
import { getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { APP_NAME } from '@/lib/constants'
import { mobileField, normalizeMobile, optionalMobileField } from '@/lib/inputMasks'
import { t } from '@/i18n'

const onboardingSchema = z
  .object({
    firmName: z.string().min(2, t('Firm name is required')),
    agentName: z.string().min(2, t('Your name is required')),
    displayName: z.string().min(2, t('Display name is required')),
    mobileNo: mobileField,
    address: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    pincode: z.string().optional(),
    whatsappNo: optionalMobileField,
    password: z.string().min(8, t('Password must be at least {count} characters', { count: 8 })),
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: t('Passwords do not match'),
    path: ['confirmPassword'],
  })

/** Branded auth-style shell (module-level so children don't remount on each keystroke). */
function OnboardingShell({ children }) {
  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="mb-8 text-center">
        <div className="inline-flex items-center gap-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg gradient-bg">
            <Shield className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-bold">{APP_NAME}</span>
        </div>
      </motion.div>
      <div className="w-full max-w-2xl">{children}</div>
    </div>
  )
}

/**
 * Public agent onboarding page (`/agent-onboarding/:token`). Validates the invitation token,
 * prefills the invited details, and on submit creates the agent account + login (auto-granting to
 * the inviting dealer when a slot is free), then logs the new agent straight in.
 */
export default function AgentOnboarding() {
  const { token } = useParams()
  const navigate = useNavigate()
  const { applySession } = useAuth()
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  const { data: prefill, isLoading, isError, error } = useQuery({
    queryKey: ['agent-invite-prefill', token],
    queryFn: () => agentInvitationService.getAcceptPrefill(token),
    enabled: !!token,
    retry: false,
  })

  // RHF `values` re-seeds the form when the async prefill arrives — no reset-in-render side effect.
  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(onboardingSchema),
    values: prefill
      ? {
          firmName: '',
          agentName: prefill.agentName ?? '',
          displayName: prefill.agentName ?? '',
          mobileNo: normalizeMobile(prefill.mobileNo),
          address: '',
          city: '',
          state: '',
          pincode: '',
          whatsappNo: '',
          password: '',
          confirmPassword: '',
        }
      : undefined,
  })

  const onSubmit = async (values) => {
    setSubmitting(true)
    try {
      const { confirmPassword, ...payload } = values
      void confirmPassword
      const result = await agentInvitationService.accept(token, payload)
      applySession(result)
      toast({
        title: t('Welcome aboard!'),
        description: result?.granted
          ? t('Your agent account is ready and linked to your dealer.')
          : t('Your agent account is ready. Your dealer will activate you shortly.'),
        variant: 'success',
      })
      navigate('/agent/dashboard', { replace: true })
    } catch (err) {
      toast({ title: t('Could not complete onboarding'), description: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <OnboardingShell>
        <div className="flex items-center justify-center gap-2 py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" /> {t('Validating your invitation…')}
        </div>
      </OnboardingShell>
    )
  }

  if (isError) {
    return (
      <OnboardingShell>
        <Card className="border-0 shadow-xl">
          <CardContent className="py-12 text-center">
            <AlertTriangle className="mx-auto h-14 w-14 text-warning" />
            <h2 className="mt-4 text-2xl font-bold">{t('Invitation unavailable')}</h2>
            <p className="mt-2 text-muted-foreground">{getErrorMessage(error)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {t('Ask your dealer to send you a fresh invitation link.')}
            </p>
            <Button asChild variant="outline" className="mt-6">
              <Link to="/login">{t('Go to sign in')}</Link>
            </Button>
          </CardContent>
        </Card>
      </OnboardingShell>
    )
  }

  return (
    <OnboardingShell>
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
        <Card className="border-0 shadow-xl">
          <CardHeader className="text-center">
            <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
              <CheckCircle2 className="h-6 w-6 text-success" />
            </div>
            <CardTitle className="text-2xl">{t('Join {name}', { name: prefill?.dealerName })}</CardTitle>
            <CardDescription>
              {t("You've been invited to onboard as an RTO agent. Complete your profile to get started.")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-2">
                <Label>{t('Invited email')}</Label>
                <Input value={prefill?.emailId ?? ''} disabled readOnly />
                <p className="text-xs text-muted-foreground">{t('Your login email — set from your invitation.')}</p>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t('Firm / Agency Name')}</Label>
                  <Input placeholder={t('Your agency')} {...register('firmName')} />
                  {errors.firmName && <p className="text-sm text-destructive">{errors.firmName.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t('Your Name')}</Label>
                  <Input {...register('agentName')} />
                  {errors.agentName && <p className="text-sm text-destructive">{errors.agentName.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t('Display Name')}</Label>
                  <Input {...register('displayName')} />
                  {errors.displayName && <p className="text-sm text-destructive">{errors.displayName.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t('Mobile Number')}</Label>
                  <MobileInput {...register('mobileNo')} />
                  {errors.mobileNo && <p className="text-sm text-destructive">{errors.mobileNo.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t('WhatsApp Number (optional)')}</Label>
                  <MobileInput {...register('whatsappNo')} />
                  {errors.whatsappNo && <p className="text-sm text-destructive">{errors.whatsappNo.message}</p>}
                </div>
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

                <div className="space-y-2">
                  <Label>{t('Pincode (optional)')}</Label>
                  <Input {...register('pincode')} />
                </div>
              </div>

              <div className="space-y-2">
                <Label>{t('Address (optional)')}</Label>
                <Input {...register('address')} />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>{t('Password')}</Label>
                  <div className="relative">
                    <Input type={showPassword ? 'text' : 'password'} placeholder={t('Create password')} {...register('password')} />
                    <button
                      type="button"
                      className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer"
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4 text-muted-foreground" />
                      ) : (
                        <Eye className="h-4 w-4 text-muted-foreground" />
                      )}
                    </button>
                  </div>
                  {errors.password && <p className="text-sm text-destructive">{errors.password.message}</p>}
                </div>
                <div className="space-y-2">
                  <Label>{t('Confirm Password')}</Label>
                  <Input type="password" placeholder={t('Confirm password')} {...register('confirmPassword')} />
                  {errors.confirmPassword && (
                    <p className="text-sm text-destructive">{errors.confirmPassword.message}</p>
                  )}
                </div>
              </div>

              <Button type="submit" className="w-full" size="lg" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Creating your account…')}
                  </>
                ) : (
                  t('Complete onboarding')
                )}
              </Button>
            </form>
          </CardContent>
        </Card>
      </motion.div>
    </OnboardingShell>
  )
}
