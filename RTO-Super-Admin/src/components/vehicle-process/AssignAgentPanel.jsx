import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { UserCheck, X, Loader2, Pencil, Wallet } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { MoneyInput } from '@/components/common/MoneyInput'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { AgentStatusPill } from '@/components/vehicle-process/AgentStatusPill'
import { processAssignmentService } from '@/services/processAssignmentService'
import { dealerAgentService } from '@/services/dealerAgentService'
import { rtoServiceService } from '@/services/rtoServiceService'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess, useMoneyVisibility } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { t, localDigits, getDateLocale } from '@/i18n'

const EMPTY = { agentId: '', serviceIds: [], note: '', cost: '', costDate: '', costNote: '' }
const MAX_AMOUNT = 999999999999.99

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatMoney = (n) => localDigits(inr.format(Number(n ?? 0)))

/** ISO string → the value a `datetime-local` input expects (local YYYY-MM-DDTHH:mm). */
function toLocalInput(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString(getDateLocale()) : '')
const isValidAmount = (s) =>
  /^\d+(\.\d{1,2})?$/.test(String(s).trim()) && Number(s) > 0 && Number(s) <= MAX_AMOUNT

/**
 * Assign a vehicle process to a granted agent for an RTO service. Optionally records a cost
 * (money owed to the agent) in the khata ledger. Shows current assignments with the agent's
 * working status + any recorded cost, and lets the dealer edit the cost or cancel the assignment.
 *
 * Permissions (`rto-work` page): `view` lists the assignments, `assign` / `cancel` / `edit-cost` show
 * their buttons (the cost fields of the assign form need `edit-cost` too; the server ignores them
 * otherwise), and the cost itself shows only with the agent-cost money switch.
 *
 * @param {object} props
 * @param {string} props.processId
 */
export function AssignAgentPanel({ processId }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(EMPTY)
  const [cancelTarget, setCancelTarget] = useState(null)
  const [costTarget, setCostTarget] = useState(null)
  const [costForm, setCostForm] = useState({ cost: '', costDate: '', costNote: '' })
  const { can } = useAccess()
  const { agentCost: showCost } = useMoneyVisibility()
  const canView = can('rto-work', 'view')
  const canAssign = can('rto-work', 'assign')
  const canCancel = can('rto-work', 'cancel')
  const canEditCost = can('rto-work', 'edit-cost')

  const { data: assignments = [], isLoading } = useQuery({
    queryKey: ['process-assignments', processId],
    queryFn: () => processAssignmentService.listForProcess(processId),
    enabled: Boolean(processId) && canView,
  })

  const { data: dealerAgents } = useQuery({
    queryKey: ['dealer-agents'],
    queryFn: () => dealerAgentService.getAll(),
    enabled: open,
  })
  const agents = dealerAgents?.items ?? []

  const { data: services = [] } = useQuery({
    queryKey: ['rto-services-all'],
    queryFn: () => rtoServiceService.listAll(),
    enabled: open,
  })

  // A cost change touches both the assignment view and the ledger.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['process-assignments', processId] })
    queryClient.invalidateQueries({ queryKey: ['khata-accounts'] })
    queryClient.invalidateQueries({ queryKey: ['khata-statement'] })
  }

  const createMutation = useMutation({
    mutationFn: () =>
      processAssignmentService.create({
        processId,
        agentId: form.agentId,
        serviceIds: form.serviceIds,
        note: form.note || undefined,
        // The cost fields are shown (and sent) only to users who may set the agent cost.
        cost: canEditCost && form.cost ? Number(form.cost) : undefined,
        costDate: canEditCost && form.costDate ? new Date(form.costDate).toISOString() : undefined,
        costNote: canEditCost ? form.costNote || undefined : undefined,
      }),
    onSuccess: (result) => {
      invalidate()
      const createdCount = result?.created?.length ?? 0
      const skippedCount = result?.skippedServiceIds?.length ?? 0
      toast({
        title: t('Assigned to agent'),
        description:
          (createdCount === 1
            ? t('{count} service assigned', { count: createdCount })
            : t('{count} services assigned', { count: createdCount })) +
          (skippedCount ? ` · ${t('{count} already assigned', { count: skippedCount })}` : ''),
        variant: 'success',
      })
      setOpen(false)
      setForm(EMPTY)
    },
    onError: (err) => toast({ title: t('Could not assign'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const cancelMutation = useMutation({
    mutationFn: (assignmentId) => processAssignmentService.remove(assignmentId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Assignment cancelled'), variant: 'success' })
      setCancelTarget(null)
    },
    onError: (err) => toast({ title: t('Could not cancel'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const costMutation = useMutation({
    mutationFn: (payload) => processAssignmentService.updateCost(costTarget.assignmentId, payload),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Cost updated'), variant: 'success' })
      setCostTarget(null)
    },
    onError: (err) => toast({ title: t('Could not update cost'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const openCost = (assignment) => {
    setCostForm({
      cost: assignment.cost ? String(assignment.cost.amount) : '',
      costDate: toLocalInput(assignment.cost?.entryDate),
      costNote: assignment.cost?.description ?? '',
    })
    setCostTarget(assignment)
  }

  const saveCost = () => {
    // Only send the fields the dealer actually changed, so the backend can tell "keep amount"
    // (omit `cost`) from "change" (send number) from "remove" (send null). An amount change posts
    // a ledger reversal + new entry; a date/note-only change edits the entry in place.
    const c = costTarget.cost
    const origAmount = c ? String(c.amount) : ''
    const origDate = toLocalInput(c?.entryDate)
    const origNote = c?.description ?? ''
    const payload = {}
    if (costForm.cost !== origAmount) payload.cost = costForm.cost ? Number(costForm.cost) : null
    if (costForm.costDate && costForm.costDate !== origDate) {
      payload.costDate = new Date(costForm.costDate).toISOString()
    }
    if (costForm.costNote !== origNote) payload.costNote = costForm.costNote || undefined
    costMutation.mutate(payload)
  }

  const canSave = form.agentId && form.serviceIds.length > 0
  const assignCostInvalid = canEditCost && form.cost !== '' && !isValidAmount(form.cost)
  const editCostInvalid = costForm.cost !== '' && !isValidAmount(costForm.cost)

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <UserCheck className="h-4 w-4 text-muted-foreground" />
          {t('Assign to Agent')}
        </CardTitle>
        {canAssign && (
          <Button size="sm" onClick={() => { setForm(EMPTY); setOpen(true) }}>
            {t('Assign')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {!canView ? (
          <p className="text-sm text-muted-foreground">{t('Hidden by your role')}</p>
        ) : isLoading ? (
          <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
        ) : assignments.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('Not assigned to any agent yet.')}</p>
        ) : (
          <div className="divide-y divide-border">
            {assignments.map((assignment) => (
              <div key={assignment.assignmentId} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{assignment.agent?.firmName || assignment.agent?.agentName}</p>
                    {assignment.service && (
                      <Badge variant="outline">
                        {assignment.service.shortName || assignment.service.serviceName}
                      </Badge>
                    )}
                    <AgentStatusPill status={assignment.agentStatus} />
                    {showCost && assignment.cost && (
                      <Badge variant="secondary" className="gap-1">
                        <Wallet className="h-3 w-3" />
                        {formatMoney(assignment.cost.amount)}
                        {assignment.cost.entryDate ? ` · ${formatDate(assignment.cost.entryDate)}` : ''}
                      </Badge>
                    )}
                  </div>
                  {assignment.agent?.agentName && assignment.agent?.firmName && (
                    <p className="mt-0.5 text-xs text-muted-foreground">{assignment.agent.agentName}</p>
                  )}
                </div>
                {(canEditCost || canCancel) && (
                  <div className="flex items-center gap-1">
                    {canEditCost && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => openCost(assignment)}
                        aria-label={assignment.cost ? t('Edit agent cost') : t('Add agent cost')}
                        title={assignment.cost ? t('Edit cost') : t('Add cost')}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {canCancel && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setCancelTarget(assignment)}
                        aria-label={t('Cancel assignment')}
                      >
                        <X className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>

      {/* Assign dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Assign to Agent')}</DialogTitle>
            <DialogDescription>{t('Pick a granted agent and one or more RTO services to assign for this process.')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (canSave && !assignCostInvalid) createMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label>{t('Agent')}</Label>
              <Select value={form.agentId ?? ''} onValueChange={(v) => setForm((f) => ({ ...f, agentId: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder={t('Select an agent')} />
                </SelectTrigger>
                <SelectContent>
                  {agents.map((item) => (
                    <SelectItem key={item.agent?.agentId} value={item.agent?.agentId}>
                      {item.agent?.displayName || item.agent?.firmName}
                      {item.agent?.agentName ? ` — ${item.agent.agentName}` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {agents.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('No granted agents. Add one from the My Agents page first.')}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label>{t('RTO Services')}</Label>
              <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-border p-2">
                {services.length === 0 ? (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('No RTO services available.')}</p>
                ) : (
                  services.map((service) => {
                    const checked = form.serviceIds.includes(service.serviceId)
                    return (
                      <label
                        key={service.serviceId}
                        className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() =>
                            setForm((f) => ({
                              ...f,
                              serviceIds: checked
                                ? f.serviceIds.filter((id) => id !== service.serviceId)
                                : [...f.serviceIds, service.serviceId],
                            }))
                          }
                        />
                        <span className="text-sm">
                          {service.serviceName}
                          {service.shortName ? ` (${service.shortName})` : ''}
                        </span>
                      </label>
                    )
                  })
                )}
              </div>
              {form.serviceIds.length > 0 && (
                <p className="text-xs text-muted-foreground">{t('{count} selected', { count: form.serviceIds.length })}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="assignNote">{t('Note (optional)')}</Label>
              <Input
                id="assignNote"
                value={form.note}
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                placeholder={t('Any instructions for the agent')}
              />
            </div>
            {canEditCost && (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="assignCost">{t('Amount per service (₹) (optional)')}</Label>
                    <MoneyInput
                      id="assignCost"
                      placeholder="0.00"
                      value={form.cost}
                      onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="assignCostDate">{t('Cost date (optional)')}</Label>
                    <Input
                      id="assignCostDate"
                      type="datetime-local"
                      value={form.costDate}
                      onChange={(e) => setForm((f) => ({ ...f, costDate: e.target.value }))}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="assignCostNote">{t('Cost note (optional)')}</Label>
                  <Input
                    id="assignCostNote"
                    value={form.costNote}
                    onChange={(e) => setForm((f) => ({ ...f, costNote: e.target.value }))}
                    placeholder={t('e.g. Name-transfer fee')}
                  />
                </div>
                {assignCostInvalid ? (
                  <p className="text-xs text-destructive">{t('Enter a valid amount (up to 2 decimals).')}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('Applied to each selected service and recorded in the ledger as money you owe this agent.')}</p>
                )}
              </>
            )}
            <Button type="submit" className="w-full" disabled={!canSave || assignCostInvalid || createMutation.isPending}>
              {createMutation.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Assigning…')}</>
              ) : (
                t('Assign')
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit-cost dialog */}
      <Dialog open={Boolean(costTarget)} onOpenChange={(o) => !o && setCostTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{costTarget?.cost ? t('Edit agent cost') : t('Add agent cost')}</DialogTitle>
            <DialogDescription>
              {costTarget?.agent?.firmName || costTarget?.agent?.agentName
                ? t('Money you owe {name} for this job. Changing the amount posts a correction to the ledger — history is preserved.', {
                    name: costTarget.agent.firmName || costTarget.agent.agentName,
                  })
                : t('Money you owe this agent for this job. Changing the amount posts a correction to the ledger — history is preserved.')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="editCost">{t('Amount (₹)')}</Label>
                <MoneyInput
                  id="editCost"
                  placeholder="0.00"
                  value={costForm.cost}
                  onChange={(e) => setCostForm((f) => ({ ...f, cost: e.target.value }))}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="editCostDate">{t('Date')}</Label>
                <Input
                  id="editCostDate"
                  type="datetime-local"
                  value={costForm.costDate}
                  onChange={(e) => setCostForm((f) => ({ ...f, costDate: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="editCostNote">{t('Note')}</Label>
              <Input
                id="editCostNote"
                value={costForm.costNote}
                onChange={(e) => setCostForm((f) => ({ ...f, costNote: e.target.value }))}
                placeholder={t('e.g. Name-transfer fee')}
              />
            </div>
            {editCostInvalid && <p className="text-xs text-destructive">{t('Enter a valid amount (up to 2 decimals).')}</p>}
            {costForm.cost === '' && (
              <p className="text-xs text-muted-foreground">{t('Leave the amount empty and save to remove the cost.')}</p>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCostTarget(null)} disabled={costMutation.isPending}>
              {t('Cancel')}
            </Button>
            <Button onClick={saveCost} disabled={editCostInvalid || costMutation.isPending}>
              {costMutation.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}</>
              ) : costForm.cost === '' ? (
                t('Remove cost')
              ) : (
                t('Save cost')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={Boolean(cancelTarget)}
        onOpenChange={() => setCancelTarget(null)}
        title={t('Cancel assignment')}
        description={
          cancelTarget?.agent?.firmName || cancelTarget?.agent?.agentName
            ? t('Cancel the assignment to {name}? It will be kept for history.', {
                name: cancelTarget.agent.firmName || cancelTarget.agent.agentName,
              })
            : t('Cancel the assignment to this agent? It will be kept for history.')
        }
        confirmLabel={t('Cancel assignment')}
        variant="destructive"
        onConfirm={() => cancelMutation.mutate(cancelTarget?.assignmentId)}
        loading={cancelMutation.isPending}
      />
    </Card>
  )
}
