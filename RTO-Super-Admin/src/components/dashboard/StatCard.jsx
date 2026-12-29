import { motion } from 'framer-motion'
import { TrendingUp, TrendingDown } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { localDigits } from '@/i18n'

/**
 * Dashboard number tile.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {number|string} props.value
 * @param {import('react').ComponentType} props.icon
 * @param {number} [props.delta] change to show with an up/down arrow (e.g. new this month)
 * @param {string} [props.deltaLabel] text after the change (e.g. "this month")
 * @param {string} [props.note] one muted line (e.g. "3 dealers · 2 agents")
 * @param {number} [props.index] stagger position for the entry animation
 */
export function StatCard({ title, value, icon: Icon, delta, deltaLabel, note, index = 0 }) {
  const hasDelta = typeof delta === 'number'
  const isNegative = hasDelta && delta < 0

  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.1, duration: 0.4 }}
      whileHover={{ scale: 1.02 }}
    >
      <Card className="h-full overflow-hidden transition-shadow hover:shadow-md">
        <CardContent className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium text-muted-foreground">{title}</p>
              <p className="text-3xl font-bold tracking-tight">{localDigits(value)}</p>
              {hasDelta && (
                <div className={cn('flex items-center gap-1 text-sm font-medium', isNegative ? 'text-destructive' : 'text-success')}>
                  {isNegative ? <TrendingDown className="h-4 w-4" /> : <TrendingUp className="h-4 w-4" />}
                  <span>{isNegative ? '' : '+'}{localDigits(delta)}</span>
                  {deltaLabel && <span className="font-normal text-muted-foreground">{deltaLabel}</span>}
                </div>
              )}
              {note && <p className="truncate text-xs text-muted-foreground">{note}</p>}
            </div>
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl gradient-bg">
              <Icon className="h-6 w-6 text-white" />
            </div>
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}
