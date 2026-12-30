import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Plus, Edit, Trash2, Store, UserCog, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { DealerFormDialog } from '@/components/dealers/DealerFormDialog'
import { AgentSlotsDialog } from '@/components/dealers/AgentSlotsDialog'
import { FirmTeamDialog } from '@/components/access/FirmTeamDialog'
import { DataTable } from '@/components/tables/DataTable'
import { dealerService, getDealerId } from '@/services/dealerService'
import { getErrorMessage } from '@/lib/authErrors'
import { PAGE_SIZE } from '@/lib/pagination'
import { toast } from '@/hooks/use-toast'
import { defaultDealerValues } from '@/components/forms/DealerForm'
import { normalizeMobile } from '@/lib/inputMasks'
import { t, localDigits } from '@/i18n'

const DEALER_PAGE_SIZE = PAGE_SIZE.crud

function mapDealerToForm(dealer) {
  if (!dealer) return defaultDealerValues
  return {
    firmName: dealer.firmName ?? '',
    dealerName: dealer.dealerName ?? '',
    address: dealer.address ?? '',
    city: dealer.city ?? '',
    state: dealer.state ?? '',
    pincode: dealer.pincode ?? '',
    mobileNo: normalizeMobile(dealer.mobileNo),
    emailId: dealer.emailId ?? '',
    displayName: dealer.displayName ?? '',
    whatsappNo: normalizeMobile(dealer.whatsappNo),
    isSubscribe: Boolean(dealer.isSubscribe),
  }
}

export default function Dealers() {
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const [editDealer, setEditDealer] = useState(null)
  const [slotsDealer, setSlotsDealer] = useState(null)
  const [teamFirm, setTeamFirm] = useState(null) // the dealer whose logins and owners are open
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [pauseTarget, setPauseTarget] = useState(null) // dealer awaiting the "pause access" confirmation
  const queryClient = useQueryClient()

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['dealers', page, DEALER_PAGE_SIZE],
    queryFn: () => dealerService.getAll({ page, limit: DEALER_PAGE_SIZE }),
  })

  const dealers = data?.dealers ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1

  const createMutation = useMutation({
    mutationFn: dealerService.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dealers'] })
      toast({ title: t('Dealer added'), description: t('New dealer has been created successfully.'), variant: 'success' })
      setFormOpen(false)
    },
    onError: (err) => {
      toast({ title: t('Failed to add dealer'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => dealerService.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dealers'] })
      toast({ title: t('Dealer updated'), description: t('Dealer details saved successfully.'), variant: 'success' })
      setEditDealer(null)
    },
    onError: (err) => {
      toast({ title: t('Failed to update dealer'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => dealerService.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dealers'] })
      toast({ title: t('Dealer deleted'), description: t('The dealer has been removed.'), variant: 'success' })
      setDeleteTarget(null)
      if (dealers.length === 1 && page > 1) setPage((current) => current - 1)
    },
    onError: (err) => {
      toast({ title: t('Failed to delete dealer'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  // Pause / resume the dealer firm's access (PATCH /dealers/:id/access). Pausing signs every user
  // of the firm out, so it goes through a confirmation; resuming applies straight away.
  const { mutate: setAccess, isPending: accessPending } = useMutation({
    mutationFn: ({ id, isActive }) => dealerService.setAccess(id, isActive),
    onSuccess: (_res, vars) => {
      toast({
        title: vars.isActive ? t('Access resumed') : t('Access paused'),
        description: vars.isActive
          ? t('The dealer and its users can sign in again.')
          : t('The dealer and its users are signed out until access is resumed.'),
        variant: 'success',
      })
      setPauseTarget(null)
      // Returned so the mutation stays pending (switches disabled) until the refreshed rows are in.
      return queryClient.invalidateQueries({ queryKey: ['dealers'] })
    },
    onError: (err) => {
      toast({ title: t('Failed to update access'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const handleCreate = async (values) => {
    await createMutation.mutateAsync(values)
  }

  const handleUpdate = async (values) => {
    const id = getDealerId(editDealer)
    await updateMutation.mutateAsync({ id, payload: values })
  }

  const openEdit = async (dealer) => {
    const id = getDealerId(dealer)
    try {
      const fresh = await dealerService.getById(id)
      setEditDealer(fresh)
    } catch {
      setEditDealer(dealer)
    }
  }

  const columns = useMemo(
    () => [
      {
        key: 'firmName',
        label: t('Firm Name'),
        render: (row) => <span className="font-semibold">{row.firmName}</span>,
      },
      { key: 'dealerName', label: t('Dealer Name') },
      { key: 'city', label: t('City') },
      { key: 'mobileNo', label: t('Mobile') },
      { key: 'emailId', label: t('Email') },
      {
        key: 'isSubscribe',
        label: t('Subscribed'),
        render: (row) => (
          <Badge variant={row.isSubscribe ? 'success' : 'secondary'}>
            {row.isSubscribe ? t('Yes') : t('No')}
          </Badge>
        ),
      },
      {
        key: 'isActive',
        label: t('Access'),
        render: (row) => {
          // Placeholder dealers have no login, so there is no access to pause.
          if (row.isPlaceholder) return <span className="text-muted-foreground">—</span>
          const active = row.isActive !== false
          return (
            <div className="flex items-center gap-2">
              <Switch
                checked={active}
                disabled={accessPending}
                onCheckedChange={(checked) =>
                  checked ? setAccess({ id: getDealerId(row), isActive: true }) : setPauseTarget(row)
                }
                aria-label={t('Access for {name}', { name: row.firmName ?? t('dealer') })}
              />
              <Badge variant={active ? 'success' : 'warning'}>{active ? t('Active') : t('Paused')}</Badge>
            </div>
          )
        },
      },
      {
        label: t('Actions'),
        render: (row) => (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => openEdit(row)} aria-label={t('Edit dealer')}>
              <Edit className="h-4 w-4" />
            </Button>
            {/* An agent's own (placeholder) dealer has no logins. */}
            {!row.isPlaceholder && (
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setTeamFirm({ kind: 'dealer', firmId: getDealerId(row), firmName: row.firmName })}
                aria-label={t('Logins and owners')}
                title={t('Logins and owners')}
              >
                <Users className="h-4 w-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSlotsDealer(row)}
              aria-label={t('Set agent slots')}
              title={t('Agent slots')}
            >
              <UserCog className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDeleteTarget(row)}
              aria-label={t('Delete dealer')}
            >
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ),
      },
    ],
    // The Access switch reads the mutation's pending flag, so the columns must follow it.
    [accessPending, setAccess]
  )

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col md:flex-row md:items-center md:justify-between gap-4"
      >
        <div>
          <h1 className="text-3xl font-bold">{t('Dealer Management')}</h1>
          <p className="text-muted-foreground mt-1">{t('Add, view, update, and remove registered dealers')}</p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> {t('Add Dealer')}
        </Button>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="flex items-center gap-4 p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl gradient-bg">
              <Store className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold">{localDigits(total)}</p>
              <p className="text-sm text-muted-foreground">{t('Total Dealers')}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <DataTable
        mode="server"
        columns={columns}
        data={dealers}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={DEALER_PAGE_SIZE}
        onPageChange={setPage}
        isLoading={isLoading}
        isFetching={isFetching}
        itemLabel={t('dealers')}
        emptyTitle={t('No dealers found')}
        emptyDescription={t('Add your first dealer to get started.')}
        showExport={false}
        selectable={false}
        getRowId={getDealerId}
      />

      <DealerFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t('Add New Dealer')}
        description={t('Fill in the dealer details below. All fields marked in validation are required.')}
        onSubmit={handleCreate}
        loading={createMutation.isPending}
        submitLabel={t('Add Dealer')}
      />

      <DealerFormDialog
        open={!!editDealer}
        onOpenChange={(open) => !open && setEditDealer(null)}
        title={t('Edit Dealer')}
        description={t('Update details for {name}.', { name: editDealer?.firmName ?? t('dealer') })}
        defaultValues={mapDealerToForm(editDealer)}
        onSubmit={handleUpdate}
        loading={updateMutation.isPending}
        submitLabel={t('Save Changes')}
      />

      <AgentSlotsDialog
        open={!!slotsDealer}
        onOpenChange={(open) => !open && setSlotsDealer(null)}
        dealer={slotsDealer}
      />

      <FirmTeamDialog firm={teamFirm} onClose={() => setTeamFirm(null)} />

      <ConfirmModal
        open={!!deleteTarget}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete Dealer')}
        description={t('Are you sure you want to delete {name}? This action cannot be undone.', { name: deleteTarget?.firmName ?? t('this dealer') })}
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(getDealerId(deleteTarget))}
        loading={deleteMutation.isPending}
      />

      <ConfirmModal
        open={!!pauseTarget}
        onOpenChange={() => setPauseTarget(null)}
        title={t('Pause Dealer Access')}
        description={t('Pause access for {name}? All users of this firm will be signed out immediately and cannot sign in until access is resumed.', { name: pauseTarget?.firmName ?? t('this dealer') })}
        confirmLabel={t('Pause Access')}
        variant="destructive"
        onConfirm={() => setAccess({ id: getDealerId(pauseTarget), isActive: false })}
        loading={accessPending}
      />
    </div>
  )
}
