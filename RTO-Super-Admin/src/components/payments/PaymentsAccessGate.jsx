import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import { useCapabilities } from '@/hooks/useCapabilities'
import { t } from '@/i18n'

/**
 * Renders its children only for users who may see payments (`payments.view`). A dealer employee
 * whose role lacks it gets a plain "no access" message instead of a page of failed requests; the
 * owner always passes. Waits for the capabilities so no payment request is sent before we know.
 *
 * @param {object} props
 * @param {React.ReactNode} props.children
 */
export function PaymentsAccessGate({ children }) {
  const { can, isLoading } = useCapabilities()

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (!can('payments.view')) {
    return (
      <EmptyState
        title={t("You don't have access to payments")}
        description={t('Ask the dealership owner to give your role the “View vehicle payments, pending amounts & banks” permission.')}
      />
    )
  }

  return children
}
