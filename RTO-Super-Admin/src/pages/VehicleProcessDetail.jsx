import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion, useReducedMotion } from 'framer-motion'
import { Car, Trash2, Pencil, Check, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EmptyState } from '@/components/common/EmptyState'
import { TypeConfirmModal } from '@/components/modals/TypeConfirmModal'
import { PersonsPanel } from '@/components/vehicle-process/PersonsPanel'
import { ExpensesPanel } from '@/components/vehicle-process/ExpensesPanel'
import { PaymentsPanel } from '@/components/vehicle-process/PaymentsPanel'
import { TasksPanel } from '@/components/vehicle-process/TasksPanel'
import { AssignAgentPanel } from '@/components/vehicle-process/AssignAgentPanel'
import { CommentsWidget } from '@/components/vehicle-process/CommentsWidget'
import { RtoReceiptPanel } from '@/components/vehicle-process/RtoReceiptPanel'
import { DocumentsPanel } from '@/components/vehicle-process/DocumentsPanel'
import { VehiclePhotosPanel } from '@/components/vehicle-process/VehiclePhotosPanel'
import { PhotoBinPanel } from '@/components/vehicle-process/PhotoBinPanel'
import { VehicleHistoryPanel } from '@/components/vehicle-process/VehicleHistoryPanel'
import { VehicleEditDialog } from '@/components/vehicle-process/VehicleEditDialog'
import { TagPicker } from '@/components/vehicle-process/TagPicker'
import { vehicleProcessService } from '@/services/vehicleProcessService'
import { personService } from '@/services/personService'
import { useAccess } from '@/hooks/useAccess'
import { PROCESS_STATUSES, PROCESS_STATUS_COLOUR, PROCESS_STATUS_LABEL } from '@/lib/processStatus'
import { VehicleAvatar } from '@/components/vehicle-process/VehicleAvatar'
import { PhotoGalleryDialog } from '@/components/vehicle-process/PhotoGalleryDialog'
import { PersonFormDialog } from '@/components/vehicle-process/PersonFormDialog'
import { ProcessReferencesCard } from '@/components/vehicle-process/ProcessReferencesCard'
import { RevokeBuyerDialog } from '@/components/vehicle-process/RevokeBuyerDialog'
import { DealEditorDialog } from '@/components/payments/DealEditorDialog'
import { getErrorMessage, parseValidationErrors } from '@/lib/authErrors'
import { formatDate, formatManufacture } from '@/lib/utils'
import { exportProcessImagesZip } from '@/lib/zip'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

/** Select sentinel for the status-less (OPEN) state — maps to `null` on the wire. */
const STATUS_OPEN = '__open__'

/** Formats a date value to the local `YYYY-MM-DD` an `<input type="date">` expects. */
const toDateInput = (value) => {
  const dt = new Date(value)
  if (Number.isNaN(dt.getTime())) return ''
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// `page` is the permission-catalog page a tab needs (the owner has them all). Overview needs only
// the vehicle itself, which the route guard already checked.
const TABS = [
  { value: 'overview', label: t('Overview') },
  { value: 'persons', label: t('Seller & Buyer'), page: 'vehicle-persons' },
  { value: 'tasks', label: t('Tasks'), page: 'task-board' },
  { value: 'expenses', label: t('Expenses'), page: 'vehicle-expenses' },
  { value: 'payments', label: t('Payments'), page: 'payments' },
  { value: 'documents', label: t('Documents'), page: 'vehicle-documents' },
  { value: 'vehicle-photos', label: t('Vehicle Photos'), page: 'vehicle-photos' },
  { value: 'rto', label: t('RTO & Agent'), page: 'rto-work' },
  { value: 'history', label: t('History'), page: 'vehicle-history' },
  { value: 'bin', label: t('Bin'), page: 'photo-bin' },
]

/**
 * Tab body that fades + slides in on activation. Radix remounts a tab's content each time it
 * becomes active, so this enter animation replays on every tab change.
 */
function TabPanel({ value, className, children }) {
  const reduce = useReducedMotion()
  return (
    <TabsContent value={value}>
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: reduce ? 0 : 0.25, ease: 'easeOut' }}
        className={className}
      >
        {children}
      </motion.div>
    </TabsContent>
  )
}

export default function VehicleProcessDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editVehicle, setEditVehicle] = useState(false)
  const [exporting, setExporting] = useState(false)
  // A link may ask for a tab through navigation state (the agent-work list opens "RTO & Agent").
  const { state: navState } = useLocation()
  const [tab, setTab] = useState(() => (TABS.some((item) => item.value === navState?.tab) ? navState.tab : 'overview'))
  // Gated tabs show once the rights are known (no flash of a tab that then goes).
  const { can, canPage, loaded: rightsLoaded } = useAccess()
  // Step 2 of marking Sold asks for the sale price and how it is paid (saved with the deal).
  const canEditDeal = rightsLoaded && can('payments', 'edit-deal')
  // Header actions follow the vehicle permissions (the server refuses the rest anyway).
  const canChangeStatus = can('vehicles', 'change-status')
  const canUpdate = can('vehicles', 'update')
  const canDelete = can('vehicles', 'delete')
  // Open → Sold without a buyer adds one first; a Sold vehicle with a buyer reopens by revoking it.
  const canAddBuyer = can('vehicle-persons', 'create')
  const canRevokeBuyer = can('vehicle-persons', 'revoke-buyer')
  const [saleStepOpen, setSaleStepOpen] = useState(false) // step 2 of marking Sold (sale details)
  const [revokeOpen, setRevokeOpen] = useState(false) // reopening a vehicle that has a buyer
  const visibleTabs = TABS.filter((item) => !item.page || (rightsLoaded && canPage(item.page)))
  // A tab asked for (router state) that this user may not see falls back to Overview.
  const activeTab = visibleTabs.some((item) => item.value === tab) ? tab : 'overview'
  const tabShown = (value) => visibleTabs.some((item) => item.value === value)
  const [avatarPreviewOpen, setAvatarPreviewOpen] = useState(false)
  const [avatarIndex, setAvatarIndex] = useState(0)
  // OPEN→SOLD flow: when no buyer exists we open a buyer form which, on success, shows the Sold
  // success animation in-place (same dialog) and marks the process Sold.
  const [buyerFormOpen, setBuyerFormOpen] = useState(false)
  const [personNonce, setPersonNonce] = useState(0) // bump → remount the buyer form fresh per open
  const [editingSoldDate, setEditingSoldDate] = useState(false)
  const [soldDateDraft, setSoldDateDraft] = useState('')
  const reduceMotion = useReducedMotion()

  const { data, isLoading, isError } = useQuery({
    queryKey: ['vehicle-process', id, 'details'],
    queryFn: () => vehicleProcessService.getDetails(id),
    enabled: Boolean(id),
  })

  const deleteMutation = useMutation({
    mutationFn: () => vehicleProcessService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      toast({ title: t('Process moved to Bin'), variant: 'success' })
      navigate('/dealer/processes')
    },
    onError: (err) => toast({ title: t('Could not delete'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const statusMutation = useMutation({
    mutationFn: (status) => vehicleProcessService.updateStatus(id, status),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', id] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      toast({ title: t('Status updated'), variant: 'success' })
    },
    onError: (err) => toast({ title: t('Could not update status'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  // OPEN→SOLD with no buyer: add the buyer AND mark Sold as ONE awaited unit, so the in-dialog success
  // animation only appears when BOTH succeed (a failed SOLD never falsely celebrates). The buyer dialog
  // awaits this via onSubmit; it stays open and crossfades to the success phase on resolve.
  const sellMutation = useMutation({
    mutationFn: async (values) => {
      await personService.create({ processId: id, ...values })
      await vehicleProcessService.updateStatus(id, 'SOLD')
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', id] })
      queryClient.invalidateQueries({ queryKey: ['persons', id] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
    },
    onError: (err) => {
      // Refresh persons/detail — the buyer may already have been created before the SOLD PATCH failed.
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', id] })
      queryClient.invalidateQueries({ queryKey: ['persons', id] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      // A field-validation error (422) means the buyer wasn't created — keep the dialog open so its
      // inline field errors show. Any OTHER failure (notably: the buyer WAS created but the SOLD PATCH
      // failed) would trap the user, since resubmitting re-POSTs the buyer → duplicate-buyer 4064. So
      // close the dialog; the invalidate above refreshes data.buyer, and re-picking SOLD then takes
      // the direct (buyer-already-exists) path straight to statusMutation.
      if (Object.keys(parseValidationErrors(err)).length === 0) setBuyerFormOpen(false)
      toast({ title: t('Could not mark as Sold'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  // Edit the recorded sold date of a sold process (inline editor beside the header "Sold" chip).
  const soldDateMutation = useMutation({
    mutationFn: (soldDate) => vehicleProcessService.updateSoldDate(id, soldDate),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', id] })
      queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
      setEditingSoldDate(false)
      toast({ title: t('Sold date updated'), variant: 'success' })
    },
    onError: (err) => toast({ title: t('Could not update sold date'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  // OPEN→SOLD: if the process already has an active buyer, set Sold directly; otherwise prompt to add
  // a buyer first (adding it then auto-marks Sold with a success animation). Other statuses pass through.
  const handleStatusChange = (value) => {
    const next = value === STATUS_OPEN ? null : value
    // A vehicle with a buyer can't go back to Open directly: revoke the buyer (kept in the history),
    // which reopens it.
    if (next === null && data?.status && data?.buyer) {
      setRevokeOpen(true)
      return
    }
    if (next === 'SOLD' && !data?.buyer) {
      setPersonNonce((n) => n + 1)
      setBuyerFormOpen(true)
      return
    }
    statusMutation.mutate(next)
  }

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
  const starredPhoto = (data?.vehiclePhotos ?? []).find((p) => p.isStarred) ?? (data?.vehiclePhotos ?? [])[0]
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
    <div className="space-y-6 xl:flex xl:h-[calc(100vh-72px-4rem)] xl:flex-col xl:space-y-0 xl:gap-6">
      <motion.div className="xl:shrink-0" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        {/* Photo, then the vehicle number with its dates on one line and its tags right under it. */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="flex min-w-0 items-center gap-3">
            <VehicleAvatar
              photoUrl={starredPhoto?.photoUrl}
              className="h-16 w-16 shrink-0"
              onClick={() => {
                const photos = data?.vehiclePhotos ?? []
                const idx = photos.findIndex((p) => p.isStarred)
                setAvatarIndex(idx >= 0 ? idx : 0)
                setAvatarPreviewOpen(true)
              }}
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <h1 className="truncate text-xl font-bold">{vehicle.registrationNumber || t('Vehicle Process')}</h1>
                {data?.processDate && (
                  <span className="whitespace-nowrap text-xs text-muted-foreground">{t('Created {date}', { date: formatDate(data.processDate) })}</span>
                )}
                {data?.dealNumber && (
                  <span className="whitespace-nowrap text-xs text-muted-foreground">{t('Deal No: {number}', { number: data.dealNumber })}</span>
                )}
                {data?.soldDate &&
                  (editingSoldDate && canUpdate ? (
                    <span className="inline-flex items-center gap-1">
                      <input
                        type="date"
                        value={soldDateDraft}
                        onChange={(e) => setSoldDateDraft(e.target.value)}
                        className="h-6 rounded border border-border bg-background px-1.5 text-xs text-foreground"
                        aria-label={t('Sold date')}
                      />
                      <button
                        type="button"
                        aria-label={t('Save sold date')}
                        disabled={!soldDateDraft || soldDateMutation.isPending}
                        onClick={() => soldDateMutation.mutate(new Date(`${soldDateDraft}T12:00:00`).toISOString())}
                        className="text-success disabled:opacity-50"
                      >
                        <Check className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={t('Cancel editing sold date')}
                        onClick={() => setEditingSoldDate(false)}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-success">
                      {t('Sold {date}', { date: formatDate(data.soldDate) })}
                      {canUpdate && (
                        <button
                          type="button"
                          aria-label={t('Edit sold date')}
                          onClick={() => {
                            setSoldDateDraft(toDateInput(data.soldDate))
                            setEditingSoldDate(true)
                          }}
                          className="text-success/80 hover:text-success"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                    </span>
                  ))}
              </div>
              {data && <TagPicker processId={id} value={data.tags ?? []} />}
            </div>
          </div>
          {data && (
            <div className="flex shrink-0 items-center gap-2">
              {canChangeStatus ? (
                <Select
                  value={data.status ?? STATUS_OPEN}
                  onValueChange={handleStatusChange}
                  disabled={statusMutation.isPending}
                >
                  <SelectTrigger className="w-36" aria-label={t('Process status')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Reopening a vehicle that has a buyer revokes the buyer: hidden without that right. */}
                    {(!data.status || !data.buyer || canRevokeBuyer) && (
                      <SelectItem value={STATUS_OPEN}>{t('Open')}</SelectItem>
                    )}
                    {PROCESS_STATUSES.filter(
                      // Selling a vehicle with no buyer adds the buyer first: hidden without that right.
                      (s) => s.value !== 'SOLD' || data.status === 'SOLD' || data.buyer || canAddBuyer
                    ).map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-sm"
                  aria-label={t('Process status')}
                >
                  {data.status && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: PROCESS_STATUS_COLOUR[data.status] }}
                    />
                  )}
                  {data.status ? PROCESS_STATUS_LABEL[data.status] ?? data.status : t('Open')}
                </span>
              )}
              {canDelete && (
                <Button variant="outline" size="icon" onClick={() => setConfirmDelete(true)} aria-label={t('Delete process')}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </div>
          )}
        </div>
      </motion.div>

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : isError || !data ? (
        <EmptyState title={t('Process not found')} description={t("This process may have been removed or you don't have access.")} />
      ) : (
        <div className="min-w-0 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col">
          <Tabs value={activeTab} onValueChange={setTab} className="space-y-4 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:gap-4 xl:space-y-0">
            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 xl:shrink-0">
              {visibleTabs.map((item) => (
                <TabsTrigger
                  key={item.value}
                  value={item.value}
                  className="relative data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:text-foreground data-[state=active]:hover:text-foreground"
                >
                  {/* Sliding blue pill carries its own white label, so the active text is always
                      white-on-blue — no white-on-muted flash while the pill is mid-slide. */}
                  {activeTab === item.value && (
                    <motion.span
                      layoutId="vp-tab-indicator"
                      aria-hidden="true"
                      className="absolute inset-0 z-10 flex items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm"
                      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 500, damping: 40 }}
                    >
                      {item.label}
                    </motion.span>
                  )}
                  {/* Base label stays readable on the muted track (dark, not white). */}
                  <span>{item.label}</span>
                </TabsTrigger>
              ))}
            </TabsList>

            {/* Scrollable content — the tab bar (above) stays fixed; only this region scrolls on
                xl+. Below xl it flows normally (the whole page scrolls). */}
            <div className="xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-1">

            {/* Tab 1 — Vehicle info & Deal */}
            <TabPanel value="overview" className="space-y-6">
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
              <ProcessReferencesCard processId={id} references={data.references} />
            </TabPanel>

            {/* Tab 2 — Seller / Owner & Buyer (references are on the Overview tab) */}
            <TabPanel value="persons" className="space-y-6">
              <PersonsPanel processId={id} stacked processDate={data?.processDate} processCreatedAt={data?.createdAt} />
            </TabPanel>

            {/* Tab 3 — Tasks */}
            <TabPanel value="tasks">
              <TasksPanel processId={id} />
            </TabPanel>

            {/* Tab 4 — Expenses */}
            <TabPanel value="expenses">
              <ExpensesPanel processId={id} />
            </TabPanel>

            {/* Tab 4b — Payments (to the seller, from the buyer / bank) */}
            {tabShown('payments') && (
              <TabPanel value="payments">
                <PaymentsPanel processId={id} />
              </TabPanel>
            )}

            {/* Tab 5 — Documents */}
            <TabPanel value="documents">
              <DocumentsPanel
                photos={data.photos}
                processId={id}
                editable
                onExport={handleExport}
                exporting={exporting}
              />
            </TabPanel>

            {/* Tab 6 — Vehicle photos (free-form, max 5) */}
            <TabPanel value="vehicle-photos">
              <VehiclePhotosPanel vehiclePhotos={data.vehiclePhotos} processId={id} editable />
            </TabPanel>

            {/* Tab 7 — RTO Receipt & RC Book & Assign to Agent */}
            <TabPanel value="rto" className="space-y-6">
              <AssignAgentPanel processId={id} />
              <RtoReceiptPanel
                processId={id}
                receipt={data.receipt}
                trackingNumber={data.trackingNumber}
                canEdit={false}
                invalidateKeys={[['vehicle-process', id, 'details']]}
              />
            </TabPanel>

            {/* Tab 8 — Vehicle history (buy/sell timeline across processes for this registration) */}
            <TabPanel value="history">
              <VehicleHistoryPanel registrationNumber={vehicle.registrationNumber} currentProcessId={id} />
            </TabPanel>

            {/* Tab 9 — Bin: deleted documents / vehicle photos, restorable for 7 days */}
            <TabPanel value="bin">
              <PhotoBinPanel processId={id} documentNames={(data.photos ?? []).map((photo) => photo.category)} />
            </TabPanel>
            </div>
          </Tabs>
        </div>
      )}

      <TypeConfirmModal
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={t('Delete process')}
        description={t('This moves the process to the Bin. Its tasks, persons, and documents are kept and it can be restored for {days} days, after which it is permanently purged.', { days: 7 })}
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

      {/* Marking OPEN→SOLD without a buyer. Step 1: add the buyer (with the ID proof) — that marks it
          Sold. Step 2 (dealer with payments.manage): the sale price and how the buyer pays, then a
          success screen. Without payments.manage, step 1 ends on the success screen itself. */}
      <PersonFormDialog
        key={personNonce}
        open={buyerFormOpen}
        onOpenChange={(next) => !next && setBuyerFormOpen(false)}
        title={canEditDeal ? t('Mark as Sold · Step {step} of {total}: Add buyer', { step: 1, total: 2 }) : t('Add buyer to mark as Sold')}
        defaultValues={{ personType: 'BUYER' }}
        lockType
        submitLabel={canEditDeal ? t('Add buyer & continue') : t('Add buyer & mark Sold')}
        loading={sellMutation.isPending}
        onSubmit={async (values) => {
          await sellMutation.mutateAsync(values)
          if (canEditDeal) {
            setBuyerFormOpen(false)
            setSaleStepOpen(true)
          }
        }}
        successView={!canEditDeal}
        successTitle={t('Marked as Sold')}
        successDescription={t('Buyer added and the vehicle is now Sold.')}
        onDone={() => setBuyerFormOpen(false)}
      />
      <DealEditorDialog
        open={saleStepOpen}
        onOpenChange={setSaleStepOpen}
        processId={id}
        saleOnly
        title={t('Mark as Sold · Step {step} of {total}: Sale details', { step: 2, total: 2 })}
        description={t('The buyer is added and the vehicle is marked Sold. Enter the sale price, sale date and how the buyer pays.')}
        successTitle={t('Marked as Sold')}
        successDescription={t('The buyer is added, the vehicle is Sold and its sale details are saved.')}
      />

      <RevokeBuyerDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        processId={id}
        buyerName={data?.buyer?.personName}
        title={t('Reopen this vehicle?')}
      />

      {/* Floating comments widget — chat popover that pops from a button in the corner. */}
      {data && <CommentsWidget processId={id} />}
    </div>
  )
}
