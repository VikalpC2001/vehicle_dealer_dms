import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Mail, Shield, Calendar } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { MobileInput } from '@/components/common/MobileInput'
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

/** Super-admin Settings → Profile: the signed-in user's own name and mobile (email is the sign-in ID). */
export function AdminProfilePanel() {
  const { updateProfile } = useAuth()
  const queryClient = useQueryClient()

  // Fresh from the server: the stored session user may predate `mobileNo` / `createdAt`.
  const { data: me, isLoading } = useQuery({
    queryKey: ['auth', 'me'],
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
      queryClient.setQueryData(['auth', 'me'], updated)
      reset({ userName: updated?.name ?? '', mobileNo: normalizeMobile(updated?.mobileNo) })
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
              <span className="flex items-center gap-1"><Shield className="h-4 w-4" />{t('Super Admin')}</span>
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
          <CardDescription>{t('Your name and mobile number. Your email is your sign-in ID and can’t be changed here.')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit((values) => mutation.mutate(values))} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="admin-name">{t('Full Name')}</Label>
                <Input id="admin-name" autoComplete="name" aria-invalid={errors.userName ? true : undefined} {...register('userName')} />
                {errors.userName && <p className="text-sm text-destructive">{errors.userName.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="admin-mobile">{t('Mobile Number')}</Label>
                <MobileInput id="admin-mobile" aria-invalid={errors.mobileNo ? true : undefined} {...register('mobileNo')} />
                {errors.mobileNo && <p className="text-sm text-destructive">{errors.mobileNo.message}</p>}
              </div>
              <div className="space-y-2 md:col-span-2">
                <Label htmlFor="admin-email">{t('Email')}</Label>
                <Input id="admin-email" type="email" value={me?.email ?? ''} readOnly disabled />
              </div>
            </div>
            <Button type="submit" disabled={!isDirty || mutation.isPending}>
              {mutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t('Save Changes')}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
