import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, Calendar, Loader2, Mail, Pencil, Phone, Shield } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileInput } from '@/components/common/MobileInput'
import { ChangeEmailDialog } from '@/components/account/ChangeEmailDialog'
import { useAuth } from '@/context/AuthContext'
import { authService } from '@/services/authService'
import { mobileField, normalizeMobile } from '@/lib/inputMasks'
import { parseValidationErrors, getErrorMessage } from '@/lib/authErrors'
import { formatDate, getInitials } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const schema = z.object({
  userName: z.string().trim().min(1, t('Name is required')).max(255),
  mobileNo: mobileField,
})

/** React Query key of the signed-in user, read fresh from the server. */
const AUTH_ME_KEY = ['auth', 'me']

/**
 * The signed-in user's own login details: a summary card and a form for their name and mobile number.
 * With `allowEmailChange` the sign-in email can be changed too, through a code sent to the new
 * address ({@link ChangeEmailDialog}); without it the email is shown read-only.
 *
 * Used by the super admin's Settings → Profile and by the dealer / agent Profile page.
 *
 * @param {object} props
 * @param {string} props.roleLabel - Shown next to the shield, e.g. "Super Admin", "Owner" or a role name.
 * @param {string} [props.firmName] - The firm the login belongs to (dealer and agent users).
 * @param {boolean} [props.allowEmailChange]
 */
export function AccountProfilePanel({ roleLabel, firmName, allowEmailChange = false }) {
  const { updateProfile } = useAuth()
  const queryClient = useQueryClient()
  const [emailDialogOpen, setEmailDialogOpen] = useState(false)

  // Fresh from the server: the stored session user may predate `mobileNo` / `createdAt`.
  const { data: me, isLoading } = useQuery({
    queryKey: AUTH_ME_KEY,
    queryFn: () => authService.getMe(),
  })

  const {
    register, handleSubmit, reset, setError,
    formState: { errors, isDirty },
  } = useForm({ resolver: zodResolver(schema), defaultValues: { userName: '', mobileNo: '' } })

  useEffect(() => {
    if (me) reset({ userName: me.name ?? '', mobileNo: normalizeMobile(me.mobileNo) })
  }, [me, reset])

  const mutation = useMutation({
    mutationFn: (values) => updateProfile({ userName: values.userName.trim(), mobileNo: values.mobileNo }),
    onSuccess: (updated) => {
      queryClient.setQueryData(AUTH_ME_KEY, updated)
      reset({ userName: updated?.name ?? '', mobileNo: normalizeMobile(updated?.mobileNo) })
      // Team lists show names and mobile numbers.
      queryClient.invalidateQueries({ queryKey: ['access', 'members'] })
      toast({ title: t('Profile updated'), variant: 'success' })
    },
    onError: (err) => {
      const fieldErrors = parseValidationErrors(err)
      const known = Object.entries(fieldErrors).filter(([field]) => field === 'userName' || field === 'mobileNo')
      known.forEach(([field, message]) => setError(field, { message }))
      if (!known.length) toast({ title: t('Could not save'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:gap-6">
          <Avatar className="h-16 w-16 shrink-0 sm:h-20 sm:w-20">
            <AvatarFallback className="gradient-bg text-xl text-white sm:text-2xl">{getInitials(me?.name || 'SA')}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold">{me?.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="flex min-w-0 items-center gap-1"><Mail className="h-4 w-4 shrink-0" /><span className="truncate">{me?.email}</span></span>
              {allowEmailChange && me?.mobileNo && (
                <span className="flex items-center gap-1"><Phone className="h-4 w-4" />{normalizeMobile(me.mobileNo)}</span>
              )}
              {roleLabel && <span className="flex items-center gap-1"><Shield className="h-4 w-4" />{roleLabel}</span>}
              {firmName && (
                <span className="flex min-w-0 items-center gap-1"><Building2 className="h-4 w-4 shrink-0" /><span className="truncate">{firmName}</span></span>
              )}
              {me?.createdAt && (
                <span className="flex items-center gap-1"><Calendar className="h-4 w-4" />{t('Member since {date}', { date: formatDate(me.createdAt) })}</span>
              )}
            </div>
          </div>
          <Badge className="sm:ml-auto" variant="success">{t('Active')}</Badge>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('Edit Profile')}</CardTitle>
          <CardDescription>
            {allowEmailChange
              ? t('Your name, mobile number and sign-in email. You can sign in with the email or the mobile number.')
              : t('Your name and mobile number. Your email is your sign-in ID and can’t be changed here.')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit((values) => mutation.mutate(values))} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="account-name">{t('Full Name')}</Label>
                <Input id="account-name" autoComplete="name" aria-invalid={errors.userName ? true : undefined} {...register('userName')} />
                {errors.userName && <p className="text-sm text-destructive">{errors.userName.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="account-mobile">{t('Mobile Number')}</Label>
                <MobileInput id="account-mobile" aria-invalid={errors.mobileNo ? true : undefined} {...register('mobileNo')} />
                {errors.mobileNo && <p className="text-sm text-destructive">{errors.mobileNo.message}</p>}
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="account-email">{t('Email')}</Label>
                <div className="flex gap-2">
                  <Input id="account-email" type="email" value={me?.email ?? ''} readOnly disabled className="min-w-0 flex-1" />
                  {allowEmailChange && (
                    <Button type="button" variant="outline" className="shrink-0" onClick={() => setEmailDialogOpen(true)}>
                      <Pencil className="mr-1.5 h-4 w-4" aria-hidden="true" />
                      {t('Change email')}
                    </Button>
                  )}
                </div>
                {allowEmailChange && (
                  <p className="text-xs text-muted-foreground">
                    {t('A new email changes only after you enter the code we send to it.')}
                  </p>
                )}
              </div>
            </div>
            <Button type="submit" disabled={!isDirty || mutation.isPending}>
              {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('Save Changes')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {allowEmailChange && (
        <ChangeEmailDialog
          open={emailDialogOpen}
          onOpenChange={setEmailDialogOpen}
          currentEmail={me?.email ?? ''}
          onChanged={(updated) => {
            queryClient.setQueryData(AUTH_ME_KEY, updated)
            queryClient.invalidateQueries({ queryKey: ['access', 'members'] })
          }}
        />
      )}
    </div>
  )
}
