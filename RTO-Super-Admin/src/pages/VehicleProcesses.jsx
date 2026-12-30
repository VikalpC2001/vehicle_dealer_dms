import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { Plus, Eye } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DataTable } from '@/components/tables/DataTable'
import { SearchInput } from '@/components/common/SearchInput'
import { TagChip } from '@/components/vehicle-process/TagChip'
import { useDebounce } from '@/hooks/useDebounce'
import { useAccess } from '@/hooks/useAccess'
import { vehicleProcessService, getProcessId } from '@/services/vehicleProcessService'
import { dealerTagService } from '@/services/dealerTagService'
import { PROCESS_STATUSES, PROCESS_STATUS_LABEL, PROCESS_STATUS_COLOUR } from '@/lib/processStatus'
import { VehicleAvatar } from '@/components/vehicle-process/VehicleAvatar'
import { PaymentStatusBadge } from '@/components/payments/PaymentStatusBadge'
import { PAGE_SIZE } from '@/lib/pagination'
import { formatDate } from '@/lib/utils'
import { localDigits, t } from '@/i18n'

const PROCESS_PAGE_SIZE = PAGE_SIZE.crud
const ALL_TAGS = '__all__'
const STATUS_ALL = 'ALL'
// Vehicle-list status tabs: All · Open (no status) · Sold · Complete · Scrap.
const STATUS_TABS = [
  { value: STATUS_ALL, label: t('All') },
  { value: 'OPEN', label: t('Open') },
  ...PROCESS_STATUSES.map((s) => ({ value: s.value, label: s.label })),
]

function tagIdOf(tag) {
  return tag?.tagId ?? tag?.id
}

function registrationOf(row) {
  return row?.vehicle?.registrationNumber ?? row?.registrationNumber ?? '—'
}

export default function VehicleProcesses() {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [tagFilter, setTagFilter] = useState(ALL_TAGS)
  const [statusFilter, setStatusFilter] = useState(STATUS_ALL)
  const [searchInput, setSearchInput] = useState('')
  const search = useDebounce(searchInput.trim(), 300)
  // "New Process" needs `create`; opening a row needs `view` (the list itself needs `list`).
  const { can } = useAccess()
  const canCreate = can('vehicles', 'create')
  const canOpen = can('vehicles', 'view')

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ['vehicle-processes', page, PROCESS_PAGE_SIZE, search, tagFilter, statusFilter],
    queryFn: () =>
      vehicleProcessService.getAll({
        page,
        limit: PROCESS_PAGE_SIZE,
        search,
        tagId: tagFilter === ALL_TAGS ? undefined : tagFilter,
        status: statusFilter === STATUS_ALL ? undefined : statusFilter,
      }),
  })

  const { data: tags = [] } = useQuery({
    queryKey: ['dealer-tags'],
    queryFn: () => dealerTagService.getAll(),
  })

  const processes = useMemo(() => data?.processes ?? [], [data])
  const total = data?.total ?? 0
  const totalPages = data?.totalPages ?? 1
  // The API adds `paymentStatus` only for users who may see payments: no field → no column.
  const hasPaymentStatus = processes.some((row) => row.paymentStatus !== undefined)

  const openDetail = (row) => {
    const id = getProcessId(row)
    if (id) navigate(`/dealer/processes/${id}`)
  }

  const columns = useMemo(
    () => [
      {
        key: 'registrationNumber',
        label: t('Vehicle Number'),
        render: (row) => (
          <div className="flex items-center gap-2.5">
            <VehicleAvatar photoUrl={row.starredPhotoUrl} className="h-12 w-12" />
            <span className="font-semibold">{registrationOf(row)}</span>
          </div>
        ),
      },
      {
        key: 'model',
        label: t('Model'),
        render: (row) => row.vehicle?.model || <span className="text-muted-foreground">—</span>,
      },
      {
        key: 'manufactureYear',
        label: t('Mfg. Year'),
        render: (row) => (row.vehicle?.manufactureYear && localDigits(row.vehicle.manufactureYear)) || <span className="text-muted-foreground">—</span>,
      },
      {
        key: 'tags',
        label: t('Tags'),
        render: (row) => {
          const rowTags = row.tags ?? []
          if (rowTags.length === 0) return <span className="text-muted-foreground">—</span>
          return (
            <div className="flex flex-wrap gap-1">
              {rowTags.map((tag) => (
                <TagChip key={tagIdOf(tag)} name={tag.tagName} colour={tag.colour} />
              ))}
            </div>
          )
        },
      },
      {
        key: 'status',
        label: t('Status'),
        render: (row) =>
          row.status ? (
            <span className="inline-flex items-center gap-1.5 text-sm">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: PROCESS_STATUS_COLOUR[row.status] }}
              />
              {PROCESS_STATUS_LABEL[row.status] ?? row.status}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{t('Open')}</span>
          ),
      },
      ...(hasPaymentStatus
        ? [
            {
              key: 'paymentStatus',
              label: t('Payment'),
              render: (row) =>
                row.paymentStatus && row.paymentStatus !== 'NONE' ? (
                  <PaymentStatusBadge status={row.paymentStatus} />
                ) : (
                  <span className="text-muted-foreground">—</span>
                ),
            },
          ]
        : []),
      {
        key: 'processDate',
        label: t('Process Date'),
        render: (row) => (row.processDate ? formatDate(row.processDate) : '—'),
      },
      ...(canOpen
        ? [
            {
              label: t('Action'),
              render: (row) => (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation()
                    openDetail(row)
                  }}
                  aria-label={t('View process')}
                >
                  <Eye className="h-4 w-4" />
                </Button>
              ),
            },
          ]
        : []),
    ],
    [hasPaymentStatus, canOpen]
  )

  return (
    <div className="space-y-6">
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between"
      >
        <div>
          <h1 className="text-3xl font-bold">{t('Vehicle Processes')}</h1>
          <p className="text-muted-foreground mt-1">{t('Manage your vehicle buy/sell records and RTO processes')}</p>
        </div>
        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => navigate('/dealer/processes/new')}>
              <Plus className="mr-2 h-4 w-4" /> {t('New Process')}
            </Button>
          </div>
        )}
      </motion.div>

      <Tabs
        value={statusFilter}
        onValueChange={(v) => {
          setStatusFilter(v)
          setPage(1)
        }}
      >
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          {STATUS_TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value}>
              {tab.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {/* Search + filter toolbar, sitting directly above the table. */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
        <SearchInput
          value={searchInput}
          onChange={(v) => {
            setSearchInput(v)
            setPage(1)
          }}
          placeholder={t('Search by vehicle number or name')}
          className="w-full sm:flex-1"
        />
        <Select
          value={tagFilter}
          onValueChange={(v) => {
            setTagFilter(v)
            setPage(1)
          }}
        >
          <SelectTrigger className="w-full sm:w-48">
            <SelectValue placeholder={t('All tags')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TAGS}>{t('All tags')}</SelectItem>
            {tags.map((tag) => (
              <SelectItem key={tagIdOf(tag)} value={tagIdOf(tag)}>{tag.tagName}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <DataTable
        mode="server"
        columns={columns}
        data={processes}
        page={page}
        totalPages={totalPages}
        total={total}
        pageSize={PROCESS_PAGE_SIZE}
        onPageChange={setPage}
        isLoading={isLoading}
        isFetching={isFetching}
        itemLabel="processes"
        emptyTitle={
          search
            ? t('No matching processes')
            : statusFilter !== STATUS_ALL
              ? t('No processes with this status')
              : tagFilter !== ALL_TAGS
                ? t('No processes with this tag')
                : t('No vehicle processes yet')
        }
        emptyDescription={
          search
            ? t('No processes match your search. Try a different vehicle number or name.')
            : statusFilter !== STATUS_ALL
              ? t('No processes in this status. Try another tab.')
              : tagFilter !== ALL_TAGS
                ? t('No processes carry this tag yet. Try another tag or clear the filter.')
                : t('Create your first process to start tracking a vehicle.')
        }
        showExport={false}
        selectable={false}
        onRowClick={canOpen ? openDetail : undefined}
        getRowId={getProcessId}
      />
    </div>
  )
}
