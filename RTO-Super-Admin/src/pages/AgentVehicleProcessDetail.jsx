import { useState } from 'react'
import { useNavigate, useParams, useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowLeft, Car, Trash2, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/common/EmptyState'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { TypeConfirmModal } from '@/components/modals/TypeConfirmModal'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { DealPricePanel } from '@/components/vehicle-process/DealPricePanel'
import { ExpensesPanel } from '@/components/vehicle-process/ExpensesPanel'
import { PersonsPanel } from '@/components/vehicle-process/PersonsPanel'
import { TasksPanel } from '@/components/vehicle-process/TasksPanel'
import { RtoReceiptPanel } from '@/components/vehicle-process/RtoReceiptPanel'
import { DocumentsPanel } from '@/components/vehicle-process/DocumentsPanel'
import { VehiclePhotosPanel } from '@/components/vehicle-process/VehiclePhotosPanel'
import { PhotoBinPanel } from '@/components/vehicle-process/PhotoBinPanel'
import { CommentsWidget } from '@/components/vehicle-process/CommentsWidget'
import { VehicleEditDialog } from '@/components/vehicle-process/VehicleEditDialog'
import { TagPicker } from '@/components/vehicle-process/TagPicker'
import { AgentStatusPill } from '@/components/vehicle-process/AgentStatusPill'
import { vehicleProcessService } from '@/services/vehicleProcessService'
import { agentStatusService } from '@/services/agentStatusService'
import { VehicleAvatar } from '@/components/vehicle-process/VehicleAvatar'
import { PhotoGalleryDialog } from '@/components/vehicle-process/PhotoGalleryDialog'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess } from '@/hooks/useAccess'
import { useManagedDealerMoney } from '@/hooks/useManagedDealerMoney'
import { formatDate, formatManufacture } from '@/lib/utils'
import { exportProcessImagesZip } from '@/lib/zip'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

// `page` is the permission-catalog page a tab needs (the owner has them all). The first tab needs
// only the vehicle itself, which the route guard already checked.
const TABS = [
  { value: 'overview', label: t('Vehicle & Deal') },
  { value: 'persons', label: t('Seller & Buyer'), page: 'vehicle-persons' },
  { value: 'tasks', label: t('Tasks'), page: 'vehicle-tasks' },
  { value: 'expenses', label: t('Expenses'), page: 'vehicle-expenses' },
  { value: 'documents', label: t('Documents'), page: 'vehicle-documents' },
  { value: 'vehicle-photos', label: t('Vehicle Photos'), page: 'vehicle-photos' },
  { value: 'rto', label: t('RTO & RC Book'), page: 'rto-receipt' },
  { value: 'bin', label: t('Bin'), page: 'photo-bin' },
]

/**
 * Agent-side detail for a vehicle process on a dealer the agent manages (a placeholder they own or a
 * granted/connected real dealer). Fully editable — the agent works their own process just like a
 * dealer: edit persons/deal/expenses/tasks (dealer-scoped child calls carry the managed `dealerId`),
 * move it through their own kanban statuses, and delete it. Mirrors the dealer detail UI (animated
 * tabs + gallery + floating comments). The kanban control drives the AGENT status (Task Board column).
 *
 * Tabs and buttons follow the user's roles & permissions; prices follow the agent's money switches on
 * their own placeholder dealer and are hidden on a real dealer (see `useManagedDealerMoney`).
 */
export default function AgentVehicleProcessDetail() {
  const { dealerId, id } = useParams()
  const { state } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const dealerName = state?.dealerName ?? t('Dealer')
  const [tab, setTab] = useState('overview')
  const [exporting, setExporting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editVehicle, setEditVehicle] = useState(false)
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false)
  const [avatarIndex, setAvatarIndex] = useState(0)
  // Gated tabs show once the rights are known (no flash of a tab that then goes).
  const { can, canPage, loaded: rightsLoaded } = useAccess()
  const visibleTabs = TABS.filter((item) => !item.page || (rightsLoaded && canPage(item.page)))
  const activeTab = visibleTabs.some((item) => item.value === tab) ? tab : 'overview'
  // The work status moves with either right (the same check as the server's PATCH /:id/agent-status).
  const canMoveStatus = can('vehicles', 'change-status') || can('agent-board', 'move')
  const canUpdate = can('vehicles', 'update')
  const canDelete = can('vehicles', 'delete')
  const money = useManagedDealerMoney(dealerId)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['vehicle-process', id, 'details'],
    queryFn: () => vehicleProcessService.getDetails(id),
    enabled: Boolean(id),
  })

  const { data: statuses = [] } = useQuery({
    queryKey: ['agent-statuses'],
    queryFn: () => agentStatusService.getAll(),
  })

  const backTo = `/agent/dealers/${dealerId}/vehicles`

  const statusMutation = useMutation({
    mutationFn: (agentStatusId) => vehicleProcessService.updateAgentStatus(id, agentStatusId),
    // The saved status goes straight into the cache, so the dropdown shows it even if the refetch fails.
    onSuccess: (_data, agentStatusId) => {
      queryClient.setQueryData(['vehicle-process', id, 'details'], (old) => old && { ...old, agentStatusId })
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', id, 'details'] })
      queryClient.invalidateQueries({ queryKey: ['agent-board-processes'] })
      toast({ title: t('Status updated'), variant: 'success' })
    },
    onError: (err) =>
      toast({ title: t('Could not change status'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: () => vehicleProcessService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes', 'agent', dealerId] })
      queryClient.invalidateQueries({ queryKey: ['agent-board-processes'] })
      toast({ title: t('Process moved to Bin'), variant: 'success' })
      navigate(backTo, { state: { dealerName } })
    },
    onError: (err) =>
      toast({ title: t('Could not delete'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const handleExport = async () => {
    setExporting(true)
    try {
      await exportProcessImagesZip(data.vehicle, data.photos)
    } catch (err) {
      toast({ title: t('Export failed'), description: getErrorMessage(err) || err.message, variant: 'destructive' })
    } finally {
      setExporting(false)
    }
  }

  const vehicle = data?.vehicle ?? {}
  const photos = data?.photos ?? []
  const starredPhoto = (data?.vehiclePhotos ?? []).find((p) => p.isStarred) ?? (data?.vehiclePhotos ?? [])[0]
  const currentStatusId = data?.agentStatusId ?? ''
  // While a change is saving show the status being saved; otherwise the saved one ('' = none yet).
  const statusValue = statusMutation.isPending ? String(statusMutation.variables) : currentStatusId ? String(currentStatusId) : ''
  const vehicleRows = [
    [t('Registration Number'), vehicle.registrationNumber],
    [t('Registration Date'), vehicle.registrationDate ? formatDate(vehicle.registrationDate) : null],
    [t('Make'), vehicle.make],
    [t('Model'), vehicle.model],
    [t('Chassis Number'), vehicle.chassisNumber],
    [t('Engine Number'), vehicle.engineNumber],
    [t('Vehicle Type'), vehicle.vehicleType],
    [t('Mfg. Month / Year'), formatManufacture(vehicle.manufactureMonth, vehicle.manufactureYear)],
  ].filter(([, value]) => value)

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <Button
          variant="ghost"
          size="sm"
          className="mb-1 -ml-2 h-7 px-2 text-muted-foreground"
          onClick={() => navigate(backTo, { state: { dealerName } })}
        >
          <ArrowLeft className="mr-1.5 h-4 w-4" /> {t('Back')}
        </Button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 items-center gap-3">
            <VehicleAvatar
              photoUrl={starredPhoto?.photoUrl}
              className="h-16 w-16"
              onClick={() => {
                const photos = data?.vehiclePhotos ?? []
                const idx = photos.findIndex((p) => p.isStarred)
                setAvatarIndex(idx >= 0 ? idx : 0)
                setAvatarPreviewOpen(true)
              }}
            />
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold">{vehicle.registrationNumber || t('Vehicle Process')}</h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="truncate">{dealerName}</span>
                {data?.processDate && <span>· {t('Created {date}', { date: formatDate(data.processDate) })}</span>}
                {data?.dealNumber && <span>· {t('Deal No: {number}', { number: data.dealNumber })}</span>}
              </div>
            </div>
          </div>
          {data && (
            <div className="flex shrink-0 items-center gap-2">
              {canMoveStatus ? (
                <Select
                  value={statusValue}
                  onValueChange={(value) => statusMutation.mutate(value)}
                  disabled={statusMutation.isPending || statuses.length === 0}
                >
                  <SelectTrigger className="w-48">
                    <SelectValue placeholder={t('Set status')} />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((s) => (
                      <SelectItem key={s.statusId} value={String(s.statusId)}>
                        <span className="flex items-center gap-2">
                          {s.colour && (
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-border"
                              style={{ backgroundColor: s.colour }}
                            />
                          )}
                          {s.statusName}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <AgentStatusPill status={statuses.find((s) => String(s.statusId) === String(currentStatusId)) ?? null} />
              )}
              {canDelete && (
                <Button variant="outline" size="icon" onClick={() => setConfirmDelete(true)} aria-label={t('Delete process')}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </div>
          )}
        </div>
        {data && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">{t('Tags')}</span>
            <TagPicker processId={id} value={data.tags ?? []} dealerId={dealerId} />
          </div>
        )}
      </motion.div>

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : isError || !data ? (
        <EmptyState title={t('Process not found')} description={t("This process may have been removed or you don't manage this dealer.")} />
      ) : (
        <Tabs value={activeTab} onValueChange={setTab} className="space-y-4">
          <AnimatedTabsList tabs={visibleTabs} value={activeTab} layoutId="agent-process-tab" className="w-full" />

          {/* Tab 1 — Vehicle info & Deal */}
          <AnimatedTabPanel value="overview" className="space-y-6">
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
                <div className="flex items-center gap-2">
                  <Car className="h-4 w-4 text-muted-foreground" />
                  <CardTitle className="text-base">{t('Vehicle')}</CardTitle>
                </div>
                {data?.vehicleId && canUpdate && (
                  <Button variant="outline" size="sm" onClick={() => setEditVehicle(true)}>
                    <Pencil className="mr-2 h-4 w-4" /> {t('Edit details')}
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {vehicleRows.map(([label, value]) => (
                    <div key={label} className="flex flex-col">
                      <dt className="text-xs text-muted-foreground">{label}</dt>
                      <dd className="text-sm font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>

            <DealPricePanel processId={id} dealerId={dealerId} money={money} canEdit={canUpdate} />
          </AnimatedTabPanel>

          {/* Tab 2 — Seller / Owner & Buyer (+ references) */}
          <AnimatedTabPanel value="persons" className="space-y-6">
            <PersonsPanel processId={id} dealerId={dealerId} money={money} stacked processDate={data?.processDate} processCreatedAt={data?.createdAt} />

            {(data.references?.seller || data.references?.buyer) && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">{t('References')}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-wrap items-center gap-2 text-sm">
                  {data.references.seller && (
                    <Badge variant="outline">
                      {t('Seller: {name} ({number})', {
                        name: data.references.seller.referenceName,
                        number: data.references.seller.referenceNumber,
                      })}
                    </Badge>
                  )}
                  {data.references.buyer && (
                    <Badge variant="outline">
                      {t('Buyer: {name} ({number})', {
                        name: data.references.buyer.referenceName,
                        number: data.references.buyer.referenceNumber,
                      })}
                    </Badge>
                  )}
                </CardContent>
              </Card>
            )}
          </AnimatedTabPanel>

          {/* Tab 3 — Tasks */}
          <AnimatedTabPanel value="tasks">
            <TasksPanel processId={id} dealerId={dealerId} />
          </AnimatedTabPanel>

          {/* Tab 4 — Expenses */}
          <AnimatedTabPanel value="expenses">
            <ExpensesPanel processId={id} dealerId={dealerId} />
          </AnimatedTabPanel>

          {/* Tab 5 — Documents (gallery + full-screen viewer) */}
          <AnimatedTabPanel value="documents">
            <DocumentsPanel
              photos={photos}
              processId={id}
              dealerId={dealerId}
              editable
              onExport={handleExport}
              exporting={exporting}
            />
          </AnimatedTabPanel>

          {/* Tab 6 — Vehicle photos (free-form, max 5) */}
          <AnimatedTabPanel value="vehicle-photos">
            <VehiclePhotosPanel vehiclePhotos={data.vehiclePhotos} processId={id} dealerId={dealerId} editable />
          </AnimatedTabPanel>

          {/* Tab 7 — RTO Receipt & RC Book */}
          <AnimatedTabPanel value="rto">
            <RtoReceiptPanel
              processId={id}
              receipt={data.receipt}
              trackingNumber={data.trackingNumber}
              canEdit
              invalidateKeys={[['vehicle-process', id, 'details']]}
            />
          </AnimatedTabPanel>

          {/* Tab 8 — Bin: deleted documents / vehicle photos, restorable for 7 days */}
          <AnimatedTabPanel value="bin">
            <PhotoBinPanel processId={id} dealerId={dealerId} documentNames={photos.map((photo) => photo.category)} />
          </AnimatedTabPanel>
        </Tabs>
      )}

      <TypeConfirmModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('Delete process')}
        description={t('This moves the process to the Bin. Its persons, tasks, expenses, and documents are kept and it can be restored for {days} days, after which it is permanently purged.', { days: 7 })}
        confirmWord="DELETE"
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate()}
        loading={deleteMutation.isPending}
      />

      {data && (
        <VehicleEditDialog
          open={editVehicle}
          onOpenChange={setEditVehicle}
          vehicle={data.vehicle}
          vehicleId={data.vehicleId}
        />
      )}

      {/* Preview of the profile (starred) photo — opened by clicking the header avatar. */}
      <PhotoGalleryDialog
        open={avatarPreviewOpen}
        onOpenChange={setAvatarPreviewOpen}
        photos={data?.vehiclePhotos ?? []}
        index={avatarIndex}
        onIndexChange={setAvatarIndex}
      />

      {/* Floating comments widget — shared thread with the dealer (chat popover). */}
      {data && <CommentsWidget processId={id} />}
    </div>
  )
}
