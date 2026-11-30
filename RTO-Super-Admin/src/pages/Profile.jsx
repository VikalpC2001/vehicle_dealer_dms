import { useState } from 'react'
import { motion } from 'framer-motion'
import { Mail, Shield, Calendar } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MobileInput } from '@/components/common/MobileInput'
import { useAuth } from '@/context/AuthContext'
import { getInitials } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { MOBILE_MESSAGE, MOBILE_PATTERN } from '@/lib/inputMasks'
import { t } from '@/i18n'

export default function Profile() {
  const { user } = useAuth()
  const [phone, setPhone] = useState('9876543210') // placeholder value — this page is not wired to an API yet
  const phoneInvalid = phone !== '' && !MOBILE_PATTERN.test(phone)

  const handleSave = () => {
    toast({ title: t('Profile Updated'), description: t('Your profile has been saved.'), variant: 'success' })
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-bold">{t('Profile')}</h1>
        <p className="text-muted-foreground mt-1">{t('Manage your admin account')}</p>
      </div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <Card>
          <CardContent className="flex items-center gap-6 p-6">
            <Avatar className="h-20 w-20">
              <AvatarFallback className="gradient-bg text-white text-2xl">{getInitials(user?.name || 'SA')}</AvatarFallback>
            </Avatar>
            <div>
              <h2 className="text-xl font-bold">{user?.name}</h2>
              <div className="flex items-center gap-2 mt-1">
                <Badge className="capitalize">{t(user?.role?.replace('_', ' '))}</Badge>
                <Badge variant="success">{t('Active')}</Badge>
              </div>
              <div className="flex items-center gap-4 mt-3 text-sm text-muted-foreground">
                <span className="flex items-center gap-1"><Mail className="h-4 w-4" />{user?.email}</span>
                <span className="flex items-center gap-1"><Shield className="h-4 w-4" />{t('Super Admin')}</span>
                <span className="flex items-center gap-1"><Calendar className="h-4 w-4" />{t('Since {year}', { year: 2024 })}</span>
              </div>
            </div>
          </CardContent>
        </Card>
      </motion.div>

      <Card>
        <CardHeader><CardTitle className="text-base">{t('Edit Profile')}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2"><Label>{t('Full Name')}</Label><Input defaultValue={user?.name} /></div>
            <div className="space-y-2"><Label>{t('Email')}</Label><Input defaultValue={user?.email} type="email" /></div>
            <div className="space-y-2">
              <Label htmlFor="profile-phone">{t('Phone')}</Label>
              <MobileInput id="profile-phone" value={phone} onChange={(e) => setPhone(e.target.value)} aria-invalid={phoneInvalid || undefined} />
              {phoneInvalid && <p className="text-sm text-destructive">{MOBILE_MESSAGE}.</p>}
            </div>
            <div className="space-y-2"><Label>{t('Department')}</Label><Input defaultValue="Administration" /></div>
          </div>
          <Button onClick={handleSave} disabled={phoneInvalid}>{t('Save Changes')}</Button>
        </CardContent>
      </Card>
    </div>
  )
}
