import { useRef, useState } from 'react'
import { Loader2, MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { OtpInput } from '@/components/ui/otp-input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ACCESS_ERRORS } from '@/components/access/accessShared'
import { useAuth } from '@/context/AuthContext'
import { authService } from '@/services/authService'
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { useResendCooldown } from '@/hooks/useResendCooldown'
import { t } from '@/i18n'

const CODE_LENGTH = 6
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Changes the signed-in user's sign-in email in two steps: (1) type the new email and get a code
 * there, (2) enter the code. The email changes only on a right code; closing the dialog before that
 * changes nothing. The form starts fresh each time the dialog opens.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {string} props.currentEmail
 * @param {(user: object) => void} [props.onChanged] - Called with the updated user.
 */
export function ChangeEmailDialog({ open, onOpenChange, currentEmail, onChanged }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('Change email')}</DialogTitle>
          <DialogDescription>
            {t('We send a code to the new email. Your sign-in email changes only after you enter it.')}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <ChangeEmailForm
            currentEmail={currentEmail}
            onCancel={() => onOpenChange(false)}
            onChanged={(user) => {
              onChanged?.(user)
              onOpenChange(false)
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ChangeEmailForm({ currentEmail, onCancel, onChanged }) {
  const { confirmEmailChange } = useAuth()
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [sentTo, setSentTo] = useState(null)
  const [code, setCode] = useState('')
  const [wrongCode, setWrongCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const cooldown = useResendCooldown()
  const codeRef = useRef(null)

  const send = async (target) => {
    const emailId = target.trim().toLowerCase()
    if (!EMAIL_PATTERN.test(emailId)) {
      setEmailError(t('Enter a valid email'))
      return
    }
    if (emailId === (currentEmail ?? '').trim().toLowerCase()) {
      setEmailError(t('This is already your sign-in email'))
      return
    }
    setBusy(true)
    try {
      await authService.sendEmailChangeCode(emailId)
      setSentTo(emailId)
      setCode('')
      setWrongCode(false)
      cooldown.restart()
      setTimeout(() => codeRef.current?.focus(), 0)
      toast({ title: t('Code sent'), description: t('Check the inbox of {email}.', { email: emailId }), variant: 'success' })
    } catch (err) {
      const errorCode = getErrorCode(err)
      if (errorCode === ACCESS_ERRORS.EMAIL_TAKEN || errorCode === ACCESS_ERRORS.SAME_EMAIL) {
        setSentTo(null)
        setEmailError(getErrorMessage(err))
      } else {
        toast({ title: t('Could not send the code'), description: getErrorMessage(err), variant: 'destructive' })
      }
    } finally {
      setBusy(false)
    }
  }

  const check = async (value = code) => {
    if (!sentTo || value.length !== CODE_LENGTH || busy) return
    setBusy(true)
    try {
      const updated = await confirmEmailChange({ emailId: sentTo, code: value })
      toast({
        title: t('Email changed'),
        description: t('Sign in with {email} from now on.', { email: updated?.email ?? sentTo }),
        variant: 'success',
      })
      onChanged(updated)
    } catch (err) {
      const errorCode = getErrorCode(err)
      if (errorCode === ACCESS_ERRORS.EMAIL_TAKEN) {
        // Someone took the email after the code was sent: back to the email box.
        setSentTo(null)
        setEmailError(getErrorMessage(err))
        return
      }
      if (errorCode === ACCESS_ERRORS.WRONG_CODE) setWrongCode(true)
      if (errorCode === ACCESS_ERRORS.TOO_MANY_CODES) setCode('')
      toast({ title: t('Verification failed'), description: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  if (!sentTo) {
    return (
      <form
        className="space-y-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          send(email)
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="current-email">{t('Current email')}</Label>
          <Input id="current-email" type="email" value={currentEmail} readOnly disabled />
        </div>
        <div className="space-y-2">
          <Label htmlFor="new-email">{t('New email')}</Label>
          <Input
            id="new-email"
            type="email"
            autoFocus
            autoComplete="email"
            value={email}
            aria-invalid={Boolean(emailError) || undefined}
            aria-describedby="new-email-hint"
            onChange={(e) => {
              setEmail(e.target.value)
              setEmailError('')
            }}
            placeholder="name@example.com"
          />
          {emailError ? (
            <p id="new-email-hint" className="text-sm text-destructive">{emailError}</p>
          ) : (
            <p id="new-email-hint" className="text-xs text-muted-foreground">
              {t('We email a {count}-digit code to this address.', { count: CODE_LENGTH })}
            </p>
          )}
        </div>
        <div className="flex justify-between gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button type="submit" disabled={busy || email.trim().length === 0}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} {t('Send code')}
          </Button>
        </div>
      </form>
    )
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        check()
      }}
    >
      <div className="flex items-start gap-3 rounded-lg bg-primary/5 p-3">
        <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <p className="min-w-0 break-words text-sm">
          {t('Enter the {count}-digit code sent to {email}.', { count: CODE_LENGTH, email: sentTo })}
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="email-change-code" className="block text-center">
          {t('Verification code')}
        </Label>
        <OtpInput
          ref={codeRef}
          id="email-change-code"
          length={CODE_LENGTH}
          value={code}
          invalid={wrongCode}
          onChange={(value) => {
            setCode(value)
            setWrongCode(false)
          }}
          onComplete={(value) => check(value)}
        />
      </div>
      <Button type="submit" className="w-full" disabled={busy || code.length !== CODE_LENGTH}>
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> {t('Verifying…')}
          </>
        ) : (
          t('Verify and change email')
        )}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSentTo(null)}>
          {t('Use another email')}
        </button>
        {cooldown.canResend ? (
          <button
            type="button"
            className="font-medium text-primary hover:underline disabled:opacity-50"
            disabled={busy}
            onClick={() => send(sentTo)}
          >
            {t('Resend code')}
          </button>
        ) : (
          <span className="tabular-nums text-muted-foreground">
            {t('Resend code in {seconds}s', { seconds: cooldown.secondsLeft })}
          </span>
        )}
      </div>
    </form>
  )
}
