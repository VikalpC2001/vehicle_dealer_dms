import { LoanStateBadge, PaymentStatusBadge } from '@/components/payments/PaymentStatusBadge'
import { componentDocs } from '@/stories/helpers/storyMeta'

const meta = {
  title: 'Payments/PaymentStatusBadge',
  component: PaymentStatusBadge,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    ...componentDocs({
      description:
        "A vehicle's overall payment state: Settled (success), Pending (warning) or Overdue (destructive). Renders nothing for NONE (no prices yet).",
      usage: '<PaymentStatusBadge status={row.paymentStatus} /> — safe to render unconditionally.',
      a11y: 'The state is written as text, never shown by colour alone.',
    }),
  },
  argTypes: {
    status: { control: 'select', options: ['SETTLED', 'PENDING', 'OVERDUE', 'NONE'] },
  },
}
export default meta

export const Settled = { args: { status: 'SETTLED' } }
export const Pending = { args: { status: 'PENDING' } }
export const Overdue = { args: { status: 'OVERDUE' } }
/** NONE renders nothing — the caller shows a dash or leaves the cell empty. */
export const None = { args: { status: 'NONE' } }

export const AllStatuses = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {['SETTLED', 'PENDING', 'OVERDUE'].map((s) => (
        <PaymentStatusBadge key={s} status={s} />
      ))}
    </div>
  ),
}

/** The loan state of a financed vehicle on a bank's page. */
export const LoanStates = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      {['PENDING', 'PART_PAID', 'SETTLED'].map((s) => (
        <LoanStateBadge key={s} state={s} />
      ))}
    </div>
  ),
}
