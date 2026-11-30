import { Badge } from '@/components/ui/badge'
import { STATUS_COLORS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'

export function StatusBadge({ status }) {
  return (
    <Badge variant="outline" className={cn('capitalize', STATUS_COLORS[status] || '')}>
      {t(status?.replace('_', ' '))}
    </Badge>
  )
}
