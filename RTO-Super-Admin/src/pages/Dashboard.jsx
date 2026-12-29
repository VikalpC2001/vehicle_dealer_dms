import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  Store, UserCheck, CreditCard, Clock, FileText, UserCog, Car, CircleDot, BadgeCheck, CheckCircle2, RefreshCw,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { StatCard } from '@/components/dashboard/StatCard'
import { DealerGrowthChart } from '@/components/charts/DealerGrowthChart'
import { AgentGrowthChart } from '@/components/charts/AgentGrowthChart'
import { ProcessChart } from '@/components/charts/ProcessChart'
import { RegistrationChart } from '@/components/charts/RegistrationChart'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { dashboardService } from '@/services/dashboardService'
import { useAuth } from '@/context/AuthContext'
import { getErrorMessage } from '@/lib/authErrors'
import { formatDate, formatDateTime } from '@/lib/utils'
import { t, getDateLocale } from '@/i18n'

const quickActions = [
  { label: t('View Requests'), icon: FileText, path: '/requests', color: 'gradient-bg' },
  { label: t('Dealers'), icon: Store, path: '/dealers', color: 'bg-success' },
  { label: t('Agents'), icon: UserCog, path: '/agents', color: 'bg-accent' },
  { label: t('Subscriptions'), icon: CreditCard, path: '/subscriptions', color: 'bg-warning' },
]

const STATUS_VARIANT = { PENDING: 'warning', APPROVED: 'success', REJECTED: 'destructive' }

/** `2026-01` → "Jan 26" (Gujarati month names in Gujarati). */
function monthLabel(key) {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString(getDateLocale(), { month: 'short', year: '2-digit' })
}

/** "Dealers: 3 · Agents: 2" — how a total splits between dealers and agents. */
function splitNote(dealers, agents) {
  return t('Dealers: {dealers} · Agents: {agents}', { dealers, agents })
}

export default function Dashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const now = new Date()

  const { data: stats, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['platform-stats'],
    queryFn: () => dashboardService.getPlatformStats(),
  })

  const thisMonth = t('this month')
  const kpiCards = stats ? [
    {
      title: t('Total Dealers'), value: stats.dealers.total, icon: Store,
      delta: stats.dealers.newThisMonth, deltaLabel: thisMonth,
      note: t('{active} active · {paused} paused', { active: stats.dealers.active, paused: stats.dealers.paused }),
    },
    {
      title: t('Total Agents'), value: stats.agents.total, icon: UserCheck,
      delta: stats.agents.newThisMonth, deltaLabel: thisMonth,
      note: t('{active} active · {paused} paused', { active: stats.agents.active, paused: stats.agents.paused }),
    },
    {
      title: t('Active Subscriptions'), value: stats.dealers.subscribed + stats.agents.subscribed, icon: CreditCard,
      note: splitNote(stats.dealers.subscribed, stats.agents.subscribed),
    },
    {
      title: t('Pending Requests'), value: stats.dealers.pending + stats.agents.pending, icon: Clock,
      note: splitNote(stats.dealers.pending, stats.agents.pending),
    },
    {
      title: t('Vehicle Processes'), value: stats.processes.total, icon: Car,
      delta: stats.processes.thisMonth, deltaLabel: thisMonth,
      note: t('{count} last month', { count: stats.processes.lastMonth }),
    },
    { title: t('Open'), value: stats.processes.open, icon: CircleDot, note: t('No status set yet') },
    { title: t('Sold'), value: stats.processes.sold, icon: BadgeCheck },
    {
      title: t('Complete'), value: stats.processes.complete, icon: CheckCircle2,
      note: t('{count} scrap', { count: stats.processes.scrap }),
    },
  ] : []

  const months = (stats?.months ?? []).map((m) => ({ ...m, month: monthLabel(m.month) }))
  const dealerGrowth = months.map((m) => ({ month: m.month, dealers: m.totalDealers }))
  const agentGrowth = months.map((m) => ({ month: m.month, agents: m.totalAgents }))
  const processGrowth = months.map((m) => ({ month: m.month, processes: m.processes }))
  const registrations = months.map((m) => ({ month: m.month, dealers: m.dealers, agents: m.agents }))
  const recent = stats?.recentRegistrations ?? []

  return (
    <div className="space-y-8">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="text-3xl font-bold">{t('Welcome Back, {name}', { name: user?.name })}</h1>
        <p className="mt-1 text-muted-foreground">{formatDateTime(now)}</p>
      </motion.div>

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <p className="font-medium">{t('Could not load the dashboard')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
            <Button variant="outline" onClick={() => refetch()} disabled={isFetching}>
              <RefreshCw className="mr-2 h-4 w-4" /> {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-6 xl:grid-cols-4">
          {isLoading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)
            : kpiCards.map((card, i) => <StatCard key={card.title} {...card} index={i % 4} />)}
        </div>
      )}

      <div>
        <h2 className="mb-4 text-lg font-bold">{t('Quick Actions')}</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {quickActions.map((action, i) => (
            <motion.button
              key={action.path}
              type="button"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: i * 0.05 }}
              whileHover={{ scale: 1.02 }}
              onClick={() => navigate(action.path)}
              className="flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 transition-shadow hover:shadow-md"
            >
              <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${action.color} text-white`}>
                <action.icon className="h-6 w-6" />
              </div>
              <span className="text-sm font-medium">{action.label}</span>
            </motion.button>
          ))}
        </div>
      </div>

      {stats && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <DealerGrowthChart data={dealerGrowth} />
          <AgentGrowthChart data={agentGrowth} />
          <ProcessChart data={processGrowth} />
          <RegistrationChart data={registrations} />
        </div>
      )}

      {stats && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
            <CardTitle className="text-base">{t('Recent Registrations')}</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => navigate('/requests')}>{t('View all')}</Button>
          </CardHeader>
          <CardContent>
            {recent.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t('No dealers or agents yet.')}</p>
            ) : (
              <div className="space-y-1">
                {recent.map((r, i) => (
                  <motion.div
                    key={`${r.kind}-${r.id}`}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.05 }}
                    className="flex items-center justify-between gap-3 border-b border-border py-3 last:border-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{r.firmName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[r.name, r.kind === 'agent' ? t('Agent') : t('Dealer'), r.city].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <Badge variant={STATUS_VARIANT[r.approvalStatus] ?? 'secondary'}>{t(r.approvalStatus)}</Badge>
                      <span className="hidden text-xs text-muted-foreground sm:inline">{formatDate(r.createdAt)}</span>
                    </div>
                  </motion.div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
