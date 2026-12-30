import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, CheckCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { DataTable } from '@/components/tables/DataTable'
import { TaskDetailDialog } from '@/components/vehicle-process/TaskDetailDialog'
import { processTaskService } from '@/services/processTaskService'
import { dealerUserService } from '@/services/dealerUserService'
import { useAccess } from '@/hooks/useAccess'
import { PAGE_SIZE } from '@/lib/pagination'
import { formatDate } from '@/lib/utils'
import { t, localDigits } from '@/i18n'

const HISTORY_PAGE_SIZE = PAGE_SIZE.crud
const ALL = '__all__'

export default function TaskHistory() {
  const { can, loaded: rightsLoaded } = useAccess()
  // Without `view-all` the server returns only the user's own tasks, so the scope controls are hidden.
  const canViewAll = rightsLoaded && can('task-board', 'view-all')

  const [page, setPage] = useState(1)
  const [assignee, setAssignee] = useState(ALL)
  const [mine, setMine] = useState(false)
  const [selectedTask, setSelectedTask] = useState(null)

  // Land employees on their own completed tasks: default "My tasks" ON when the user lacks
  // the task board's `view-all` permission (once the rights have loaded). Applied once so it never fights a manual toggle.
  const defaultScopeApplied = useRef(false)
  useEffect(() => {
    if (defaultScopeApplied.current || !rightsLoaded) return
    defaultScopeApplied.current = true
    setMine(!canViewAll)
  }, [rightsLoaded, canViewAll])

  // `mine` overrides the assignee filter (matches the backend contract).
  const filters = {
    assignUserId: mine || assignee === ALL ? undefined : assignee,
    mine: mine || undefined,
  }

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['task-history', page, HISTORY_PAGE_SIZE, filters],
    queryFn: () => processTaskService.getHistory({ ...filters, page, limit: HISTORY_PAGE_SIZE }),
  })

  const tasks = data?.items ?? []
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1

  const { data: dealerUsers = [] } = useQuery({
    queryKey: ['dealer-users'],
    queryFn: () => dealerUserService.getAll(),
  })

  const users = useMemo(
    () => dealerUsers.map((d) => d.user).filter(Boolean),
    [dealerUsers]
  )

  const changeAssignee = (value) => {
    setAssignee(value)
    setPage(1)
  }

  const changeMine = (value) => {
    setMine(value)
    setPage(1)
  }

  const columns = useMemo(
    () => [
      {
        key: 'taskName',
        label: t('Task'),
        render: (row) => <span className="font-semibold">{row.taskName}</span>,
      },
      { key: 'vehicleRegistrationNumber', label: t('Vehicle') },
      {
        key: 'status',
        label: t('Status'),
        render: (row) => <Badge variant="outline">{row.status || '—'}</Badge>,
      },
      {
        key: 'assignUserName',
        label: t('Assignee'),
        render: (row) => row.assignUserName || '—',
      },
      {
        key: 'completedAt',
        label: t('Completed'),
        render: (row) => (row.completedAt ? formatDate(row.completedAt) : '—'),
      },
    ],
    []
  )

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"
      >
        <div>
          <h1 className="text-3xl font-bold">{t('Task History')}</h1>
          <p className="text-muted-foreground mt-1">{t('Completed tasks across all your vehicle processes')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canViewAll && (
            <>
              <Select value={assignee} onValueChange={changeAssignee} disabled={mine}>
                <SelectTrigger className="w-48">
                  <SelectValue placeholder={t('All assignees')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('All assignees')}</SelectItem>
                  {users.map((u) => (
                    <SelectItem key={u.userId} value={u.userId}>
                      {u.userName || u.emailId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <Switch checked={mine} onCheckedChange={changeMine} aria-label={t('My tasks')} />
                {t('My tasks')}
              </label>
            </>
          )}

          <Button variant="outline" asChild>
            <Link to="/dealer/board">
              <ArrowLeft className="mr-2 h-4 w-4" /> {t('Task Board')}
            </Link>
          </Button>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="flex items-center gap-4 p-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl gradient-bg">
              <CheckCheck className="h-6 w-6 text-white" />
            </div>
            <div>
              <p className="text-2xl font-bold">{localDigits(total)}</p>
              <p className="text-sm text-muted-foreground">{t('Completed Tasks')}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <DataTable
        mode="server"
        columns={columns}
        data={tasks}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={HISTORY_PAGE_SIZE}
        onPageChange={setPage}
        isLoading={isLoading}
        isFetching={isFetching}
        itemLabel={t('tasks')}
        emptyTitle={t('No completed tasks')}
        emptyDescription={t('Completed tasks will appear here once your team marks tasks done.')}
        showExport={false}
        selectable={false}
        onRowClick={setSelectedTask}
        getRowId={(row) => row.processTaskId}
      />

      <TaskDetailDialog
        open={!!selectedTask}
        onOpenChange={(open) => !open && setSelectedTask(null)}
        task={selectedTask}
        users={users}
        onSelectTask={setSelectedTask}
      />
    </div>
  )
}
