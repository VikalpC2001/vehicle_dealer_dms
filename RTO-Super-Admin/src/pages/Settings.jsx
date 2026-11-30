import { useState } from 'react'
import { Save } from 'lucide-react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { toast } from '@/hooks/use-toast'
import { APP_NAME } from '@/lib/constants'
import { t } from '@/i18n'

const TABS = [
  { value: 'general', label: t('General') },
  { value: 'email', label: t('Email') },
  { value: 'notifications', label: t('Notifications') },
  { value: 'security', label: t('Security') },
  { value: 'system', label: t('System') },
]

export default function Settings() {
  const [tab, setTab] = useState('general')
  const [brandName, setBrandName] = useState(APP_NAME)
  const [emailNotifications, setEmailNotifications] = useState(true)
  const [pushNotifications, setPushNotifications] = useState(true)
  const [twoFactor, setTwoFactor] = useState(false)
  const [sessionTimeout, setSessionTimeout] = useState('30')

  const handleSave = () => {
    toast({ title: t('Settings Saved'), description: t('Your preferences have been updated.'), variant: 'success' })
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{t('Settings')}</h1>
        <p className="text-muted-foreground mt-1">{t('Manage your platform configuration')}</p>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <AnimatedTabsList tabs={TABS} value={tab} layoutId="admin-settings-tab" />

        <AnimatedTabPanel value="general">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('General Settings')}</CardTitle>
              <CardDescription>{t('Configure basic platform information')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t('Brand Name')}</Label>
                <Input value={brandName} onChange={(e) => setBrandName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>{t('Support Email')}</Label>
                <Input defaultValue="support@rto.gov.in" type="email" />
              </div>
              <div className="space-y-2">
                <Label>{t('Default Timezone')}</Label>
                <Input defaultValue="Asia/Kolkata" />
              </div>
            </CardContent>
          </Card>
        </AnimatedTabPanel>

        <AnimatedTabPanel value="email">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('Email Settings')}</CardTitle>
              <CardDescription>{t('Configure SMTP and email templates')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2"><Label>{t('SMTP Host')}</Label><Input defaultValue="smtp.rto.gov.in" /></div>
                <div className="space-y-2"><Label>{t('SMTP Port')}</Label><Input defaultValue="587" /></div>
                <div className="space-y-2"><Label>{t('From Email')}</Label><Input defaultValue="noreply@rto.gov.in" /></div>
                <div className="space-y-2"><Label>{t('From Name')}</Label><Input defaultValue={APP_NAME} /></div>
              </div>
            </CardContent>
          </Card>
        </AnimatedTabPanel>

        <AnimatedTabPanel value="notifications">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('Notification Settings')}</CardTitle>
              <CardDescription>{t('Control how you receive alerts')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {[
                { label: t('Email Notifications'), desc: t('Receive email alerts for important events'), value: emailNotifications, onChange: setEmailNotifications },
                { label: t('Push Notifications'), desc: t('Browser push notifications for real-time updates'), value: pushNotifications, onChange: setPushNotifications },
                { label: t('New Registration Alerts'), desc: t('Notify when new dealers or agents register'), value: true, onChange: () => {} },
                { label: t('Subscription Expiry Alerts'), desc: t('Alert before subscriptions expire'), value: true, onChange: () => {} },
              ].map((item) => (
                <div key={item.label} className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">{item.label}</p>
                    <p className="text-xs text-muted-foreground">{item.desc}</p>
                  </div>
                  <Switch checked={item.value} onCheckedChange={item.onChange} />
                </div>
              ))}
            </CardContent>
          </Card>
        </AnimatedTabPanel>

        <AnimatedTabPanel value="security">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('Security Settings')}</CardTitle>
              <CardDescription>{t('Protect your admin account')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">{t('Two-Factor Authentication')}</p>
                  <p className="text-xs text-muted-foreground">{t('Add an extra layer of security')}</p>
                </div>
                <Switch checked={twoFactor} onCheckedChange={setTwoFactor} />
              </div>
              <Separator />
              <div className="space-y-2">
                <Label>{t('Session Timeout (minutes)')}</Label>
                <Input value={sessionTimeout} onChange={(e) => setSessionTimeout(e.target.value)} type="number" className="w-32" />
              </div>
              <div className="space-y-2">
                <Label>{t('Change Password')}</Label>
                <Input type="password" placeholder={t('New password')} />
              </div>
            </CardContent>
          </Card>
        </AnimatedTabPanel>

        <AnimatedTabPanel value="system">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('System Preferences')}</CardTitle>
              <CardDescription>{t('Platform-wide configuration')}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2"><Label>{t('API Base URL')}</Label><Input defaultValue={import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api'} /></div>
              <div className="space-y-2"><Label>{t('Max Login Attempts')}</Label><Input defaultValue="5" type="number" className="w-32" /></div>
              <div className="space-y-2"><Label>{t('Data Retention (days)')}</Label><Input defaultValue="365" type="number" className="w-32" /></div>
            </CardContent>
          </Card>
        </AnimatedTabPanel>
      </Tabs>

      <Button onClick={handleSave}>
        <Save className="mr-2 h-4 w-4" /> {t('Save Settings')}
      </Button>
    </div>
  )
}
