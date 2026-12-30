import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ChevronRight, Landmark, Pencil, Phone, Plus, Power, PowerOff, Trash2, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { EmptyState } from '@/components/common/EmptyState'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { BankFormDialog } from '@/components/payments/BankFormDialog'
import { bankService, getBankId } from '@/services/bankService'
import { useAccess } from '@/hooks/useAccess'
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import { BANK_IN_USE, formatMoney, invalidatePaymentQueries } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { localDigits, t } from '@/i18n'

function Stat({ label, value, tone }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('truncate text-sm font-semibold', tone === 'warning' && 'text-warning', tone === 'success' && 'text-success')}>
        {value}
      </dd>
    </div>
  )
}

function BanksContent() {
  const queryClient = useQueryClient()
  const { can } = useAccess()
  const canCreate = can('banks', 'create')
  const canUpdate = can('banks', 'update')
  const canDelete = can('banks', 'delete')
  const [showInactive, setShowInactive] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editBank, setEditBank] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deactivateTarget, setDeactivateTarget] = useState(null)
  // True when the deactivate offer follows a refused delete (the bank is in use).
  const [inUse, setInUse] = useState(false)

  const { data: banks = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dealer-banks', 'list', showInactive],
    queryFn: () => bankService.getAll({ includeInactive: showInactive }),
  })

  const refresh = () => invalidatePaymentQueries(queryClient)

  const saveMutation = useMutation({
    mutationFn: ({ id, payload }) => (id ? bankService.update(id, payload) : bankService.create(payload)),
    onSuccess: (_data, { id }) => {
      refresh()
      toast({ title: id ? t('Bank updated') : t('Bank added'), variant: 'success' })
      setFormOpen(false)
      setEditBank(null)
    },
    onError: (err) => toast({ title: t('Could not save bank'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const activeMutation = useMutation({
    mutationFn: ({ id, isActive }) => bankService.update(id, { isActive }),
    onSuccess: (_data, { isActive }) => {
      refresh()
      toast({ title: isActive ? t('Bank activated') : t('Bank deactivated'), variant: 'success' })
      setDeactivateTarget(null)
      setInUse(false)
    },
    onError: (err) => toast({ title: t('Could not update bank'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (bank) => bankService.delete(getBankId(bank)),
    onSuccess: () => {
      refresh()
      toast({ title: t('Bank deleted'), variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (err, bank) => {
      setDeleteTarget(null)
      // A bank with loans or payments is kept: offer to deactivate it instead.
      if (getErrorCode(err) === BANK_IN_USE && bank?.isActive && canUpdate) {
        setInUse(true)
        setDeactivateTarget(bank)
        return
      }
      toast({ title: t('Could not delete bank'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const openAdd = () => {
    setEditBank(null)
    setFormOpen(true)
  }
  const openEdit = (bank) => {
    setEditBank(bank)
    setFormOpen(true)
  }

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"
      >
        <div>
          <div className="flex items-center gap-2">
            <Landmark className="h-6 w-6 text-primary" />
            <h1 className="text-3xl font-bold">{t('Banks')}</h1>
          </div>
          <p className="mt-1 text-muted-foreground">{t('Banks and finance companies that pay the loan on your financed sales.')}</p>
        </div>
        {canCreate && (
          <Button onClick={openAdd}>
            <Plus className="h-4 w-4" /> {t('Add bank')}
          </Button>
        )}
      </motion.div>

      <div className="flex items-center gap-2">
        <Switch id="show-inactive-banks" checked={showInactive} onCheckedChange={setShowInactive} />
        <Label htmlFor="show-inactive-banks" className="cursor-pointer">
          {t('Show inactive banks')}
        </Label>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      ) : isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-bold">{t('Could not load banks')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      ) : banks.length === 0 ? (
        <Card>
          <CardContent className="py-4">
            <EmptyState
              title={showInactive ? t('No banks yet') : t('No active banks')}
              description={t('Add the banks and finance companies that pay loans for your financed sales.')}
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {banks.map((bank) => {
            const id = getBankId(bank)
            const stats = bank.stats ?? {}
            return (
              <Card key={id} className={cn('transition-colors hover:border-primary/50', !bank.isActive && 'bg-muted/30')}>
                <CardContent className="flex gap-2 p-5">
                  <Link
                    to={`/dealer/banks/${id}`}
                    className="group -m-2 min-w-0 flex-1 space-y-4 rounded-lg p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl gradient-bg">
                        <Landmark className="h-5 w-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-semibold group-hover:text-primary">{bank.name}</p>
                          {!bank.isActive && (
                            <Badge variant="secondary" className="normal-case">
                              {t('Inactive')}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                          {bank.branch && <span className="truncate">{bank.branch}</span>}
                          {bank.contactName && (
                            <span className="flex items-center gap-1">
                              <User className="h-3 w-3" /> {bank.contactName}
                            </span>
                          )}
                          {bank.contactNumber && (
                            <span className="flex items-center gap-1">
                              <Phone className="h-3 w-3" /> {bank.contactNumber}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Stat label={t('Loans')} value={localDigits(stats.loanCount ?? 0)} />
                      <Stat label={t('Pending vehicles')} value={localDigits(stats.pendingCount ?? 0)} />
                      <Stat
                        label={t('Pending')}
                        value={formatMoney(stats.pending)}
                        tone={Number(stats.pending ?? 0) > 0 ? 'warning' : undefined}
                      />
                      <Stat label={t('Received')} value={formatMoney(stats.received)} tone={Number(stats.received ?? 0) > 0 ? 'success' : undefined} />
                    </dl>
                    <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground">
                      {t('Loans & payments')} <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </Link>
                  {(canUpdate || canDelete) && (
                    <div className="flex shrink-0 flex-col gap-1">
                      {canUpdate && (
                        <Button variant="ghost" size="icon" onClick={() => openEdit(bank)} aria-label={t('Edit {name}', { name: bank.name })} title={t('Edit')}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {!canUpdate ? null : bank.isActive ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            setInUse(false)
                            setDeactivateTarget(bank)
                          }}
                          aria-label={t('Deactivate {name}', { name: bank.name })}
                          title={t('Deactivate')}
                        >
                          <PowerOff className="h-4 w-4" />
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => activeMutation.mutate({ id, isActive: true })}
                          disabled={activeMutation.isPending}
                          aria-label={t('Activate {name}', { name: bank.name })}
                          title={t('Activate')}
                        >
                          <Power className="h-4 w-4 text-success" />
                        </Button>
                      )}
                      {canDelete && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setDeleteTarget(bank)}
                          aria-label={t('Delete {name}', { name: bank.name })}
                          title={t('Delete (only a bank that was never used)')}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <BankFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditBank(null)
        }}
        bank={editBank}
        onSubmit={(payload) => saveMutation.mutateAsync({ id: editBank ? getBankId(editBank) : null, payload })}
        loading={saveMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete bank')}
        description={
          deleteTarget?.name
            ? t('Delete {name}? Only a bank that was never used for a loan or payment can be deleted.', { name: deleteTarget.name })
            : t('Delete this bank? Only a bank that was never used for a loan or payment can be deleted.')
        }
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(deleteTarget)}
        loading={deleteMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(deactivateTarget)}
        onOpenChange={() => setDeactivateTarget(null)}
        title={inUse ? t('This bank is in use') : t('Deactivate bank')}
        description={
          inUse
            ? deactivateTarget?.name
              ? t("{name} has loans or payments, so it cannot be deleted. Deactivate it instead? It keeps its loans and payments, but can't be chosen for a new financed sale.", { name: deactivateTarget.name })
              : t("This bank has loans or payments, so it cannot be deleted. Deactivate it instead? It keeps its loans and payments, but can't be chosen for a new financed sale.")
            : deactivateTarget?.name
              ? t("{name} keeps its loans and payments, but can't be chosen for a new financed sale.", { name: deactivateTarget.name })
              : t("This bank keeps its loans and payments, but can't be chosen for a new financed sale.")
        }
        confirmLabel={t('Deactivate')}
        onConfirm={() => activeMutation.mutate({ id: getBankId(deactivateTarget), isActive: false })}
        loading={activeMutation.isPending}
      />
    </div>
  )
}

/**
 * Dealer Banks (`/dealer/banks`): the dealer's banks and finance companies with their loan totals.
 * Add / edit, deactivate / activate, and delete a bank that was never used (a used one is offered
 * deactivation instead). A card opens the bank's loans and payments. The route guard needs the
 * `banks` page; each button follows its own permission (`create`, `update`, `delete`).
 */
export default function DealerBanks() {
  return <BanksContent />
}
