import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus, UserRoundSearch, X } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { SearchableSelect } from '@/components/common/SearchableSelect'
import { MobileInput } from '@/components/common/MobileInput'
import { dealerReferenceService } from '@/services/dealerReferenceService'
import { vehicleProcessService } from '@/services/vehicleProcessService'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess } from '@/hooks/useAccess'
import { MOBILE_MESSAGE, MOBILE_PATTERN } from '@/lib/inputMasks'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const SIDES = [
  {
    key: 'seller',
    label: t('Seller reference'),
    placeholder: t('Who referred the seller (search by name or number)'),
    removeLabel: t('Remove seller reference'),
  },
  {
    key: 'buyer',
    label: t('Buyer reference'),
    placeholder: t('Who referred the buyer (search by name or number)'),
    removeLabel: t('Remove buyer reference'),
  },
]

/**
 * Overview "References" card: who referred the seller and who referred the buyer, with an Edit window
 * to pick from the dealer's saved references, add a new one on the spot (saved to Settings →
 * References too) or remove one. The Edit window needs the `vehicles` `update` permission.
 *
 * @param {object} props
 * @param {string} props.processId
 * @param {{seller: object|null, buyer: object|null}} [props.references] - From the process details.
 */
export function ProcessReferencesCard({ processId, references }) {
  const [open, setOpen] = useState(false)
  const { can } = useAccess()
  const canEdit = can('vehicles', 'update')
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <UserRoundSearch className="h-4 w-4 text-muted-foreground" /> {t('References')}
        </CardTitle>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
            {references?.seller || references?.buyer ? (
              <>
                <Pencil className="mr-1.5 h-4 w-4" /> {t('Edit')}
              </>
            ) : (
              <>
                <Plus className="mr-1.5 h-4 w-4" /> {t('Add reference')}
              </>
            )}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          {SIDES.map((side) => {
            const ref = references?.[side.key]
            return (
              <div key={side.key} className="flex flex-col">
                <dt className="text-xs text-muted-foreground">{side.label}</dt>
                <dd className="text-sm font-medium wrap-anywhere">
                  {ref ? (
                    <>
                      {ref.referenceName}
                      <span className="font-normal text-muted-foreground"> · {ref.referenceNumber}</span>
                    </>
                  ) : (
                    <span className="font-normal text-muted-foreground">{t('Not added')}</span>
                  )}
                </dd>
              </div>
            )
          })}
        </dl>
      </CardContent>
      <Dialog open={open} onOpenChange={setOpen}>
        {/* No auto-focus: focusing the first picker would open its list over "Add new reference". */}
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" onOpenAutoFocus={(e) => e.preventDefault()}>
          {open && <ReferencesForm processId={processId} references={references} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function ReferencesForm({ processId, references, onClose }) {
  const queryClient = useQueryClient()
  const [picked, setPicked] = useState({
    seller: references?.seller?.referenceId ?? '',
    buyer: references?.buyer?.referenceId ?? '',
  })
  const [adding, setAdding] = useState(null) // 'seller' | 'buyer' | null — side of the "new reference" form

  const { data: saved = [], isLoading } = useQuery({
    queryKey: ['dealer-references', 'ddl'],
    queryFn: () => dealerReferenceService.getDdl(),
  })
  const options = useMemo(
    () => saved.map((r) => ({ value: r.referenceId, label: `${r.referenceName} (${r.referenceNumber})` })),
    [saved]
  )

  const saveMutation = useMutation({
    mutationFn: () =>
      vehicleProcessService.setReferences(processId, {
        sellerReferenceId: picked.seller || null,
        buyerReferenceId: picked.buyer || null,
      }),
    onSuccess: () => {
      // Prefix match refreshes the details query that feeds this card.
      queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId] })
      toast({ title: t('References saved'), variant: 'success' })
      onClose()
    },
    onError: (err) => toast({ title: t('Could not save references'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('References')}</DialogTitle>
        <DialogDescription>{t('Who referred the seller and the buyer of this vehicle.')}</DialogDescription>
      </DialogHeader>

      <div className="space-y-5">
        {SIDES.map((side) => (
          <div key={side.key} className="space-y-2">
            <Label htmlFor={`ref-${side.key}`}>{side.label}</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <SearchableSelect
                  id={`ref-${side.key}`}
                  value={picked[side.key]}
                  onChange={(v) => setPicked((p) => ({ ...p, [side.key]: v }))}
                  options={options}
                  placeholder={isLoading ? t('Loading…') : side.placeholder}
                  emptyText={options.length ? t('No saved reference matches') : t('No saved references yet — add a new one below')}
                />
              </div>
              {picked[side.key] && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setPicked((p) => ({ ...p, [side.key]: '' }))}
                  aria-label={side.removeLabel}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            {adding === side.key ? (
              <NewReferenceForm
                onCancel={() => setAdding(null)}
                onCreated={(ref) => {
                  queryClient.setQueryData(['dealer-references', 'ddl'], (old = []) => [...old, ref])
                  queryClient.invalidateQueries({ queryKey: ['dealer-references'] })
                  setPicked((p) => ({ ...p, [side.key]: ref.referenceId }))
                  setAdding(null)
                }}
                idPrefix={`new-ref-${side.key}`}
              />
            ) : (
              <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => setAdding(side.key)}>
                <Plus className="mr-1 h-3.5 w-3.5" /> {t('Add new reference')}
              </Button>
            )}
          </div>
        ))}
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button variant="ghost" onClick={onClose} disabled={saveMutation.isPending}>
          {t('Cancel')}
        </Button>
        <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || adding !== null}>
          {saveMutation.isPending ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('Saving…')}
            </>
          ) : (
            t('Save references')
          )}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Inline "new reference" form (name + 10-digit contact number); saved to the dealer's references. */
function NewReferenceForm({ onCancel, onCreated, idPrefix }) {
  const [name, setName] = useState('')
  const [number, setNumber] = useState('')
  const numberInvalid = number.length > 0 && !MOBILE_PATTERN.test(number)
  const canSave = name.trim() && MOBILE_PATTERN.test(number)

  const createMutation = useMutation({
    mutationFn: () => dealerReferenceService.create({ referenceName: name.trim(), referenceNumber: number }),
    onSuccess: (ref) => {
      toast({ title: t('Reference added'), description: t('Also saved in Settings → References.'), variant: 'success' })
      onCreated(ref)
    },
    onError: (err) => toast({ title: t('Could not add reference'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-name`}>{t('Name')}</Label>
          <Input id={`${idPrefix}-name`} value={name} maxLength={255} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-number`}>{t('Contact number')}</Label>
          <MobileInput
            id={`${idPrefix}-number`}
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            aria-invalid={numberInvalid || undefined}
          />
          {numberInvalid && <p className="text-xs text-destructive">{MOBILE_MESSAGE}</p>}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={createMutation.isPending}>
          {t('Cancel')}
        </Button>
        <Button type="button" size="sm" onClick={() => createMutation.mutate()} disabled={!canSave || createMutation.isPending}>
          {createMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Plus className="mr-1.5 h-4 w-4" />}
          {t('Save reference')}
        </Button>
      </div>
    </div>
  )
}
