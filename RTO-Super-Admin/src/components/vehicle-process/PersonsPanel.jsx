import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { UserPlus, Pencil, User, Users, RefreshCw, Eye, UserX } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PersonFormDialog } from './PersonFormDialog'
import { ChangeBuyerDialog } from './ChangeBuyerDialog'
import { PreviousBuyerDialog } from './PreviousBuyerDialog'
import { RevokeBuyerDialog } from './RevokeBuyerDialog'
import { DocumentPreviewDialog } from './DocumentPreviewDialog'
import { personService } from '@/services/personService'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess, useMoneyVisibility } from '@/hooks/useAccess'
import { cn, formatDate } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { normalizeMobile } from '@/lib/inputMasks'
import { formatMoney } from '@/lib/payments'
import { t } from '@/i18n'

/** Persons created within this window of the process are treated as creation-time (show the deal date). */
const CREATION_WINDOW_MS = 5000

function getPersonId(person) {
  return person?.personId ?? person?.id
}

function toFormValues(person) {
  return {
    personName: person.personName,
    mobileNumber: normalizeMobile(person.mobileNumber),
    alternateMobile: person.alternateMobile ?? '',
    address: person.address ?? '',
    personType: person.personType,
  }
}

/** How a previous buyer ended: revoked (vehicle reopened), changed (replaced) or older rows. */
const CANCEL_LABEL = { REVOKED: t('Revoked'), CHANGED: t('Changed') }

/** A person's phone numbers: the mobile, then the optional other number. */
function Phones({ person }) {
  return (
    <>
      {person.mobileNumber && <p className="text-muted-foreground">{person.mobileNumber}</p>}
      {person.alternateMobile && (
        <p className="text-muted-foreground">
          <span className="text-xs">{t('Other:')} </span>
          {person.alternateMobile}
        </p>
      )}
    </>
  )
}

const DIALOG_TITLES = {
  addSeller: t('Add Seller'),
  editSeller: t('Edit Seller'),
  addBuyer: t('Add Buyer'),
  editBuyer: t('Edit Buyer'),
}

/**
 * Seller (single, edit-only) and Buyer management. Exactly one ACTIVE buyer is allowed; to replace
 * them use "Change Buyer" (the current buyer is CANCELLED — kept for history with their ID photo —
 * and a new buyer is added). Cancelled buyers show below with a badge and their (greyed) ID.
 *
 * Buttons follow the `vehicle-persons` permissions: `create` (add seller / buyer), `update` (edit),
 * `change-buyer` and `revoke-buyer`. A cancelled buyer's sale price shows only with the sale switch.
 *
 * @param {object} props
 * @param {string} props.processId
 * @param {string} [props.dealerId] - Managed dealer scope when an agent edits a placeholder's process.
 * @param {boolean} [props.stacked] - Render Seller then Buyer stacked one-per-row (a list) instead of
 *   the default side-by-side two-column grid.
 * @param {string} [props.processDate] - the process's deal date (shown for creation-time parties).
 * @param {string} [props.processCreatedAt] - when the process row was created (to detect creation-time parties).
 * @param {{sale: boolean}} [props.money] - Money the user may see on THIS process, when it differs from
 *   the user's own switches (an agent on a real dealer's process sees none). Defaults to the switches.
 */
export function PersonsPanel({ processId, dealerId, stacked = false, processDate, processCreatedAt, money }) {
  const queryClient = useQueryClient()
  const { can } = useAccess()
  const ownMoney = useMoneyVisibility()
  const showSalePrice = (money ?? ownMoney).sale
  const canCreate = can('vehicle-persons', 'create')
  const canUpdate = can('vehicle-persons', 'update')
  const canChangeBuyer = can('vehicle-persons', 'change-buyer')
  const canRevokeBuyer = can('vehicle-persons', 'revoke-buyer')
  const [dialog, setDialog] = useState(null) // { mode, person? }
  const [personNonce, setPersonNonce] = useState(0) // bumped per open → remounts PersonFormDialog fresh
  const [changeOpen, setChangeOpen] = useState(false)
  const [changeNonce, setChangeNonce] = useState(0) // bumped per open → remounts ChangeBuyerDialog fresh
  const [viewBuyer, setViewBuyer] = useState(null) // a cancelled buyer whose details modal is open
  const [revokeOpen, setRevokeOpen] = useState(false)
  const [preview, setPreview] = useState(null) // { url, label }

  const openChangeBuyer = () => {
    setChangeNonce((n) => n + 1)
    setChangeOpen(true)
  }

  // Open the add/edit person dialog, remounting it fresh (resets its ID upload state).
  const openDialog = (next) => {
    setPersonNonce((n) => n + 1)
    setDialog(next)
  }

  const { data: persons = [], isLoading } = useQuery({
    queryKey: ['persons', processId],
    queryFn: () => personService.getByProcess(processId, dealerId),
    enabled: Boolean(processId),
  })

  const seller = persons.find((p) => p.personType === 'SELLER' && p.status !== 'CANCELLED')
  const activeBuyer = persons.find((p) => p.personType === 'BUYER' && p.status === 'ACTIVE')
  const cancelledBuyers = persons.filter((p) => p.personType === 'BUYER' && p.status === 'CANCELLED')

  // The date shown in a party's container: the deal (process) date when the party was recorded AT
  // process creation, otherwise when the party was actually added/changed (their row's createdAt).
  const partyDate = (person) => {
    if (!person?.createdAt) return null
    const created = new Date(person.createdAt)
    if (
      processCreatedAt &&
      Math.abs(created.getTime() - new Date(processCreatedAt).getTime()) < CREATION_WINDOW_MS
    ) {
      return processDate ?? person.createdAt
    }
    return person.createdAt
  }

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['persons', processId] })
    // Refresh the getById-backed detail + Deal card so prices re-gate on the new counterparty
    // (['vehicle-process', processId] prefix-matches the '…details' key too).
    queryClient.invalidateQueries({ queryKey: ['vehicle-process', processId] })
    // Process-list views render persons (parties count / seller name) from their own cached rows,
    // which include CANCELLED buyers — refresh them so the count/name reflect the change.
    queryClient.invalidateQueries({ queryKey: ['vehicle-processes'] })
  }

  const createMutation = useMutation({
    mutationFn: (values) => personService.create({ ...values, processId }, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Saved'), variant: 'success' })
      setDialog(null)
    },
    onError: (err) => toast({ title: t('Failed to save'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, values }) => personService.update(id, values, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Saved'), variant: 'success' })
      setDialog(null)
    },
    onError: (err) => toast({ title: t('Failed to save'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const changeBuyerMutation = useMutation({
    mutationFn: (values) => personService.changeBuyer({ ...values, processId }, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Buyer changed'), description: t('The previous buyer was cancelled and kept for history.'), variant: 'success' })
      setChangeOpen(false)
    },
    onError: (err) => toast({ title: t('Could not change buyer'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const isEdit = dialog?.mode === 'editSeller' || dialog?.mode === 'editBuyer'
  const dialogType = dialog?.mode === 'addSeller' || dialog?.mode === 'editSeller' ? 'SELLER' : 'BUYER'
  const handleSubmit = (values) =>
    isEdit
      ? updateMutation.mutateAsync({ id: getPersonId(dialog.person), values })
      : createMutation.mutateAsync(values)

  return (
    <div className={cn('grid grid-cols-1 gap-6', !stacked && 'md:grid-cols-2')}>
      {/* Seller card — single, edit only */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <User className="h-4 w-4 text-muted-foreground" /> {t('Seller / Owner')}
          </CardTitle>
          {seller ? (
            canUpdate && (
              <Button variant="outline" size="sm" onClick={() => openDialog({ mode: 'editSeller', person: seller })}>
                <Pencil className="mr-1.5 h-4 w-4" /> {t('Edit')}
              </Button>
            )
          ) : (
            canCreate && (
              <Button size="sm" onClick={() => openDialog({ mode: 'addSeller' })}>
                <UserPlus className="mr-1.5 h-4 w-4" /> {t('Add Seller')}
              </Button>
            )
          )}
        </CardHeader>
        <CardContent className="text-sm">
          {isLoading ? (
            <p className="text-muted-foreground">{t('Loading…')}</p>
          ) : seller ? (
            <div className="space-y-1">
              <p className="font-medium">{seller.personName}</p>
              <Phones person={seller} />
              {seller.address && <p className="text-muted-foreground">{seller.address}</p>}
              {partyDate(seller) && (
                <p className="pt-1 text-right text-[11px] text-muted-foreground">{formatDate(partyDate(seller))}</p>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">{t('No seller recorded yet.')}</p>
          )}
        </CardContent>
      </Card>

      {/* Buyer card — single active buyer; change = cancel + add; cancelled buyers kept below */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-muted-foreground" /> {t('Buyer')}
          </CardTitle>
          {activeBuyer ? (
            (canUpdate || canChangeBuyer || canRevokeBuyer) && (
              <div className="flex flex-wrap items-center gap-1">
                {canUpdate && (
                  <Button variant="ghost" size="icon" onClick={() => openDialog({ mode: 'editBuyer', person: activeBuyer })} aria-label={t('Edit buyer')}>
                    <Pencil className="h-4 w-4" />
                  </Button>
                )}
                {canChangeBuyer && (
                  <Button variant="outline" size="sm" onClick={openChangeBuyer}>
                    <RefreshCw className="mr-1.5 h-4 w-4" /> {t('Change Buyer')}
                  </Button>
                )}
                {canRevokeBuyer && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => setRevokeOpen(true)}
                    title={t('Revoke the buyer and reopen the vehicle')}
                  >
                    <UserX className="mr-1.5 h-4 w-4" /> {t('Revoke')}
                  </Button>
                )}
              </div>
            )
          ) : (
            canCreate && (
              <Button size="sm" onClick={() => openDialog({ mode: 'addBuyer' })}>
                <UserPlus className="mr-1.5 h-4 w-4" /> {t('Add Buyer')}
              </Button>
            )
          )}
        </CardHeader>
        <CardContent className="text-sm">
          {isLoading ? (
            <p className="text-muted-foreground">{t('Loading…')}</p>
          ) : (
            <div className="space-y-4">
              {activeBuyer ? (
                <div>
                  <p className="font-medium">{activeBuyer.personName}</p>
                  <Phones person={activeBuyer} />
                  {activeBuyer.address && <p className="truncate text-muted-foreground">{activeBuyer.address}</p>}
                  {partyDate(activeBuyer) && (
                    <p className="pt-1 text-right text-[11px] text-muted-foreground">{formatDate(partyDate(activeBuyer))}</p>
                  )}
                </div>
              ) : (
                <p className="text-muted-foreground">{t('No buyer recorded yet. Add one when the vehicle is sold.')}</p>
              )}

              {cancelledBuyers.length > 0 && (
                <div className="space-y-2 border-t border-border pt-3">
                  <p className="text-xs font-medium text-muted-foreground">{t('Buyer history')}</p>
                  {[...cancelledBuyers].reverse().map((buyer) => (
                    <div key={getPersonId(buyer)} className="flex items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <p className="truncate font-medium line-through decoration-muted-foreground/50">
                            {buyer.personName}
                          </p>
                          <Badge variant="outline" className="shrink-0 border-destructive/20 bg-destructive/10 text-destructive">
                            {CANCEL_LABEL[buyer.cancelKind] ?? t('Cancelled')}
                          </Badge>
                          {buyer.idPhotos?.length > 0 && (
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {buyer.idPhotos.length > 1
                                ? t('{count} docs', { count: buyer.idPhotos.length })
                                : t('{count} doc', { count: buyer.idPhotos.length })}
                            </span>
                          )}
                        </div>
                        <p className="wrap-anywhere text-xs text-muted-foreground">
                          {[
                            buyer.cancelledAt ? formatDate(buyer.cancelledAt) : null,
                            buyer.cancelReason,
                            showSalePrice && buyer.cancelledSalePrice != null
                              ? t('sale price was {amount}', { amount: formatMoney(buyer.cancelledSalePrice) })
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                      <Button variant="ghost" size="sm" className="shrink-0" onClick={() => setViewBuyer(buyer)}>
                        <Eye className="mr-1.5 h-4 w-4" /> {t('View')}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <PersonFormDialog
        key={personNonce}
        open={Boolean(dialog)}
        onOpenChange={(open) => !open && setDialog(null)}
        title={dialog ? DIALOG_TITLES[dialog.mode] : ''}
        lockType
        defaultValues={dialog?.person ? toFormValues(dialog.person) : { personType: dialogType }}
        onSubmit={handleSubmit}
        loading={createMutation.isPending || updateMutation.isPending}
        submitLabel={isEdit ? t('Save Changes') : t('Add')}
      />

      <ChangeBuyerDialog
        key={changeNonce}
        open={changeOpen}
        onOpenChange={setChangeOpen}
        onSubmit={(values) => changeBuyerMutation.mutate(values)}
        loading={changeBuyerMutation.isPending}
      />

      <RevokeBuyerDialog
        open={revokeOpen}
        onOpenChange={setRevokeOpen}
        processId={processId}
        dealerId={dealerId}
        buyerName={activeBuyer?.personName}
      />

      <PreviousBuyerDialog
        open={Boolean(viewBuyer)}
        onOpenChange={(o) => !o && setViewBuyer(null)}
        buyer={viewBuyer}
        onPreview={setPreview}
        showSalePrice={showSalePrice}
      />

      <DocumentPreviewDialog
        open={Boolean(preview)}
        onOpenChange={(o) => !o && setPreview(null)}
        url={preview?.url}
        label={preview?.label}
      />
    </div>
  )
}
