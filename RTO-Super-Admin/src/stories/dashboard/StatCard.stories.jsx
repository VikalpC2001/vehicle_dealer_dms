import { Store, UserCheck, CreditCard, Clock } from 'lucide-react'
import { StatCard } from '@/components/dashboard/StatCard'

const meta = { title: 'Dashboard/StatCard', component: StatCard, tags: ['autodocs'], parameters: { layout: 'padded' } }
export default meta

export const WithChange = {
  args: { title: 'Total Dealers', value: 42, delta: 3, deltaLabel: 'this month', note: '40 active · 2 paused', icon: Store, index: 0 },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
}

export const NoteOnly = {
  args: { title: 'Pending Requests', value: 5, note: '3 dealers · 2 agents', icon: Clock, index: 1 },
  decorators: [(Story) => <div className="w-80"><Story /></div>],
}

export const Grid = {
  render: () => (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-3xl">
      <StatCard title="Total Dealers" value={42} delta={3} deltaLabel="this month" note="40 active · 2 paused" icon={Store} index={0} />
      <StatCard title="Total Agents" value={18} delta={0} deltaLabel="this month" note="18 active · 0 paused" icon={UserCheck} index={1} />
      <StatCard title="Active Subscriptions" value={51} note="38 dealers · 13 agents" icon={CreditCard} index={2} />
      <StatCard title="Pending Requests" value={5} note="3 dealers · 2 agents" icon={Clock} index={3} />
    </div>
  ),
  parameters: { layout: 'padded' },
}
