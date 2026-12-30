import { useState } from 'react'
import { useParams, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowLeft, Plus, Car, Tags } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import { SearchInput } from '@/components/common/SearchInput'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TagChip } from '@/components/vehicle-process/TagChip'
import { TagsPanel } from '@/components/vehicle-process/TagsPanel'
import { vehicleProcessService, getProcessId } from '@/services/vehicleProcessService'
import { dealerTagService } from '@/services/dealerTagService'
import { useDebounce } from '@/hooks/useDebounce'
import { useAccess } from '@/hooks/useAccess'
import { formatDate } from '@/lib/utils'
import { t } from '@/i18n'

const ALL_TAGS = '__all__'

function tagIdOf(tag) {
  return tag?.tagId ?? tag?.id
}

/**
 * Agent workspace: the vehicle processes for one dealer the agent manages (a placeholder they own,
 * or a connected/granted real dealer). Backed by `GET /vehicle-processes?dealerId=` (managed-dealer
 * scope). The agent can add a new process here (scoped to this dealer), filter by tag, and manage the
 * dealer's Finder-style tag master (the per-dealer labels shown on each row) via the "Manage tags"
 * dialog — mirroring how a dealer sees tags in their own vehicle list. "Manage tags" needs the
 * `dealers` `manage-tags` permission, "New vehicle process" `vehicles` `create`, and opening a row
 * `vehicles` `view`.
 */
export default function AgentDealerVehicles() {
  const { dealerId } = useParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const dealerName = state?.dealerName ?? t('Dealer')
  const [tagFilter, setTagFilter] = useState(ALL_TAGS)
  const [manageOpen, setManageOpen] = useState(false)
  const [searchInput, setSearchInput] = useState('')
  const search = useDebounce(searchInput.trim(), 300)
  const { can } = useAccess()
  const canManageTags = can('dealers', 'manage-tags')
  const canCreate = can('vehicles', 'create')
  const canOpen = can('vehicles', 'view')

  const { data, isLoading } = useQuery({
    queryKey: ['vehicle-processes', 'agent', dealerId, tagFilter, search],
    queryFn: () =>
      vehicleProcessService.getAll({
        dealerId,
        page: 1,
        limit: 100,
        search,
        tagId: tagFilter === ALL_TAGS ? undefined : tagFilter,
      }),
    enabled: Boolean(dealerId),
  })
  const processes = data?.processes ?? []

  const { data: tags = [] } = useQuery({
    queryKey: ['dealer-tags', dealerId ?? null],
    queryFn: () => dealerTagService.getAll(dealerId),
    enabled: Boolean(dealerId),
  })

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <Button variant="ghost" size="sm" className="mb-2 -ml-2" onClick={() => navigate('/agent/dealers')}>
          <ArrowLeft className="mr-2 h-4 w-4" /> {t('Back to dealers')}
        </Button>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">{t('{name} — Vehicles', { name: dealerName })}</h1>
            <p className="text-muted-foreground mt-1">{t('Vehicle/RTO processes you manage for this dealer.')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canManageTags && (
              <Button variant="outline" onClick={() => setManageOpen(true)}>
                <Tags className="mr-2 h-4 w-4" /> {t('Manage tags')}
              </Button>
            )}
            {canCreate && (
              <Button
                onClick={() =>
                  navigate(`/agent/dealers/${dealerId}/vehicles/new`, { state: { dealerName } })
                }
              >
                <Plus className="mr-2 h-4 w-4" /> {t('New vehicle process')}
              </Button>
            )}
          </div>
        </div>
      </motion.div>

      {/* Search + filter toolbar, sitting directly above the list. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder={t('Search by vehicle number or seller name')}
          className="w-full sm:flex-1"
        />
        <Select value={tagFilter} onValueChange={setTagFilter}>
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder={t('All tags')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TAGS}>{t('All tags')}</SelectItem>
            {tags.map((tag) => (
              <SelectItem key={tagIdOf(tag)} value={tagIdOf(tag)}>{tag.tagName}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardHeader className="flex-row items-center gap-2 space-y-0">
          <Car className="h-4 w-4 text-muted-foreground" />
          <CardTitle className="text-base">{t('Processes')}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : processes.length === 0 ? (
            <EmptyState
              title={
                search
                  ? t('No matching processes')
                  : tagFilter !== ALL_TAGS
                    ? t('No processes with this tag')
                    : t('No vehicle processes yet')
              }
              description={
                search
                  ? t('No processes match your search. Try a different vehicle number or seller name.')
                  : tagFilter !== ALL_TAGS
                    ? t('No processes carry this tag yet. Try another tag or clear the filter.')
                    : t('Add the first vehicle process for this dealer to start tracking RTO work.')
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {processes.map((p) => {
                const reg = p.vehicle?.registrationNumber || p.registrationNumber || t('Vehicle')
                const persons = p.persons?.length ?? 0
                const pid = getProcessId(p)
                const rowTags = p.tags ?? []
                return (
                  <button
                    key={pid}
                    type="button"
                    disabled={!canOpen}
                    onClick={() =>
                      navigate(`/agent/dealers/${dealerId}/vehicles/${pid}`, { state: { dealerName } })
                    }
                    className="flex w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-muted/50 disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{reg}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {persons === 1 ? t('{count} party', { count: persons }) : t('{count} parties', { count: persons })}
                        {p.processDate ? ` · ${formatDate(p.processDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      {rowTags.length > 0 ? (
                        rowTags.map((tag) => <TagChip key={tagIdOf(tag)} name={tag.tagName} colour={tag.colour} />)
                      ) : (
                        <span className="text-sm text-muted-foreground">—</span>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Manage the dealer's per-dealer tag master (the labels shown on each row / used to filter). */}
      <Dialog open={manageOpen && canManageTags} onOpenChange={setManageOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t('Manage tags — {name}', { name: dealerName })}</DialogTitle>
            <DialogDescription>
              {t('Colored labels you can apply to this dealer\'s vehicle processes and filter the list by.')}
            </DialogDescription>
          </DialogHeader>
          <TagsPanel dealerId={dealerId} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
