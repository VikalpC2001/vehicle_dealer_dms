import { useState, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Edit, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { StateFormDialog } from '@/components/locations/StateFormDialog'
import { DataTable } from '@/components/tables/DataTable'
import { TableToolbar, TableToolbarActions } from '@/components/tables/TableToolbar'
import { stateService, getStateId } from '@/services/stateService'
import { getErrorMessage } from '@/lib/authErrors'
import { PAGE_SIZE } from '@/lib/pagination'
import { toast } from '@/hooks/use-toast'
import { t, localDigits } from '@/i18n'

const STATE_PAGE_SIZE = PAGE_SIZE.location

export function StatesTab() {
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const [editState, setEditState] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const queryClient = useQueryClient()

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['states', page, STATE_PAGE_SIZE],
    queryFn: () => stateService.getAll({ page, limit: STATE_PAGE_SIZE }),
  })

  const states = data?.items ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1

  const createMutation = useMutation({
    mutationFn: stateService.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['states'] })
      queryClient.invalidateQueries({ queryKey: ['states-ddl'] })
      toast({ title: t('State added'), description: t('New state created successfully.'), variant: 'success' })
      setFormOpen(false)
    },
    onError: (err) => toast({ title: t('Failed to add state'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }) => stateService.update(id, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['states'] })
      queryClient.invalidateQueries({ queryKey: ['states-ddl'] })
      toast({ title: t('State updated'), description: t('State saved successfully.'), variant: 'success' })
      setEditState(null)
    },
    onError: (err) => toast({ title: t('Failed to update state'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: stateService.delete,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['states'] })
      queryClient.invalidateQueries({ queryKey: ['states-ddl'] })
      queryClient.invalidateQueries({ queryKey: ['cities'] })
      toast({ title: t('State deleted'), description: t('State has been removed.'), variant: 'success' })
      setDeleteTarget(null)
      if (states.length === 1 && page > 1) setPage((current) => current - 1)
    },
    onError: (err) => toast({ title: t('Failed to delete state'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const columns = useMemo(
    () => [
      {
        label: '#',
        render: (_row, index) => (
          <span className="text-muted-foreground">{localDigits((page - 1) * STATE_PAGE_SIZE + index + 1)}</span>
        ),
      },
      {
        key: 'stateName',
        label: t('State Name'),
        render: (row) => <span className="font-semibold">{row.stateName}</span>,
      },
      {
        label: t('Actions'),
        render: (row) => (
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => setEditState(row)} aria-label={t('Edit state')}>
              <Edit className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleteTarget(row)} aria-label={t('Delete state')}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        ),
      },
    ],
    [page]
  )

  return (
    <div className="space-y-4">
      <TableToolbar>
        <div />
        <TableToolbarActions>
          <Button onClick={() => setFormOpen(true)}>
            <Plus className="mr-2 h-4 w-4" /> {t('Add State')}
          </Button>
        </TableToolbarActions>
      </TableToolbar>

      <DataTable
        mode="server"
        columns={columns}
        data={states}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={STATE_PAGE_SIZE}
        onPageChange={setPage}
        isLoading={isLoading}
        isFetching={isFetching}
        itemLabel={t('states')}
        emptyTitle={t('No states found')}
        emptyDescription={t('Add your first state to get started.')}
        showExport={false}
        selectable={false}
        getRowId={getStateId}
      />

      <StateFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        title={t('Add State')}
        description={t('Enter the name of the new state.')}
        onSubmit={(values) => createMutation.mutateAsync(values)}
        loading={createMutation.isPending}
        submitLabel={t('Add State')}
      />

      <StateFormDialog
        open={!!editState}
        onOpenChange={(open) => !open && setEditState(null)}
        title={t('Edit State')}
        description={t('Update state name for {name}.', { name: editState?.stateName ?? t('state') })}
        defaultValues={{ stateName: editState?.stateName }}
        onSubmit={(values) => updateMutation.mutateAsync({ id: getStateId(editState), payload: values })}
        loading={updateMutation.isPending}
        submitLabel={t('Save Changes')}
      />

      <ConfirmModal
        open={!!deleteTarget}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete State')}
        description={t('Delete {name}? Cities linked to this state may be affected.', { name: deleteTarget?.stateName })}
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(getStateId(deleteTarget))}
        loading={deleteMutation.isPending}
      />
    </div>
  )
}
