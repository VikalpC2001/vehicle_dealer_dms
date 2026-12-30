import { User, CheckCircle2 } from 'lucide-react'
import { cn, formatDate } from '@/lib/utils'
import { t } from '@/i18n'
import { TagChip } from './TagChip'

/**
 * Draggable task card for the Task Board. Shows the job, the vehicle, the vehicle's tags, the
 * assignee, and the due date.
 *
 * @param {object} props
 * @param {object} props.card - Board task { processTaskId, taskName, taskDate, assignUserName,
 *   vehicleRegistrationNumber, tags: [{tagId,tagName,colour}], ... }.
 * @param {(e: DragEvent, card: object) => void} props.onDragStart
 * @param {(card: object) => void} [props.onClick]
 * @param {boolean} [props.movable] - False: the card cannot be dragged (no permission to edit tasks).
 */
export function TaskCard({ card, onDragStart, onClick, movable = true }) {
  return (
    <div
      draggable={movable}
      onDragStart={movable ? (e) => onDragStart(e, card) : undefined}
      onClick={() => onClick?.(card)}
      className={cn(
        'rounded-lg border border-border bg-card p-3 shadow-sm transition-shadow hover:shadow-md',
        movable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      )}
    >
      <p className="text-sm font-semibold">{card.taskName}</p>
      {card.vehicleRegistrationNumber && (
        <p className="truncate text-xs text-muted-foreground">{card.vehicleRegistrationNumber}</p>
      )}

      {Array.isArray(card.tags) && card.tags.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <TagChip key={tag.tagId} name={tag.tagName} colour={tag.colour} />
          ))}
        </div>
      )}

      <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 items-center gap-1">
          <User className="h-3 w-3 shrink-0" />
          <span className="truncate">{card.assignUserName || t('Unassigned')}</span>
        </span>
        {card.taskDate && <span className="shrink-0">{formatDate(card.taskDate)}</span>}
      </div>

      {/* Completed tasks show their completion date in a distinct (success) colour. */}
      {card.completedAt && (
        <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-success">
          <CheckCircle2 className="h-3 w-3 shrink-0" /> {t('Completed {date}', { date: formatDate(card.completedAt) })}
        </p>
      )}
    </div>
  )
}
