import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation } from '@tanstack/react-query'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { authService } from '@/services/authService'
import { getErrorMessage } from '@/lib/authErrors'
import { getPasswordStrength } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t, tn } from '@/i18n'

const schema = z
  .object({
    currentPassword: z.string().min(1, t('Enter your current password')),
    newPassword: z.string().min(8, t('Password must be at least {count} characters', { count: 8 })),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: t('Passwords do not match'),
    path: ['confirmPassword'],
  })
  .refine((data) => !data.currentPassword || data.newPassword !== data.currentPassword, {
    message: t('New password must be different from the current password'),
    path: ['newPassword'],
  })

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' }

/** One password box with a show/hide button. */
function PasswordField({ id, label, error, autoComplete, registration, children }) {
  const [show, setShow] = useState(false)
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          className="pr-10"
          aria-invalid={error ? true : undefined}
          {...registration}
        />
        <button
          type="button"
          className="absolute right-3 top-1/2 -translate-y-1/2 cursor-pointer text-muted-foreground hover:text-foreground"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? t('Hide password') : t('Show password')}
        >
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

/** Super-admin Settings → Security: change the signed-in user's password (current password required). */
export function AdminSecurityPanel() {
  const {
    register, control, handleSubmit, reset, setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: EMPTY })
  const newPassword = useWatch({ control, name: 'newPassword' })
  const strength = getPasswordStrength(newPassword || '')

  const mutation = useMutation({
    mutationFn: (values) => authService.changePassword({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
    }),
    onSuccess: () => {
      reset(EMPTY)
      toast({
        title: t('Password changed'),
        description: t('You stay signed in here. Every other device has been signed out.'),
        variant: 'success',
      })
    },
    onError: (err) => {
      const code = err?.response?.data?.code
      if (code === 4018) setError('currentPassword', { message: getErrorMessage(err) })
      else if (code === 4019) setError('newPassword', { message: getErrorMessage(err) })
      else toast({ title: t('Could not change password'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  return (
    <Card className="max-w-xl">
      <CardHeader>
        <CardTitle className="text-base">{t('Change Password')}</CardTitle>
        <CardDescription>
          {t('Enter your current password, then choose a new one (at least 8 characters).')}{' '}
          {t('This signs you out on every other device.')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit((values) => mutation.mutate(values))} className="space-y-4" noValidate>
          <PasswordField
            id="current-password"
            label={t('Current password')}
            autoComplete="current-password"
            error={errors.currentPassword?.message}
            registration={register('currentPassword')}
          />
          <PasswordField
            id="new-password"
            label={t('New password')}
            autoComplete="new-password"
            error={errors.newPassword?.message}
            registration={register('newPassword')}
          >
            {newPassword && (
              <div className="space-y-1">
                <Progress value={strength.percent} className="h-1.5" indicatorClassName={strength.color} />
                <p className="text-xs text-muted-foreground">
                  {tn('Strength: {label}', { label: <span className={`font-medium ${strength.textColor}`}>{strength.label}</span> })}
                </p>
              </div>
            )}
          </PasswordField>
          <PasswordField
            id="confirm-password"
            label={t('Confirm new password')}
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
            registration={register('confirmPassword')}
          />
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t('Change Password')}
          </Button>
          <p className="text-xs text-muted-foreground">
            {t('Forgot your current password? Log out and use “Forgot password” on the sign-in page.')}
          </p>
        </form>
      </CardContent>
    </Card>
  )
}
