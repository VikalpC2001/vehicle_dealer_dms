import { Navigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { AgentStatusesPanel } from '@/components/agent-settings/AgentStatusesPanel'
import { AgentUploadConfigPanel } from '@/components/agent-settings/AgentUploadConfigPanel'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

// `access` = [page, action] the tab needs: each list has its own permission page (View / Edit /
// Remove / Add); a tab shows with View, and its buttons follow the other three. The staff list is in
// Roles & Permissions → Team, and the profile (and, for owners, the firm details) in Profile.
const TABS = [
  { value: 'statuses', label: t('Statuses'), access: ['work-statuses', 'view'] },
  { value: 'documents', label: t('Wizard Documents'), access: ['wizard-documents', 'view'] },
]

/** Old links to tabs that moved: the profile went to Profile, the staff to Roles & Permissions. */
const MOVED_TABS = { profile: '/agent/profile', staff: '/agent/roles?tab=team' }

export default function AgentSettings() {
  const { can, loaded } = useAccess()
  const tabs = loaded ? TABS.filter((item) => can(...item.access)) : []
  const firstTab = tabs[0]?.value ?? 'statuses'
  // The open tab is the `?tab=` query param (default: the first allowed tab), so a link can open a
  // specific tab.
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = tabs.some((item) => item.value === requested) ? requested : firstTab
  const setTab = (value) => setSearchParams(value === firstTab ? {} : { tab: value }, { replace: true })
  const shown = (value) => tabs.some((item) => item.value === value)

  if (MOVED_TABS[requested]) return <Navigate to={MOVED_TABS[requested]} replace />

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold">{t('Settings')}</h1>
        <p className="text-muted-foreground mt-1">{t('Configure your RTO statuses and wizard documents')}</p>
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
        {shown('documents') && (
          <AnimatedTabPanel value="documents">
            <AgentUploadConfigPanel />
          </AnimatedTabPanel>
        )}
      </Tabs>
    </div>
  )
}
