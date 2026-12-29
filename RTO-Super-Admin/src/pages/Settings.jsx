import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { AdminProfilePanel } from '@/components/admin-settings/AdminProfilePanel'
import { AdminSecurityPanel } from '@/components/admin-settings/AdminSecurityPanel'
import { AppearancePanel } from '@/components/admin-settings/AppearancePanel'
import { t } from '@/i18n'

const TABS = [
  { value: 'profile', label: t('Profile') },
  { value: 'security', label: t('Security') },
  { value: 'appearance', label: t('Appearance') },
]

/** Super-admin account settings: own profile, password, and language/theme. */
export default function Settings() {
  // The open tab is the `?tab=` query param (default `profile`), so a link can open a specific tab.
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = TABS.some((item) => item.value === requested) ? requested : 'profile'
  const setTab = (value) => setSearchParams(value === 'profile' ? {} : { tab: value }, { replace: true })

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold">{t('Settings')}</h1>
        <p className="mt-1 text-muted-foreground">{t('Manage your profile, password and how the app looks')}</p>
      </motion.div>

      {/* Manual activation: the tab can change from outside (header menu), so focus landing on a tab
          must not switch to it — only click / Enter / Space does. */}
      <Tabs value={tab} onValueChange={setTab} activationMode="manual">
        <AnimatedTabsList tabs={TABS} value={tab} layoutId="admin-settings-tab" />

        <AnimatedTabPanel value="profile">
          <AdminProfilePanel />
        </AnimatedTabPanel>
        <AnimatedTabPanel value="security">
          <AdminSecurityPanel />
        </AnimatedTabPanel>
        <AnimatedTabPanel value="appearance">
          <AppearancePanel />
        </AnimatedTabPanel>
      </Tabs>
    </div>
  )
}
