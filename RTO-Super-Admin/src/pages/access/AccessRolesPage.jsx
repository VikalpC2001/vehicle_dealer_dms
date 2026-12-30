import { useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ShieldCheck } from 'lucide-react'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { RolesPanel } from '@/components/access/RolesPanel'
import { TeamPanel } from '@/components/access/TeamPanel'
import { accessBasePath } from '@/components/access/accessShared'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

const TABS = [
  { value: 'roles', label: t('Roles') },
  { value: 'team', label: t('Team') },
]

/**
 * Roles & Permissions for a dealer or agent firm (`/dealer/roles`, `/agent/roles`): the Roles tab
 * (the firm's roles, each opening its permission matrix) and the Team tab (who has which role, and
 * their one-off permissions). The open tab is the `?tab=` query param.
 */
export default function AccessRolesPage() {
  const { user } = useAuth()
  const { can, loaded } = useAccess()
  const basePath = accessBasePath(user?.role)

  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = TABS.some((item) => item.value === requested) ? requested : 'roles'
  const setTab = (value) => setSearchParams(value === 'roles' ? {} : { tab: value }, { replace: true })

  // Editing waits for the rights, so buttons never show and then vanish.
  const canManage = loaded && can('team', 'manage-roles')

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-6 w-6 shrink-0 text-primary" />
          <h1 className="text-3xl font-bold">{t('Roles & Permissions')}</h1>
        </div>
        <p className="text-muted-foreground">
          {t('Make roles for your team, choose what each role can open and do, and give each member a role.')}
        </p>
      </motion.div>

      {/* Manual activation: the tab follows the URL, so focus alone must not switch it. */}
      <Tabs value={tab} onValueChange={setTab} activationMode="manual">
        <AnimatedTabsList layoutId="access-roles-tabs" value={tab} tabs={TABS} />
        <AnimatedTabPanel value="roles">
          <RolesPanel basePath={basePath} canManage={canManage} />
        </AnimatedTabPanel>
        <AnimatedTabPanel value="team">
          <TeamPanel basePath={basePath} />
        </AnimatedTabPanel>
      </Tabs>
    </div>
  )
}
