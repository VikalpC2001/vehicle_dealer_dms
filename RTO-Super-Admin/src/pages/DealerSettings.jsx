import { Navigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { TaskStatusesPanel } from '@/components/dealer-settings/TaskStatusesPanel'
import { TaskTemplatesPanel } from '@/components/dealer-settings/TaskTemplatesPanel'
import { TagsPanel } from '@/components/vehicle-process/TagsPanel'
import { ReferencesPanel } from '@/components/dealer-settings/ReferencesPanel'
import { UploadConfigPanel } from '@/components/dealer-settings/UploadConfigPanel'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

// `access` = [page, action] the tab needs: each list has its own permission page (View / Edit /
// Remove / Add); a tab shows with View, and its buttons follow the other three. The team is in
// Roles & Permissions → Team, and the profile (and, for owners, the firm details) in Profile.
const TABS = [
  { value: 'tags', label: t('Tags'), access: ['tags', 'view'] },
  { value: 'task-statuses', label: t('Task Statuses'), access: ['task-statuses', 'view'] },
  { value: 'task-templates', label: t('Job Templates'), access: ['job-templates', 'view'] },
  { value: 'references', label: t('References'), access: ['references', 'view'] },
  { value: 'documents', label: t('Wizard Documents'), access: ['wizard-documents', 'view'] },
]

/** Old links to tabs that moved: the profile went to Profile, the team to Roles & Permissions. */
const MOVED_TABS = { profile: '/dealer/profile', employees: '/dealer/roles?tab=team' }

export default function DealerSettings() {
  const { can, loaded } = useAccess()
  const tabs = loaded ? TABS.filter((item) => can(...item.access)) : []
  const firstTab = tabs[0]?.value ?? 'tags'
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
        <p className="text-muted-foreground mt-1">{t('Configure your tags, task board, job templates, references and wizard documents')}</p>
      </motion.div>

      {/* Manual activation: the tab can change from outside (header menu, Back), so focus landing on
          a tab must not switch to it — only click / Enter / Space does. */}
      <Tabs value={tab} onValueChange={setTab} activationMode="manual">
        <AnimatedTabsList tabs={tabs} value={tab} layoutId="dealer-settings-tab" />

        {shown('tags') && (
          <AnimatedTabPanel value="tags">
            <TagsPanel />
          </AnimatedTabPanel>
        )}
        {shown('task-statuses') && (
          <AnimatedTabPanel value="task-statuses">
            <TaskStatusesPanel />
          </AnimatedTabPanel>
        )}
        {shown('task-templates') && (
          <AnimatedTabPanel value="task-templates">
            <TaskTemplatesPanel />
          </AnimatedTabPanel>
        )}
        {shown('references') && (
          <AnimatedTabPanel value="references">
            <ReferencesPanel />
          </AnimatedTabPanel>
        )}
        {shown('documents') && (
          <AnimatedTabPanel value="documents">
            <UploadConfigPanel />
          </AnimatedTabPanel>
        )}
      </Tabs>
    </div>
  )
}
