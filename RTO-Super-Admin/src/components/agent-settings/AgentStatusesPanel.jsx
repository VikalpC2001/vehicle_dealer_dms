import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, ArrowUp, ArrowDown, Save, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { agentStatusService } from '@/services/agentStatusService'
import { getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

const HEX = /^#[0-9a-fA-F]{6}$/

let tmpId = 0

/**
 * Manage the agent's custom RTO statuses (name, colour, order). Edits are staged
 * locally and persisted via the sync endpoint (create/update/delete + order by array).
 *
 * Add, Edit (name, colour, order) and Remove are separate permissions on the `work-statuses` page;
 * the server checks each kind of change in the saved list. Without Edit the saved statuses are
 * read-only, and a new (unsaved) status can always be taken out again.
 */
export function AgentStatusesPanel() {
  const { data: statuses = [], isLoading } = useQuery({
    queryKey: ['agent-statuses'],
    queryFn: () => agentStatusService.getAll(),
  })

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('RTO Statuses')}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
        </CardContent>
      </Card>
    )
  }

  // Remount the editor when the persisted status set/order changes so its local
  // edit state re-seeds from the server (avoids setState-in-effect).
  const seedKey = statuses.map((s) => s.statusId).join(',') || 'empty'
  return <StatusesEditor key={seedKey} initial={statuses} />
}

function StatusesEditor({ initial }) {
  const queryClient = useQueryClient()
  const { can } = useAccess()
  const canAdd = can('work-statuses', 'create')
  const canEditRows = can('work-statuses', 'update')
  const canRemove = can('work-statuses', 'delete')
  // Keep the stored colour as it is (a name like 'blue', or none): an untouched status is saved
  // unchanged, so it does not count as an edit.
  const [rows, setRows] = useState(() =>
    initial.map((s) => ({
      _key: s.statusId,
      statusId: s.statusId,
      statusName: s.statusName,
      colour: s.colour ?? '',
    }))
  )

  const saveMutation = useMutation({
    mutationFn: () =>
      agentStatusService.sync(
        rows.map((r) => ({
          ...(r.statusId ? { statusId: r.statusId } : {}),
          statusName: r.statusName.trim(),
          ...(r.colour ? { colour: r.colour } : {}),
        }))
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agent-statuses'] })
      toast({ title: t('Statuses saved'), variant: 'success' })
    },
    onError: (err) => toast({ title: t('Could not save statuses'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const update = (key, patch) => setRows((rs) => rs.map((r) => (r._key === key ? { ...r, ...patch } : r)))
  const removeRow = (key) => setRows((rs) => rs.filter((r) => r._key !== key))
  const addRow = () => setRows((rs) => [...rs, { _key: `new-${tmpId++}`, statusName: '', colour: '#3b82f6' }])
  const move = (i, dir) =>
    setRows((rs) => {
      const j = i + dir
      if (j < 0 || j >= rs.length) return rs
      const copy = [...rs]
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
      return copy
    })

  const canSave = rows.length > 0 && rows.every((r) => r.statusName.trim())
  const canChangeAnything = canAdd || canEditRows || canRemove

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0">
        <div>
          <CardTitle className="text-base">{t('RTO Statuses')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('Customize the statuses and their order. Used on assignments you work on.')}
          </p>
        </div>
        {canAdd && (
          <Button size="sm" variant="outline" onClick={addRow}>
            <Plus className="mr-1.5 h-4 w-4" /> {t('Add')}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('No statuses yet. Add one to get started.')}</p>
        ) : (
          rows.map((r, i) => {
            // A saved status is read-only without Edit; a new one is part of the Add.
            const locked = Boolean(r.statusId) && !canEditRows
            return (
            <div key={r._key} className="flex items-center gap-2">
              <input
                type="color"
                value={HEX.test(r.colour) ? r.colour : '#3b82f6'}
                onChange={(e) => update(r._key, { colour: e.target.value })}
                disabled={locked}
                className="h-9 w-10 shrink-0 cursor-pointer rounded border border-border bg-card disabled:cursor-not-allowed disabled:opacity-60"
                aria-label={t('Status colour')}
              />
              <Input
                value={r.statusName}
                onChange={(e) => update(r._key, { statusName: e.target.value })}
                disabled={locked}
                placeholder={t('Status name')}
              />
              {canEditRows && (
                <>
                  <Button variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('Move up')}>
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={t('Move down')}>
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </>
              )}
              {(canRemove || !r.statusId) && (
                <Button variant="ghost" size="icon" onClick={() => removeRow(r._key)} aria-label={t('Delete status')}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </div>
            )
          })
        )}
        {canChangeAnything && (
          <div className="flex justify-end pt-2">
            <Button onClick={() => saveMutation.mutate()} disabled={!canSave || saveMutation.isPending}>
              {saveMutation.isPending ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}</>
              ) : (
                <><Save className="mr-2 h-4 w-4" /> {t('Save changes')}</>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
