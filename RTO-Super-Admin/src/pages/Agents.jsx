import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Plus, Edit, Trash2, UserCog, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { AgentFormDialog } from '@/components/agents/AgentFormDialog'
import { DataTable } from '@/components/tables/DataTable'
import { agentService, getAgentId } from '@/services/agentService'
import { getErrorMessage } from '@/lib/authErrors'
import { PAGE_SIZE } from '@/lib/pagination'
import { toast } from '@/hooks/use-toast'
import { defaultAgentValues } from '@/components/forms/AgentForm'
import { MobileInput } from '@/components/common/MobileInput'
import { MOBILE_MESSAGE, MOBILE_PATTERN, normalizeMobile } from '@/lib/inputMasks'
import { t, localDigits } from '@/i18n'

const AGENT_PAGE_SIZE = PAGE_SIZE.crud
const EMPTY_USER = { userName: '', emailId: '', mobileNo: '', password: '' }

function mapAgentToForm(agent) {
  if (!agent) return defaultAgentValues
  return {
    firmName: agent.firmName ?? '',
    agentName: agent.agentName ?? '',
    displayName: agent.displayName ?? '',
    address: agent.address ?? '',
    city: agent.city ?? '',
    state: agent.state ?? '',
    pincode: agent.pincode ?? '',
    mobileNo: normalizeMobile(agent.mobileNo),
    emailId: agent.emailId ?? '',
    whatsappNo: normalizeMobile(agent.whatsappNo),
    isSubscribe: Boolean(agent.isSubscribe),
  }
}

export default function Agents() {
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const [editAgent, setEditAgent] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [pauseTarget, setPauseTarget] = useState(null) // agent awaiting the "pause access" confirmation
  const [userTarget, setUserTarget] = useState(null)
  const [userForm, setUserForm] = useState(EMPTY_USER)
  const queryClient = useQueryClient()

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['agents', page, AGENT_PAGE_SIZE],
    queryFn: () => agentService.getAll({ page, limit: AGENT_PAGE_SIZE }),
  })

  const agents = data?.agents ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1

  const createMutation = useMutation({
    mutationFn: agentService.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] })
      toast({ title: t('Agent added'), description: t('New agent has been created successfully.'), variant: 'success' })
      setFormOpen(false)
    },
    onError: (err) => {
      toast({ title: t('Failed to add agent'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => agentService.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] })
      toast({ title: t('Agent updated'), description: t('Agent details saved successfully.'), variant: 'success' })
      setEditAgent(null)
    },
    onError: (err) => {
      toast({ title: t('Failed to update agent'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => agentService.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] })
      toast({ title: t('Agent deleted'), description: t('The agent has been removed.'), variant: 'success' })
      setDeleteTarget(null)
      if (agents.length === 1 && page > 1) setPage((current) => current - 1)
    },
    onError: (err) => {
      toast({ title: t('Failed to delete agent'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  // Pause / resume the agent firm's access (PATCH /agents/:id/access). Pausing signs every user
  // of the firm out, so it goes through a confirmation; resuming applies straight away.
  const { mutate: setAccess, isPending: accessPending } = useMutation({
    mutationFn: ({ id, isActive }) => agentService.setAccess(id, isActive),
    onSuccess: (_res, vars) => {
      toast({
        title: vars.isActive ? t('Access resumed') : t('Access paused'),
        description: vars.isActive
          ? t('The agent and its users can sign in again.')
          : t('The agent and its users are signed out until access is resumed.'),
        variant: 'success',
      })
      setPauseTarget(null)
      // Returned so the mutation stays pending (switches disabled) until the refreshed rows are in.
      return queryClient.invalidateQueries({ queryKey: ['agents'] })
    },
    onError: (err) => {
      toast({ title: t('Failed to update access'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const createUserMutation = useMutation({
    mutationFn: () => agentService.createUser({ agentId: getAgentId(userTarget), ...userForm }),
    onSuccess: () => {
      toast({ title: t('Login user created'), description: t('The agent can now log in with the password you set.'), variant: 'success' })
      setUserTarget(null)
      setUserForm(EMPTY_USER)
    },
    onError: (err) => {
      toast({ title: t('Could not create login user'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const handleCreate = async (values) => {
    await createMutation.mutateAsync(values)
  }

  const handleUpdate = async (values) => {
    const id = getAgentId(editAgent)
    await updateMutation.mutateAsync({ id, payload: values })
  }

  const openEdit = async (agent) => {
    const id = getAgentId(agent)
    try {
      const fresh = await agentService.getById(id)
      setEditAgent(fresh)
    } catch {
      setEditAgent(agent)
    }
  }

  const openUserDialog = (agent) => {
    setUserForm(EMPTY_USER)
    setUserTarget(agent)
  }

  const canSaveUser =
    userForm.userName.trim() && userForm.emailId.trim() && MOBILE_PATTERN.test(userForm.mobileNo) && userForm.password.length >= 8
  const userMobileInvalid = userForm.mobileNo.length > 0 && !MOBILE_PATTERN.test(userForm.mobileNo)

  const columns = useMemo(
    () => [
      {
        key: 'firmName',
        label: t('Firm Name'),
        render: (row) => <span className="font-semibold">{row.firmName}</span>,
      },
      { key: 'agentName', label: t('Agent Name') },
      { key: 'displayName', label: t('Display Name') },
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
          const active = row.isActive !== false
          return (
            <div className="flex items-center gap-2">
              <Switch
                checked={active}
                disabled={accessPending}
                onCheckedChange={(checked) =>
                  checked ? setAccess({ id: getAgentId(row), isActive: true }) : setPauseTarget(row)
                }
                aria-label={t('Access for {name}', { name: row.firmName ?? t('agent') })}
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
            <Button variant="ghost" size="icon" onClick={() => openUserDialog(row)} aria-label={t('Add login user')}>
              <KeyRound className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => openEdit(row)} aria-label={t('Edit agent')}>
              <Edit className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDeleteTarget(row)}
              aria-label={t('Delete agent')}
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
          <h1 className="text-3xl font-bold">{t('Agent Management')}</h1>
          <p className="text-muted-foreground mt-1">{t('Add, view, update, and remove RTO agents')}</p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus className="mr-2 h-4 w-4" /> {t('Add Agent')}
        </Button>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="flex items-center gap-4 p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl gradient-bg">
              <UserCog className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold">{localDigits(total)}</p>
              <p className="text-sm text-muted-foreground">{t('Total Agents')}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <DataTable
        mode="server"
        columns={columns}
        data={agents}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={AGENT_PAGE_SIZE}
        onPageChange={setPage}
        isLoading={isLoading}
        isFetching={isFetching}
        itemLabel={t('agents')}
        emptyTitle={t('No agents found')}
        emptyDescription={t('Add your first agent to get started.')}
        showExport={false}
        selectable={false}
        getRowId={getAgentId}
      />

      <AgentFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t('Add New Agent')}
        description={t('Fill in the agent details below. Firm, agent, and display names are required.')}
        onSubmit={handleCreate}
        loading={createMutation.isPending}
        submitLabel={t('Add Agent')}
      />

      <AgentFormDialog
        open={!!editAgent}
        onOpenChange={(open) => !open && setEditAgent(null)}
        title={t('Edit Agent')}
        description={t('Update details for {name}.', { name: editAgent?.firmName ?? t('agent') })}
        defaultValues={mapAgentToForm(editAgent)}
        onSubmit={handleUpdate}
        loading={updateMutation.isPending}
        submitLabel={t('Save Changes')}
      />

      <Dialog open={!!userTarget} onOpenChange={(open) => !open && setUserTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Add Login User')}</DialogTitle>
            <DialogDescription>
              {t('Creates the owner login for {name}. They can log in immediately.', { name: userTarget?.firmName ?? t('this agent') })}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (canSaveUser) createUserMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="agentUserName">{t('Name')}</Label>
              <Input
                id="agentUserName"
                value={userForm.userName}
                onChange={(e) => setUserForm((f) => ({ ...f, userName: e.target.value }))}
                placeholder={t('Owner name')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agentUserEmail">{t('Email')}</Label>
              <Input
                id="agentUserEmail"
                type="email"
                value={userForm.emailId}
                onChange={(e) => setUserForm((f) => ({ ...f, emailId: e.target.value }))}
                placeholder="owner@example.com"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agentUserMobile">{t('Mobile')}</Label>
              <MobileInput
                id="agentUserMobile"
                value={userForm.mobileNo}
                onChange={(e) => setUserForm((f) => ({ ...f, mobileNo: e.target.value }))}
              />
              {userMobileInvalid && <p className="text-sm text-destructive">{MOBILE_MESSAGE}.</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="agentUserPassword">{t('Password')}</Label>
              <Input
                id="agentUserPassword"
                type="password"
                value={userForm.password}
                onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
                placeholder={t('At least 8 characters')}
              />
              {userForm.password.length > 0 && userForm.password.length < 8 && (
                <p className="text-sm text-destructive">{t('Password must be at least 8 characters.')}</p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={!canSaveUser || createUserMutation.isPending}>
              {createUserMutation.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Creating…')}</>
              ) : (
                t('Create login user')
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={!!deleteTarget}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete Agent')}
        description={t('Are you sure you want to delete {name}? This action cannot be undone.', { name: deleteTarget?.firmName ?? t('this agent') })}
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(getAgentId(deleteTarget))}
        loading={deleteMutation.isPending}
      />

      <ConfirmModal
        open={!!pauseTarget}
        onOpenChange={() => setPauseTarget(null)}
        title={t('Pause Agent Access')}
        description={t('Pause access for {name}? All users of this firm will be signed out immediately and cannot sign in until access is resumed.', { name: pauseTarget?.firmName ?? t('this agent') })}
        confirmLabel={t('Pause Access')}
        variant="destructive"
        onConfirm={() => setAccess({ id: getAgentId(pauseTarget), isActive: false })}
        loading={accessPending}
      />
    </div>
  )
}
