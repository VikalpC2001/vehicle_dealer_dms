import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { EmailOtpStep } from '@/components/forms/EmailOtpStep'
import { useAuth } from '@/context/AuthContext'
import { authService } from '@/services/authService'
import { getErrorCode } from '@/lib/authErrors'
import { isAccessPausedError } from '@/lib/accessPaused'
import { loginNameField } from '@/lib/inputMasks'
import { APP_NAME, homeForRole } from '@/lib/constants'
import { toast } from '@/hooks/use-toast'
import { t, tn } from '@/i18n'

const loginSchema = z.object({
  // Email or 10-digit mobile number.
  identifier: loginNameField,
  password: z.string().min(6, t('Password must be at least {count} characters', { count: 6 })),
  rememberMe: z.boolean().optional(),
})

export function LoginForm() {
  const [showPassword, setShowPassword] = useState(false)
  const [verifyEmail, setVerifyEmail] = useState(null) // set when login hits "email not verified" (4031)
  const { login, applySession, loading } = useAuth()
  const navigate = useNavigate()

  const { register, handleSubmit, setValue, watch, formState: { errors } } = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { identifier: '', password: '', rememberMe: false },
  })

  const rememberMe = watch('rememberMe')

  const onSubmit = async (data) => {
    try {
      const result = await login(data)
      toast({ title: t('Welcome back!'), description: t('You have successfully logged in.'), variant: 'success' })
      navigate(homeForRole(result?.user?.role))
    } catch (err) {
      // Registered but never verified (e.g. closed the browser before the OTP step) → let them finish.
      // The code goes to the email, so a mobile-number login is asked to use the email for this.
      if (getErrorCode(err) === 4031) {
        if (!data.identifier.includes('@')) {
          toast({
            title: t('Verify your email'),
            description: t('Your email is not confirmed yet. Log in with your email to get a code.'),
            variant: 'destructive',
          })
          return
        }
        setVerifyEmail(data.identifier.trim())
        toast({ title: t('Verify your email'), description: t('We sent a fresh code to your email.'), variant: 'success' })
        return
      }
      // Firm paused by the super admin (4022) or this login's access turned off (4023): the app-wide
      // popup is the message.
      if (isAccessPausedError(err)) return
      toast({ title: t('Login failed'), description: authService.getErrorMessage(err), variant: 'destructive' })
    }
  }

  // After the recovered email verification: sign in, then route by approval state.
  const handleVerified = (raw) => {
    const session = applySession(raw)
    const approved = session.user?.approvalStatus === 'APPROVED'
    navigate(approved ? homeForRole(session.user?.role) : '/pending-approval', { replace: true })
  }

  if (verifyEmail) {
    return (
      <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} className="w-full max-w-md">
        <EmailOtpStep
          email={verifyEmail}
          autoResend
          onVerified={handleVerified}
          onBack={() => setVerifyEmail(null)}
        />
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.5, delay: 0.2 }}
      className="w-full max-w-md"
    >
      <div className="mb-8">
        <h2 className="text-3xl font-bold">{t('Welcome back')}</h2>
        <p className="mt-2 text-muted-foreground">{t('Sign in to your {name} account', { name: APP_NAME })}</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="identifier">{t('Email or mobile number')}</Label>
          <Input
            id="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={t('{email} or {mobile}', { email: 'user@example.com', mobile: '9876543210' })}
            {...register('identifier')}
          />
          {errors.identifier && <p className="text-sm text-destructive">{errors.identifier.message}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="password">{t('Password')}</Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder={t('Enter your password')}
              {...register('password')}
            />
            <button
              type="button"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && <p className="text-sm text-destructive">{errors.password.message}</p>}
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Checkbox
              id="remember"
              checked={rememberMe}
              onCheckedChange={(checked) => setValue('rememberMe', checked)}
            />
            <Label htmlFor="remember" className="text-sm font-normal cursor-pointer">{t('Remember me')}</Label>
          </div>
          <Link to="/forgot-password" className="text-sm text-primary hover:underline">{t('Forgot password?')}</Link>
        </div>

        <Button type="submit" className="w-full" size="lg" disabled={loading}>
          {loading ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Signing in...')}</> : t('Sign In')}
        </Button>

        <div className="text-center text-sm text-muted-foreground">
          {tn('Want to join as a dealer or agent? {link}', {
            link: <Link to="/register" className="text-primary font-medium hover:underline">{t('Register here')}</Link>,
          })}
        </div>
      </form>

    </motion.div>
  )
}
