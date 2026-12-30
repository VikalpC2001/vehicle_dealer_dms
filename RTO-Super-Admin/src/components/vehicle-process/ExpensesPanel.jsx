import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, Receipt } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { ExpenseFormDialog } from './ExpenseFormDialog'
import { processExpenseService } from '@/services/processExpenseService'
import { getErrorMessage } from '@/lib/authErrors'
import { useAccess } from '@/hooks/useAccess'
import { toast } from '@/hooks/use-toast'
import { t, localDigits } from '@/i18n'

/** 2-decimal INR formatter (the shared `formatCurrency` is whole-rupee). */
const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatMoney = (n) => localDigits(inr.format(Number(n ?? 0)))
const getExpenseId = (e) => e?.expenseId ?? e?.id

/** Maps a fetched expense row to the form's field shape. */
const toFormValues = (e) => ({
  label: e.label ?? '',
  amount: String(e.amount ?? ''),
  category: e.category ?? '',
})

/** Builds the API payload from form values (amount → number; blank category → null). */
const toPayload = (v) => ({
  label: v.label,
  amount: Number(v.amount),
  category: v.category?.trim() || null,
})

/**
 * Itemized expenses for a process (RTO fees, repairs, commission, …) with a running total.
 * The `['process-expenses', processId]` query is shared with DealPricePanel, so adding/removing
 * an expense here refreshes the Net profit line there. Add / Edit / Delete follow the
 * `vehicle-expenses` `create` / `update` / `delete` permissions.
 *
 * @param {object} props
 * @param {string} props.processId
 * @param {string} [props.dealerId] - Managed dealer scope when an agent edits a placeholder's process.
 */
export function ExpensesPanel({ processId, dealerId }) {
  const queryClient = useQueryClient()
  const [addOpen, setAddOpen] = useState(false)
  const [editExpense, setEditExpense] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const { can } = useAccess()
  const canCreate = can('vehicle-expenses', 'create')
  const canUpdate = can('vehicle-expenses', 'update')
  const canDelete = can('vehicle-expenses', 'delete')

  const { data: expenses = [], isLoading } = useQuery({
    queryKey: ['process-expenses', processId],
    queryFn: () => processExpenseService.getByProcess(processId, dealerId),
    enabled: Boolean(processId),
  })

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['process-expenses', processId] })
    // Expenses feed the Vehicle History summary (expense/net-profit totals) — refresh it too so the
    // History tab isn't stale (queries have a 5-min staleTime, so it otherwise waits for a reload).
    queryClient.invalidateQueries({ queryKey: ['vehicle-history'] })
  }

  const createMutation = useMutation({
    mutationFn: (values) => processExpenseService.create({ processId, ...toPayload(values) }, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Expense added'), variant: 'success' })
      setAddOpen(false)
    },
    onError: (err) => toast({ title: t('Failed to add expense'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, values }) => processExpenseService.update(id, toPayload(values), dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Expense updated'), variant: 'success' })
      setEditExpense(null)
    },
    onError: (err) => toast({ title: t('Failed to update expense'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => processExpenseService.remove(id, dealerId),
    onSuccess: () => {
      invalidate()
      toast({ title: t('Expense deleted'), variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (err) => toast({ title: t('Failed to delete expense'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  // Stable identity across unrelated re-renders (e.g. the shared-query refetch after a sibling
  // add/delete) so ExpenseFormDialog's reset() only re-seeds when the edited row actually changes
  // — otherwise it would wipe the user's in-progress edits.
  const editDefaults = useMemo(() => (editExpense ? toFormValues(editExpense) : undefined), [editExpense])
  // Round to cents so float drift never leaks past the 2-dp display.
  const total = Math.round(expenses.reduce((sum, e) => sum + Number(e.amount ?? 0), 0) * 100) / 100

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Receipt className="h-4 w-4 text-muted-foreground" /> {t('Expenses')}
        </CardTitle>
        {canCreate && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> {t('Add Expense')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">{t('Loading…')}</p>
        ) : expenses.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('No expenses recorded. Add costs like RTO fees, repairs, or commission to track net profit.')}
          </p>
        ) : (
          <>
            <div className="divide-y divide-border">
              {expenses.map((e) => (
                <div key={getExpenseId(e)} className="flex items-center justify-between gap-3 py-3 first:pt-0">
                  <div className="min-w-0">
                    <p className="font-medium">{e.label}</p>
                    {e.category && (
                      <Badge variant="outline" className="mt-1">
                        {e.category}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="whitespace-nowrap text-sm font-medium">{formatMoney(e.amount)}</span>
                    {canUpdate && (
                      <Button variant="ghost" size="icon" onClick={() => setEditExpense(e)} aria-label={t('Edit expense')}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {canDelete && (
                      <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(e)} aria-label={t('Delete expense')}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
              <span className="text-muted-foreground">{t('Total expenses')}</span>
              <span className="font-semibold">{formatMoney(total)}</span>
            </div>
          </>
        )}
      </CardContent>

      <ExpenseFormDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title={t('Add Expense')}
        onSubmit={(v) => createMutation.mutateAsync(v)}
        loading={createMutation.isPending}
        submitLabel={t('Add')}
      />

      <ExpenseFormDialog
        open={Boolean(editExpense)}
        onOpenChange={(open) => !open && setEditExpense(null)}
        title={t('Edit Expense')}
        defaultValues={editDefaults}
        onSubmit={(v) => updateMutation.mutateAsync({ id: getExpenseId(editExpense), values: v })}
        loading={updateMutation.isPending}
        submitLabel={t('Save Changes')}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete expense')}
        description={
          deleteTarget?.label
            ? t('Delete "{name}"?', { name: deleteTarget.label })
            : t('Delete "this expense"?')
        }
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(getExpenseId(deleteTarget))}
        loading={deleteMutation.isPending}
      />
    </Card>
  )
}
