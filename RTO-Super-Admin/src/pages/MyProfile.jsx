import { Navigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useQuery } from '@tanstack/react-query'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { AccountProfilePanel } from '@/components/account/AccountProfilePanel'
import { AdminSecurityPanel } from '@/components/admin-settings/AdminSecurityPanel'
import { DealerProfilePanel } from '@/components/dealer-settings/DealerProfilePanel'
import { AgentProfilePanel } from '@/components/agent-settings/AgentProfilePanel'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/useAccess'
import { dealerService } from '@/services/dealerService'
import { agentService } from '@/services/agentService'
import { t } from '@/i18n'

/**
 * A dealer or agent user's own Profile (`/dealer/profile`, `/agent/profile`), open to every login of
 * the firm whatever their role: their name, mobile number and sign-in email (a new email needs a
 * code), and their password. Owners also get the firm's details here; other team members never see
 * them. The open tab is the `?tab=` query param.
 */
export default function MyProfile() {
  const { user } = useAuth()
  const { loaded, isOwner, rights } = useAccess()
  const isAgent = user?.role === 'agent'
  const firmId = isAgent ? user?.agentId : user?.dealerId

  // Same query keys as the firm details forms, so the cache is shared.
  const { data: firm } = useQuery({
    queryKey: isAgent ? ['agent', 'me'] : ['dealer', firmId],
    queryFn: () => (isAgent ? agentService.getMe() : dealerService.getById(firmId)),
    enabled: Boolean(firmId),
  })

  const tabs = [
    { value: 'details', label: t('My Details') },
    ...(loaded && isOwner ? [{ value: 'firm', label: t('Firm Details') }] : []),
    { value: 'password', label: t('Password') },
  ]
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  // An unknown tab (or the firm tab for a non-owner) shows the user's own details. A link to the firm
  // tab opens it once the rights have loaded.
  const tab = tabs.some((item) => item.value === requested) ? requested : 'details'
  const setTab = (value) => setSearchParams(value === 'details' ? {} : { tab: value }, { replace: true })

  if (user?.role !== 'dealer' && user?.role !== 'agent') return <Navigate to="/settings?tab=profile" replace />

  const roleLabel = isOwner
    ? t('Owner')
    : (rights?.member?.roleName ?? (isAgent ? t('Staff') : t('Employee')))

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold">{t('Profile')}</h1>
        <p className="mt-1 text-muted-foreground">
          {loaded && isOwner
            ? t('Your login details, your password and your firm’s details')
            : t('Your login details and your password')}
        </p>
      </motion.div>

      {/* Manual activation: the tab can change from outside (header menu), so focus landing on a tab
          must not switch to it — only click / Enter / Space does. */}
      <Tabs value={tab} onValueChange={setTab} activationMode="manual">
        <AnimatedTabsList tabs={tabs} value={tab} layoutId="my-profile-tab" />

        <AnimatedTabPanel value="details">
          <AccountProfilePanel roleLabel={loaded ? roleLabel : ''} firmName={firm?.firmName} allowEmailChange />
        </AnimatedTabPanel>
        {loaded && isOwner && (
          <AnimatedTabPanel value="firm">
            {isAgent ? <AgentProfilePanel /> : <DealerProfilePanel />}
          </AnimatedTabPanel>
        )}
        <AnimatedTabPanel value="password">
          <AdminSecurityPanel />
        </AnimatedTabPanel>
      </Tabs>
    </div>
  )
}
