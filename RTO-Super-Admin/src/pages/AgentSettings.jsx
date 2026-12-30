import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { AgentStatusesPanel } from '@/components/agent-settings/AgentStatusesPanel'
import { TeamPanel } from '@/components/access/TeamPanel'
import { AgentUploadConfigPanel } from '@/components/agent-settings/AgentUploadConfigPanel'
import { AgentProfilePanel } from '@/components/agent-settings/AgentProfilePanel'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

// `access` = [page, action] the tab needs. A tab shows only when the user can do its work; the
// profile shows with `view` (its form is read-only without `edit-profile`).
const TABS = [
  { value: 'statuses', label: t('Statuses'), access: ['settings', 'manage-statuses'] },
  { value: 'staff', label: t('Staff'), access: ['team', 'view'] },
  { value: 'documents', label: t('Documents'), access: ['settings', 'manage-documents'] },
  { value: 'profile', label: t('Profile'), access: ['settings', 'view'] },
]

export default function AgentSettings() {
  const { can, loaded } = useAccess()
  const tabs = loaded ? TABS.filter((item) => can(...item.access)) : []
  const firstTab = tabs[0]?.value ?? 'profile'
  // The open tab is the `?tab=` query param (default: the first allowed tab), so a link can open a
  // specific tab.
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = tabs.some((item) => item.value === requested) ? requested : firstTab
  const setTab = (value) => setSearchParams(value === firstTab ? {} : { tab: value }, { replace: true })
  const shown = (value) => tabs.some((item) => item.value === value)

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold">{t('Settings')}</h1>
        <p className="text-muted-foreground mt-1">{t('Configure your RTO statuses, staff, and profile')}</p>
      </motion.div>

      {/* Manual activation: the tab can change from outside (header menu, Back), so focus landing on
          a tab must not switch to it — only click / Enter / Space does. */}
      <Tabs value={tab} onValueChange={setTab} activationMode="manual">
        <AnimatedTabsList tabs={tabs} value={tab} layoutId="agent-settings-tab" />

        {shown('statuses') && (
          <AnimatedTabPanel value="statuses">
            <AgentStatusesPanel />
          </AnimatedTabPanel>
        )}
        {shown('staff') && (
          <AnimatedTabPanel value="staff">
            <TeamPanel basePath="/agent" />
          </AnimatedTabPanel>
        )}
        {shown('documents') && (
          <AnimatedTabPanel value="documents">
            <AgentUploadConfigPanel />
          </AnimatedTabPanel>
        )}
        {shown('profile') && (
          <AnimatedTabPanel value="profile">
            <AgentProfilePanel />
          </AnimatedTabPanel>
        )}
      </Tabs>
    </div>
  )
}
