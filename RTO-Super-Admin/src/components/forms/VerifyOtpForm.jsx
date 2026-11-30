import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Loader2, ArrowLeft, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OtpInput } from '@/components/ui/otp-input'
import { Label } from '@/components/ui/label'
import { authService } from '@/services/authService'
import { usePasswordReset } from '@/context/PasswordResetContext'
import { getErrorCode } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { useResendCooldown } from '@/hooks/useResendCooldown'
import { t, tn } from '@/i18n'

const schema = z.object({
  otp: z
    .string()
    .length(6, t('Code must be exactly {count} digits', { count: 6 }))
    .regex(/^\d{6}$/, t('Code must contain only digits')),
})

export function VerifyOtpForm() {
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  const cooldown = useResendCooldown() // the forgot-password screen just sent a code
  const [wrongCode, setWrongCode] = useState(false) // red boxes after a failed verification, until edited
  const navigate = useNavigate()
  const { email, setResetToken } = usePasswordReset()

  const inputRef = useRef(null)

  const { handleSubmit, setValue, getValues, watch, formState: { errors } } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { otp: '' },
  })

  const otp = watch('otp')

  const handleOtpChange = (value) => {
    setWrongCode(false)
    setValue('otp', value, { shouldValidate: value.length === 6, shouldDirty: true })
  }

  const onSubmit = async ({ otp: code }) => {
    setLoading(true)
    try {
      const result = await authService.verifyOtp({ email, otp: code })
      setResetToken(result.resetToken)
      toast({ title: t('Code verified'), description: t(result.message), variant: 'success' })
      navigate('/forgot-password/reset')
    } catch (err) {
      // 4007 = the server rejected this reset code. Red only for that (not a network or server
      // error), and only if that code is still what the boxes hold.
      if (getErrorCode(err) === 4007 && getValues('otp') === code) setWrongCode(true)
      toast({
        title: t('Verification failed'),
        description: authService.getErrorMessage(err, 'Invalid or expired reset code'),
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    if (!cooldown.canResend || resending) return
    setResending(true)
    try {
      const result = await authService.resendOtp({ email })
      cooldown.restart()
      // The previous code no longer works, so start the boxes afresh for the new one.
      setValue('otp', '')
      setWrongCode(false)
      inputRef.current?.focus()
      toast({ title: t('Code sent'), description: t(result.message), variant: 'success' })
    } catch (err) {
      toast({
        title: t('Resend failed'),
        description: authService.getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setResending(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="w-full max-w-md"
    >
      <div className="mb-8">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl gradient-bg">
          <ShieldCheck className="h-6 w-6 text-white" />
        </div>
        <h2 className="text-3xl font-bold">{t('Enter reset code')}</h2>
        <p className="mt-2 text-muted-foreground">
          {tn('We sent a {count}-digit code to {email}', { count: 6, email: <span className="font-medium text-foreground">{email}</span> })}
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="otp">{t('{count}-digit code', { count: 6 })}</Label>
          <OtpInput
            ref={inputRef}
            id="otp"
            value={otp}
            onChange={handleOtpChange}
            invalid={wrongCode || !!errors.otp}
            className="justify-start"
            autoFocus
          />
          {errors.otp && <p className="text-sm text-destructive">{errors.otp.message}</p>}
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={loading || otp.length !== 6}>
          {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Verifying...')}</> : t('Verify Code')}
        </Button>

        <div className="text-center">
          {cooldown.canResend ? (
            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="text-sm text-primary hover:underline cursor-pointer disabled:opacity-50"
            >
              {resending ? t('Sending...') : t("Didn't receive a code? Resend")}
            </button>
          ) : (
            <p className="text-sm text-muted-foreground tabular-nums">
              {t('Resend code in {seconds}s', { seconds: cooldown.secondsLeft })}
            </p>
          )}
        </div>

        <Button variant="ghost" className="w-full" asChild>
          <Link to="/forgot-password"><ArrowLeft className="mr-2 h-4 w-4" /> {t('Change email')}</Link>
        </Button>
      </form>
    </motion.div>
  )
}
