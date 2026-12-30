import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { TaskStatusesPanel } from '@/components/dealer-settings/TaskStatusesPanel'
import { TaskTemplatesPanel } from '@/components/dealer-settings/TaskTemplatesPanel'
import { TagsPanel } from '@/components/vehicle-process/TagsPanel'
import { ReferencesPanel } from '@/components/dealer-settings/ReferencesPanel'
import { TeamPanel } from '@/components/access/TeamPanel'
import { UploadConfigPanel } from '@/components/dealer-settings/UploadConfigPanel'
import { DealerProfilePanel } from '@/components/dealer-settings/DealerProfilePanel'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

// `access` = [page, action] the tab needs. A tab shows only when the user can do its work; the
// firm profile shows with `view` (its form is read-only without `edit-profile`).
const TABS = [
  { value: 'tags', label: t('Tags'), access: ['settings', 'manage-tags'] },
  { value: 'task-statuses', label: t('Task Statuses'), access: ['settings', 'manage-task-statuses'] },
  { value: 'task-templates', label: t('Job Templates'), access: ['settings', 'manage-job-templates'] },
  { value: 'references', label: t('References'), access: ['settings', 'manage-references'] },
  { value: 'employees', label: t('Employees'), access: ['team', 'view'] },
  { value: 'documents', label: t('Documents'), access: ['settings', 'manage-documents'] },
  { value: 'profile', label: t('Profile'), access: ['settings', 'view'] },
]

export default function DealerSettings() {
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
        <p className="text-muted-foreground mt-1">{t('Configure your tags, task board, job templates, references, employees, documents, and profile')}</p>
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
        {shown('employees') && (
          <AnimatedTabPanel value="employees">
            <TeamPanel basePath="/dealer" />
          </AnimatedTabPanel>
        )}
        {shown('documents') && (
          <AnimatedTabPanel value="documents">
            <UploadConfigPanel />
          </AnimatedTabPanel>
        )}
        {shown('profile') && (
          <AnimatedTabPanel value="profile">
            <DealerProfilePanel />
          </AnimatedTabPanel>
        )}
      </Tabs>
    </div>
  )
}
