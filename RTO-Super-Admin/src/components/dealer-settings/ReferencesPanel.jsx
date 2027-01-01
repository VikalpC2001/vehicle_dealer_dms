import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MobileInput } from '@/components/common/MobileInput'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { dealerReferenceService } from '@/services/dealerReferenceService'
import { getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { MOBILE_MESSAGE, MOBILE_PATTERN, normalizeMobile } from '@/lib/inputMasks'
import { useAccess } from '@/hooks/useAccess'
import { t } from '@/i18n'

function refId(r) {
  return r?.referenceId ?? r?.id
}

/**
 * CRUD for the dealer's references (the people who introduce buy/sell deals).
 */
export function ReferencesPanel() {
  const queryClient = useQueryClient()
  // Add / Edit / Remove are separate permissions on the `references` page.
  const { can } = useAccess()
  const canAdd = can('references', 'create')
  const canEditRef = can('references', 'update')
  const canRemove = can('references', 'delete')
  const { data: refs = [], isLoading } = useQuery({
    queryKey: ['dealer-references', 'all'],
    queryFn: () => dealerReferenceService.getAll(),
  })
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({ referenceName: '', referenceNumber: '' })
  const [deleteTarget, setDeleteTarget] = useState(null)

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['dealer-references'] })

  const openAdd = () => {
    setEditing(null)
    setForm({ referenceName: '', referenceNumber: '' })
    setOpen(true)
  }
  const openEdit = (r) => {
    setEditing(r)
    setForm({ referenceName: r.referenceName, referenceNumber: normalizeMobile(r.referenceNumber) })
    setOpen(true)
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? dealerReferenceService.update(refId(editing), form)
        : dealerReferenceService.create(form),
    onSuccess: () => {
      invalidate()
      toast({ title: editing ? t('Reference updated') : t('Reference added'), variant: 'success' })
      setOpen(false)
    },
    onError: (err) => toast({ title: t('Could not save'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => dealerReferenceService.remove(id),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Reference removed'), variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (err) => toast({ title: t('Could not remove'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const canSave = form.referenceName.trim() && MOBILE_PATTERN.test(form.referenceNumber)
  const numberInvalid = form.referenceNumber.length > 0 && !MOBILE_PATTERN.test(form.referenceNumber)

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{t('References')}</CardTitle>
        {canAdd && (
          <Button size="sm" onClick={openAdd}>
            <Plus className="mr-1.5 h-4 w-4" /> {t('Add Reference')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
        ) : refs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('No references yet.')}</p>
        ) : (
          <div className="divide-y divide-border">
            {refs.map((r) => (
              <div key={refId(r)} className="flex items-center justify-between py-3">
                <div>
                  <p className="font-medium">{r.referenceName}</p>
                  <p className="text-sm text-muted-foreground">{r.referenceNumber}</p>
                </div>
                <div className="flex items-center gap-1">
                  {canEditRef && (
                    <Button variant="ghost" size="icon" onClick={() => openEdit(r)} aria-label={t('Edit reference')}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                  )}
                  {canRemove && (
                    <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(r)} aria-label={t('Delete reference')}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? t('Edit Reference') : t('Add Reference')}</DialogTitle>
            <DialogDescription>{t('Name and contact number, unique within your account.')}</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (canSave) saveMutation.mutate()
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="referenceName">{t('Name')}</Label>
              <Input
                id="referenceName"
                value={form.referenceName}
                onChange={(e) => setForm((f) => ({ ...f, referenceName: e.target.value }))}
                placeholder={t('Reference name')}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="referenceNumber">{t('Number')}</Label>
              <MobileInput
                id="referenceNumber"
                value={form.referenceNumber}
                onChange={(e) => setForm((f) => ({ ...f, referenceNumber: e.target.value }))}
              />
              {numberInvalid && <p className="text-sm text-destructive">{MOBILE_MESSAGE}.</p>}
            </div>
            <Button type="submit" className="w-full" disabled={!canSave || saveMutation.isPending}>
              {saveMutation.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}</> : t('Save')}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Remove reference')}
        description={deleteTarget?.referenceName != null
          ? t('Remove {name}?', { name: deleteTarget.referenceName })
          : t('Remove this reference?')}
        confirmLabel={t('Remove')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(refId(deleteTarget))}
        loading={deleteMutation.isPending}
      />
    </Card>
  )
}
