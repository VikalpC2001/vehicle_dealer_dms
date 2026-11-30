import { useEffect, useRef, useState } from 'react'
import { Loader2, MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { OtpInput } from '@/components/ui/otp-input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { registrationService } from '@/services/registrationService'
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { useResendCooldown } from '@/hooks/useResendCooldown'
import { t } from '@/i18n'

const OTP_LENGTH = 6

/**
 * Reusable "verify your email" step: a 6-digit code input + resend. On success it calls
 * `onVerified(rawResponse)` with the raw `/auth/verify-otp` response so the caller can hydrate the
 * session (`applySession`) and route. Shared by registration (step 2) and the login recovery path
 * (a user who registered but never verified).
 *
 * @param {object} props
 * @param {string} props.email - The email to verify (code is sent here).
 * @param {(rawResponse: object) => void} props.onVerified
 * @param {boolean} [props.autoResend] - Send a fresh code on mount (login recovery). Register already sent one.
 * @param {() => void} [props.onBack]
 */
export function EmailOtpStep({ email, onVerified, autoResend = false, onBack }) {
  const [otp, setOtp] = useState('')
  const [wrongCode, setWrongCode] = useState(false) // red boxes after a failed verification, until edited
  const [verifying, setVerifying] = useState(false)
  const [resending, setResending] = useState(false)
  const cooldown = useResendCooldown() // a code was just sent (register, or autoResend below)
  const sentRef = useRef(false)
  const inputRef = useRef(null)
  const otpRef = useRef('') // the code in the boxes right now; `otp` inside verify() is the one that was submitted

  const changeOtp = (value) => {
    otpRef.current = value
    setOtp(value)
    setWrongCode(false)
  }

  useEffect(() => {
    if (autoResend && !sentRef.current) {
      sentRef.current = true
      registrationService.resendOtp(email).catch(() => undefined)
    }
  }, [autoResend, email])

  const verify = async (e) => {
    e.preventDefault()
    if (otp.length !== OTP_LENGTH) return
    setVerifying(true)
    try {
      const raw = await registrationService.verifyOtp(email, otp)
      onVerified(raw)
    } catch (err) {
      // 4006 = the server rejected this code. Red only for that (not a network or server error),
      // and only if that code is still what the boxes hold.
      if (getErrorCode(err) === 4006 && otpRef.current === otp) setWrongCode(true)
      toast({ title: t('Verification failed'), description: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setVerifying(false)
    }
  }

  const resend = async () => {
    if (!cooldown.canResend || resending) return
    setResending(true)
    try {
      await registrationService.resendOtp(email)
      cooldown.restart()
      // The previous code no longer works, so start the boxes afresh for the new one.
      changeOtp('')
      inputRef.current?.focus()
      toast({ title: t('Code re-sent'), description: t('Check your email for a new code.'), variant: 'success' })
    } catch (err) {
      toast({ title: t('Could not resend'), description: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setResending(false)
    }
  }

  return (
    <Card className="border-0 shadow-xl">
      <CardHeader className="text-center">
        <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <MailCheck className="h-6 w-6 text-primary" />
        </div>
        <CardTitle className="text-2xl">{t('Verify your email')}</CardTitle>
        <CardDescription>{t('Enter the {count}-digit code sent to {email}.', { count: OTP_LENGTH, email })}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={verify} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email-otp" className="block text-center">{t('Verification code')}</Label>
            <OtpInput
              ref={inputRef}
              id="email-otp"
              length={OTP_LENGTH}
              value={otp}
              onChange={changeOtp}
              invalid={wrongCode}
              autoFocus
            />
          </div>
          <Button type="submit" className="w-full" size="lg" disabled={verifying || otp.length !== OTP_LENGTH}>
            {verifying ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Verifying…')}</> : t('Verify & continue')}
          </Button>
          <div className="flex items-center justify-between text-sm">
            {onBack ? (
              <button type="button" onClick={onBack} className="text-muted-foreground hover:underline">
                {t('Back')}
              </button>
            ) : (
              <span />
            )}
            {cooldown.canResend ? (
              <button
                type="button"
                onClick={resend}
                disabled={resending}
                className="text-primary font-medium hover:underline disabled:opacity-50"
              >
                {resending ? t('Sending...') : t('Resend code')}
              </button>
            ) : (
              <span className="text-muted-foreground tabular-nums">
                {t('Resend code in {seconds}s', { seconds: cooldown.secondsLeft })}
              </span>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
