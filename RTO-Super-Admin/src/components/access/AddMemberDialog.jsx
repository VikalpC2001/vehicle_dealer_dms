import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Crown, Loader2, MailCheck, ShieldCheck, UserRound } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { OtpInput } from '@/components/ui/otp-input'
import { Stepper } from '@/components/ui/stepper'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { MobileInput } from '@/components/common/MobileInput'
import { ACCESS_ERRORS, ACCESS_KEYS, teamWords } from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import { MOBILE_MESSAGE, MOBILE_PATTERN } from '@/lib/inputMasks'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { useResendCooldown } from '@/hooks/useResendCooldown'
import { t } from '@/i18n'

const CODE_LENGTH = 6
const PASSWORD_MIN = 8
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * Adds a team member in three steps: (1) confirm their email with a 6-digit code sent to it, (2)
 * their name, mobile and password, (3) their access — a role (the firm's built-in role by default)
 * or owner. Used by the firm's Team list and, with `admin`, by the super admin's logins screen.
 *
 * @param {object} props
 * @param {'DEALER' | 'AGENT'} props.app
 * @param {boolean} props.canMakeOwner - The caller is an owner (or the super admin).
 * @param {boolean} [props.canPickRole] - `team.assign-roles`: choose a role other than the built-in one.
 * @param {{ kind: 'dealer' | 'agent', firmId: string }} [props.admin] - Super admin: the firm to add to.
 * @param {boolean} [props.ownerFirst] - Start on "Owner" (the super admin adding a firm's first login).
 * @param {(member: object) => void} props.onAdded
 * @param {() => void} props.onCancel
 */
export function AddMemberForm({ app, canMakeOwner, canPickRole = false, admin, ownerFirst = false, onAdded, onCancel }) {
  const words = teamWords(app)
  const [step, setStep] = useState(0)
  const [verified, setVerified] = useState(null) // { emailId, emailToken } once the code was right
  const [details, setDetails] = useState({ userName: '', mobileNo: '', password: '' })
  const [asOwner, setAsOwner] = useState(Boolean(ownerFirst && canMakeOwner))
  const [roleId, setRoleId] = useState(null) // null = the built-in role
  const [saving, setSaving] = useState(false)
  const [mobileError, setMobileError] = useState(null) // server: another login has this number

  const { data: roles = [] } = useQuery({
    queryKey: ACCESS_KEYS.roles,
    queryFn: () => accessService.listRoles(),
    enabled: canPickRole && !admin,
  })
  const builtIn = roles.find((role) => role.builtIn)
  const chosenRole = roleId ? roles.find((role) => role.roleId === roleId) : builtIn

  const steps = [{ label: t('Verify email') }, { label: t('Details') }, { label: t('Access') }]
  const detailsOk =
    details.userName.trim().length > 0 && MOBILE_PATTERN.test(details.mobileNo) && details.password.length >= PASSWORD_MIN

  const restartEmail = () => {
    setVerified(null)
    setStep(0)
  }

  const submit = async () => {
    if (!verified || !detailsOk || saving) return
    setSaving(true)
    const payload = {
      userName: details.userName.trim(),
      emailId: verified.emailId,
      mobileNo: details.mobileNo,
      password: details.password,
      emailToken: verified.emailToken,
      isOwner: asOwner,
      ...(admin || asOwner ? {} : { roleId: chosenRole && !chosenRole.builtIn ? chosenRole.roleId : null }),
    }
    try {
      const member = admin
        ? await accessService.adminAddFirmMember(admin.kind, admin.firmId, payload)
        : await accessService.addMember(payload)
      toast({
        title: asOwner ? t('Owner added') : t('{name} was added', { name: payload.userName }),
        description: t('They can sign in with {email} or {mobile} and the password you set.', {
          email: payload.emailId,
          mobile: payload.mobileNo,
        }),
        variant: 'success',
      })
      onAdded(member)
    } catch (err) {
      const code = getErrorCode(err)
      toast({ title: t('Could not add'), description: getErrorMessage(err), variant: 'destructive' })
      // The email check expired, or someone took the email meanwhile: start from the email again.
      if (code === ACCESS_ERRORS.EMAIL_NOT_CHECKED || code === ACCESS_ERRORS.EMAIL_TAKEN) restartEmail()
      // The mobile number is also a login name, so another login may not have it: fix it on Details.
      if (code === ACCESS_ERRORS.MOBILE_TAKEN) {
        setMobileError(getErrorMessage(err))
        setStep(1)
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-5">
      <Stepper steps={steps} current={step} onStepClick={(index) => index < step && setStep(index)} />

      {step === 0 && (
        <EmailStep
          verified={verified}
          onVerified={(result) => {
            setVerified(result)
            setStep(1)
          }}
          onChangeEmail={() => setVerified(null)}
          onNext={() => setStep(1)}
          onCancel={onCancel}
        />
      )}

      {step === 1 && verified && (
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (detailsOk) setStep(2)
          }}
        >
          <VerifiedEmail email={verified.emailId} />
          <div className="space-y-2">
            <Label htmlFor="member-name">{t('Name')}</Label>
            <Input
              id="member-name"
              autoFocus
              maxLength={255}
              value={details.userName}
              onChange={(e) => setDetails((d) => ({ ...d, userName: e.target.value }))}
              placeholder={t('Full name')}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="member-mobile">{t('Mobile')}</Label>
            <MobileInput
              id="member-mobile"
              value={details.mobileNo}
              onChange={(e) => {
                setMobileError(null)
                setDetails((d) => ({ ...d, mobileNo: e.target.value }))
              }}
              aria-invalid={mobileError ? true : undefined}
            />
            {details.mobileNo.length > 0 && !MOBILE_PATTERN.test(details.mobileNo) ? (
              <p className="text-sm text-destructive">{MOBILE_MESSAGE}.</p>
            ) : mobileError ? (
              <p className="text-sm text-destructive">{mobileError}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{t('They can also log in with this number.')}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="member-password">{t('Password')}</Label>
            <Input
              id="member-password"
              type="password"
              autoComplete="new-password"
              value={details.password}
              onChange={(e) => setDetails((d) => ({ ...d, password: e.target.value }))}
              placeholder={t('At least {count} characters', { count: PASSWORD_MIN })}
            />
            {details.password.length > 0 && details.password.length < PASSWORD_MIN ? (
              <p className="text-sm text-destructive">{t('Password must be at least {count} characters.', { count: PASSWORD_MIN })}</p>
            ) : (
              <p className="text-xs text-muted-foreground">{t('Share it with them. They can change it after signing in.')}</p>
            )}
          </div>
          <div className="flex justify-between gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setStep(0)}>
              {t('Back')}
            </Button>
            <Button type="submit" disabled={!detailsOk}>
              {t('Next')}
            </Button>
          </div>
        </form>
      )}

      {step === 2 && verified && (
        <div className="space-y-4">
          <div role="radiogroup" aria-label={t('Access')} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <ChoiceCard
              selected={!asOwner}
              onSelect={() => setAsOwner(false)}
              icon={UserRound}
              title={words.member}
              description={t('Can do only what their role allows.')}
            />
            {canMakeOwner && (
              <ChoiceCard
                selected={asOwner}
                onSelect={() => setAsOwner(true)}
                icon={Crown}
                title={t('Owner')}
                description={t('Full access, like you. Can add and remove other owners.')}
              />
            )}
          </div>

          {asOwner ? (
            <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm">
              {t('An owner sees every page and amount, and manages the team, roles and other owners.')}
            </p>
          ) : admin ? (
            <p className="text-sm text-muted-foreground">
              {t('They get the firm’s built-in role. The firm owner can give them another role later.')}
            </p>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="member-role">{t('Role')}</Label>
              {canPickRole && roles.length > 0 ? (
                <Select value={chosenRole?.roleId} onValueChange={(value) => setRoleId(value)}>
                  <SelectTrigger id="member-role">
                    <SelectValue placeholder={t('Choose a role')} />
                  </SelectTrigger>
                  <SelectContent>
                    {roles
                      .filter((role) => role.isActive)
                      .map((role) => (
                        <SelectItem key={role.roleId} value={role.roleId}>
                          {role.builtIn ? t('{name} (default)', { name: role.roleName }) : role.roleName}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              ) : (
                <>
                  <div className="flex h-10 items-center gap-2 rounded-md border border-border bg-muted/40 px-3 text-sm">
                    <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                    {builtIn?.roleName ?? words.builtIn}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('New members get the built-in role. Someone allowed to give roles can change it later.')}
                  </p>
                </>
              )}
              {chosenRole?.description && <p className="text-xs text-muted-foreground">{chosenRole.description}</p>}
            </div>
          )}

          <div className="flex justify-between gap-2 pt-1">
            <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={saving}>
              {t('Back')}
            </Button>
            <Button type="button" onClick={submit} disabled={saving}>
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> {t('Adding…')}
                </>
              ) : asOwner ? (
                t('Add owner')
              ) : (
                words.add
              )}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Step 1: send a code to the email, then check it. */
function EmailStep({ verified, onVerified, onChangeEmail, onNext, onCancel }) {
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [sentTo, setSentTo] = useState(null)
  const [code, setCode] = useState('')
  const [wrongCode, setWrongCode] = useState(false)
  const [busy, setBusy] = useState(false)
  const cooldown = useResendCooldown()
  const codeRef = useRef(null)

  if (verified) {
    return (
      <div className="space-y-4">
        <VerifiedEmail email={verified.emailId} />
        <div className="flex justify-between gap-2">
          <Button type="button" variant="outline" onClick={onChangeEmail}>
            {t('Use another email')}
          </Button>
          <Button type="button" onClick={onNext}>
            {t('Next')}
          </Button>
        </div>
      </div>
    )
  }

  const send = async (target) => {
    const emailId = target.trim().toLowerCase()
    if (!EMAIL_PATTERN.test(emailId)) {
      setEmailError(t('Enter a valid email'))
      return
    }
    setBusy(true)
    try {
      await accessService.sendMemberEmailCode(emailId)
      setSentTo(emailId)
      setCode('')
      setWrongCode(false)
      cooldown.restart()
      setTimeout(() => codeRef.current?.focus(), 0)
      toast({ title: t('Code sent'), description: t('Ask them for the code sent to {email}.', { email: emailId }), variant: 'success' })
    } catch (err) {
      if (getErrorCode(err) === ACCESS_ERRORS.EMAIL_TAKEN) setEmailError(getErrorMessage(err))
      else toast({ title: t('Could not send the code'), description: getErrorMessage(err), variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const check = async (value = code) => {
    if (!sentTo || value.length !== CODE_LENGTH || busy) return
    setBusy(true)
    try {
      const result = await accessService.verifyMemberEmailCode(sentTo, value)
      onVerified({ emailId: result.emailId ?? sentTo, emailToken: result.emailToken })
    } catch (err) {
      const errorCode = getErrorCode(err)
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
          <Label htmlFor="member-email">{t('Email')}</Label>
          <Input
            id="member-email"
            type="email"
            autoFocus
            autoComplete="off"
            value={email}
            aria-invalid={Boolean(emailError) || undefined}
            onChange={(e) => {
              setEmail(e.target.value)
              setEmailError('')
            }}
            placeholder="name@example.com"
          />
          {emailError ? (
            <p className="text-sm text-destructive">{emailError}</p>
          ) : (
            <p className="text-xs text-muted-foreground">
              {t('We email a {count}-digit code to this address. Ask the person for it.', { count: CODE_LENGTH })}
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
        <p className="text-sm">{t('Enter the {count}-digit code sent to {email}.', { count: CODE_LENGTH, email: sentTo })}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="member-code" className="block text-center">
          {t('Verification code')}
        </Label>
        <OtpInput
          ref={codeRef}
          id="member-code"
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
          t('Verify email')
        )}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="text-muted-foreground hover:underline" onClick={() => setSentTo(null)}>
          {t('Change email')}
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

function VerifiedEmail({ email }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2">
      <span className="flex min-w-0 items-center gap-2 text-sm">
        <MailCheck className="h-4 w-4 shrink-0 text-success" />
        <span className="truncate">{email}</span>
      </span>
      <Badge variant="success" className="normal-case">
        <Check className="mr-1 h-3 w-3" /> {t('Verified')}
      </Badge>
    </div>
  )
}

function ChoiceCard({ selected, onSelect, icon: Icon, title, description }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'relative flex items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        selected ? 'border-primary bg-primary/10' : 'border-border bg-card hover:bg-muted/40'
      )}
    >
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')} />
      <span className="pr-5">
        <span className="block font-semibold text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
      </span>
      {selected && <Check className="absolute right-2 top-2 h-4 w-4 text-primary" aria-hidden="true" />}
    </button>
  )
}

/**
 * {@link AddMemberForm} in a dialog (the firm's Team list). The form starts fresh each time the
 * dialog opens.
 */
export function AddMemberDialog({ open, onOpenChange, ...formProps }) {
  const words = teamWords(formProps.app)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{words.add}</DialogTitle>
          <DialogDescription>{t('Confirm their email, fill in their details, then choose their access.')}</DialogDescription>
        </DialogHeader>
        {open && <AddMemberForm {...formProps} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  )
}
