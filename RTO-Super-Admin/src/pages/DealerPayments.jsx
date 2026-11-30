import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowDown, ArrowUp, ExternalLink, HandCoins, Wallet } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { AnimatedTabPanel, AnimatedTabsList } from '@/components/common/AnimatedTabs'
import { SearchInput } from '@/components/common/SearchInput'
import { DataTable } from '@/components/tables/DataTable'
import { PaymentOverviewCards } from '@/components/payments/PaymentOverviewCards'
import { PaymentsAccessGate } from '@/components/payments/PaymentsAccessGate'
import { PaymentStatusBadge } from '@/components/payments/PaymentStatusBadge'
import { FlowAmount } from '@/components/payments/MoneyFlow'
import { PaymentFormDialog } from '@/components/payments/PaymentFormDialog'
import { PaymentsPanel } from '@/components/vehicle-process/PaymentsPanel'
import { paymentService } from '@/services/paymentService'
import { bankService, getBankId } from '@/services/bankService'
import { useCapabilities } from '@/hooks/useCapabilities'
import { useDebounce } from '@/hooks/useDebounce'
import { toast } from '@/hooks/use-toast'
import { getErrorMessage } from '@/lib/authErrors'
import { PAGE_SIZE } from '@/lib/pagination'
import { formatDay, formatMoney, invalidatePaymentQueries, partyFlow } from '@/lib/payments'
import { cn } from '@/lib/utils'
import { t, tn } from '@/i18n'

const LIST_PAGE_SIZE = PAGE_SIZE.crud
/** The backend accepts at most this many characters of search text. */
const SEARCH_MAX = 100
const ALL_BANKS = '__all__'

/** Tab label with the direction arrow (↑ money I pay, ↓ money I receive); takes the tab's text colour. */
const TabLabel = ({ up, children }) => {
  const Icon = up ? ArrowUp : ArrowDown
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {children}
    </span>
  )
}

const TABS = [
  { value: 'sellers', party: 'SELLER', label: <TabLabel up>{t('I have to pay')}</TabLabel> },
  { value: 'buyers', party: 'BUYER', label: <TabLabel>{t('Buyers have to pay')}</TabLabel> },
  { value: 'banks', party: 'BANK', label: <TabLabel>{t('Banks have to pay')}</TabLabel> },
]

const Dash = () => <span className="text-muted-foreground">—</span>

/** The row's "record a payment" button name, per list (the same words as on the vehicle's Payments tab). */
const RECORD_LABEL = { SELLER: t('Pay seller'), BUYER: t('Receive from buyer'), BANK: t('Receive from bank') }
const MANAGE_LABEL = t('Manage payments')

const vehiclesText = (n) => (n === 1 ? t('{count} vehicle', { count: n }) : t('{count} vehicles', { count: n }))

/**
 * Column set of one pending list. The last column holds the row's actions: record a payment (with
 * `payments.manage`) and open the vehicle's full payments in a dialog. Both stop the row click, so
 * they never open the vehicle page.
 */
function buildColumns(party, { canManage, onRecord, onManage }) {
  const recordLabel = RECORD_LABEL[party]

  const person = {
    key: 'personName',
    label: party === 'SELLER' ? t('Seller') : t('Buyer'),
    render: (row) =>
      row.personName || row.mobileNumber ? (
        <div className="min-w-[8rem]">
          <p className="font-medium">{row.personName || '—'}</p>
          {row.mobileNumber && <p className="text-xs text-muted-foreground">{row.mobileNumber}</p>}
        </div>
      ) : (
        <Dash />
      ),
  }
  const money = (key, label, className) => ({
    key,
    label,
    render: (row) => <span className={className ?? 'whitespace-nowrap'}>{formatMoney(row[key])}</span>,
  })

  return [
    {
      key: 'registrationNumber',
      label: t('Vehicle no.'),
      render: (row) => <span className="whitespace-nowrap font-semibold">{row.registrationNumber || '—'}</span>,
    },
    { key: 'vehicle', label: t('Vehicle'), render: (row) => row.vehicle || <Dash /> },
    person,
    ...(party === 'BANK'
      ? [
          {
            key: 'bank',
            label: t('Bank'),
            render: (row) =>
              row.bank ? (
                <Link
                  to={`/dealer/banks/${row.bank.bankId}`}
                  onClick={(e) => e.stopPropagation()}
                  className="whitespace-nowrap font-medium text-primary hover:underline"
                >
                  {row.bank.name}
                </Link>
              ) : (
                <Dash />
              ),
          },
        ]
      : []),
    money('agreed', party === 'SELLER' ? t('Agreed') : party === 'BUYER' ? t('Buyer pays') : t('Loan')),
    money('paid', party === 'SELLER' ? t('Paid') : t('Received')),
    {
      key: 'pending',
      label: t('Pending'),
      // Red ↑ = I pay it, green ↓ = I receive it (an overdue buyer also gets the Overdue badge).
      render: (row) => <FlowAmount direction={partyFlow(party)} amount={row.pending} />,
    },
    ...(party === 'BUYER'
      ? [
          {
            key: 'dueDate',
            label: t('Due date'),
            render: (row) =>
              row.dueDate ? (
                <div className="flex flex-col items-start gap-1">
                  <span className="whitespace-nowrap">{formatDay(row.dueDate)}</span>
                  {row.overdue && <PaymentStatusBadge status="OVERDUE" />}
                </div>
              ) : (
                <Dash />
              ),
          },
        ]
      : []),
    ...(party === 'SELLER'
      ? [
          {
            key: 'note',
            label: t('Reason'),
            render: (row) =>
              row.note ? (
                <p className="line-clamp-2 max-w-[16rem] wrap-anywhere text-sm" title={row.note}>
                  {row.note}
                </p>
              ) : (
                <Dash />
              ),
          },
        ]
      : []),
    {
      key: 'actions',
      label: t('Actions'),
      render: (row) => (
        <div className="flex items-center gap-1">
          {canManage && Number(row.pending ?? 0) > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={recordLabel}
              title={recordLabel}
              onClick={(e) => {
                e.stopPropagation()
                onRecord(row)
              }}
            >
              {/* Red = I pay (seller), green = I receive (buyer, bank) — the MoneyFlow colours. */}
              <HandCoins className={cn('h-4 w-4', partyFlow(party) === 'out' ? 'text-destructive' : 'text-success')} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            aria-label={MANAGE_LABEL}
            title={MANAGE_LABEL}
            onClick={(e) => {
              e.stopPropagation()
              onManage(row)
            }}
          >
            <Wallet className="h-4 w-4 text-primary" />
          </Button>
        </div>
      ),
    },
  ]
}

const EMPTY = {
  SELLER: { title: t('Nothing to pay'), description: t('You have paid every seller in full.') },
  BUYER: { title: t('No money pending from buyers'), description: t('Every buyer has paid in full.') },
  BANK: { title: t('No money pending from banks'), description: t('Every bank loan has been paid.') },
}

/** One paged pending list (sellers / buyers / banks) with its search, filters and totals. */
function PendingList({ party, tabValue }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { can } = useCapabilities()
  const canManage = can('payments.manage')
  const [page, setPage] = useState(1)
  // One dialog of each kind per list; they hold a snapshot of the row they were opened from, so they
  // stay open even when a payment moves that row off the list.
  const [payRow, setPayRow] = useState(null)
  const [manageRow, setManageRow] = useState(null)
  const [searchInput, setSearchInput] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [bankId, setBankId] = useState(ALL_BANKS)
  // Cut to the server's limit; drop half of a character pair (an emoji) left at the cut.
  const search = useDebounce(searchInput.trim().slice(0, SEARCH_MAX).replace(/[\uD800-\uDBFF]$/, ''), 300)

  // Inactive banks can still have loans pending, so the filter lists them too.
  const { data: banks = [] } = useQuery({
    queryKey: ['dealer-banks', 'list', true],
    queryFn: () => bankService.getAll({ includeInactive: true }),
    enabled: party === 'BANK',
  })

  const bankFilter = party === 'BANK' && bankId !== ALL_BANKS ? bankId : undefined
  const overdueFilter = party === 'BUYER' && overdueOnly
  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['payments-pending', party, page, LIST_PAGE_SIZE, search, bankFilter ?? null, overdueFilter],
    queryFn: () =>
      paymentService.getPending({
        party,
        page,
        limit: LIST_PAGE_SIZE,
        search,
        bankId: bankFilter,
        overdueOnly: overdueFilter,
      }),
  })

  const rows = useMemo(() => data?.rows ?? [], [data])
  const totals = data?.totals
  // Rows can leave the list while it is open (paid elsewhere): never sit on a page that is gone.
  const lastPage = data?.totalPages ?? 1
  if (data && !isFetching && page > lastPage) setPage(lastPage)

  const columns = useMemo(
    () => buildColumns(party, { canManage, onRecord: setPayRow, onManage: setManageRow }),
    [party, canManage]
  )
  const filtered = Boolean(search) || Boolean(bankFilter) || overdueFilter

  // Opening a vehicle lands on its Payments tab; "Back" returns to this list.
  const vehicleState = { tab: 'payments', from: `/dealer/payments?tab=${tabValue}` }
  const openProcess = (row) => {
    if (!row.processId) return
    navigate(`/dealer/processes/${row.processId}`, { state: vehicleState })
  }

  // Same write as the vehicle's Payments tab: the answer is that vehicle's fresh payments, then every
  // list, total and badge the payment moves is refreshed (this row may leave the list).
  const paymentMutation = useMutation({
    mutationFn: ({ processId, ...values }) => paymentService.create({ processId, party, ...values }),
    onSuccess: (result, { processId }) => {
      if (result?.summary) queryClient.setQueryData(['process-payments', processId], result)
      invalidatePaymentQueries(queryClient, processId)
      toast({ title: t('Payment saved'), variant: 'success' })
      setPayRow(null)
    },
    onError: (err) => toast({ title: t('Could not save payment'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const rowSubtitle = (row) => [row?.vehicle, row?.personName].filter(Boolean).join(' · ')

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <SearchInput
          value={searchInput}
          onChange={(v) => {
            setSearchInput(v)
            setPage(1)
          }}
          placeholder={party === 'SELLER' ? t('Search by vehicle number, seller name or mobile') : t('Search by vehicle number, buyer name or mobile')}
          className="w-full sm:flex-1"
        />
        {party === 'BUYER' && (
          <div className="flex items-center gap-2">
            <Switch
              id="overdue-only"
              checked={overdueOnly}
              onCheckedChange={(v) => {
                setOverdueOnly(v)
                setPage(1)
              }}
            />
            <Label htmlFor="overdue-only" className="cursor-pointer whitespace-nowrap">
              {t('Overdue only')}
            </Label>
          </div>
        )}
        {party === 'BANK' && (
          <Select
            value={bankId}
            onValueChange={(v) => {
              setBankId(v)
              setPage(1)
            }}
          >
            <SelectTrigger className="w-full sm:w-56" aria-label={t('Filter by bank')}>
              <SelectValue placeholder={t('All banks')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_BANKS}>{t('All banks')}</SelectItem>
              {banks.map((b) => (
                <SelectItem key={getBankId(b)} value={getBankId(b)}>
                  {b.isActive === false ? t('{bank} (inactive)', { bank: b.name }) : b.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {totals && totals.count > 0 && (
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {tn('{vehicles} · {amount} pending', {
            vehicles: <span className="font-medium text-foreground">{vehiclesText(totals.count)}</span>,
            amount: <FlowAmount direction={partyFlow(party)} amount={totals.amount} />,
          })}
          {party === 'BUYER' && totals.overdueCount > 0 && (
            <span className="font-medium text-destructive">
              {' '}
              · {t('{count} overdue ({amount})', { count: totals.overdueCount, amount: formatMoney(totals.overdueAmount) })}
            </span>
          )}
        </p>
      )}

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-bold">{t('Could not load this list')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <DataTable
          mode="server"
          columns={columns}
          data={rows}
          page={page}
          totalPages={data?.totalPages ?? 1}
          total={data?.total ?? 0}
          pageSize={LIST_PAGE_SIZE}
          onPageChange={setPage}
          isLoading={isLoading}
          isFetching={isFetching}
          itemLabel={t('vehicles')}
          emptyTitle={filtered ? t('No matching vehicles') : EMPTY[party].title}
          emptyDescription={filtered ? t('Try a different search or filter.') : EMPTY[party].description}
          showExport={false}
          selectable={false}
          onRowClick={openProcess}
          getRowId={(row) => row.processId}
        />
      )}

      <PaymentFormDialog
        open={Boolean(payRow)}
        onOpenChange={(open) => !open && setPayRow(null)}
        party={party}
        pending={payRow ? payRow.pending : null}
        bankName={payRow?.bank?.name}
        vehicleLabel={payRow ? [payRow.registrationNumber, rowSubtitle(payRow)].filter(Boolean).join(' · ') : undefined}
        onSubmit={(values) => paymentMutation.mutateAsync({ processId: payRow.processId, ...values })}
        loading={paymentMutation.isPending}
      />

      {/* The vehicle's whole Payments tab: pay, receive, void and edit the deal without leaving the
          list. Its own dialogs open on top of this one. */}
      <Dialog open={Boolean(manageRow)} onOpenChange={(open) => !open && setManageRow(null)}>
        <DialogContent className="flex max-h-[90dvh] w-[calc(100%-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 border-b border-border pb-4 pl-4 pr-12 pt-5 text-left sm:pl-6 sm:pt-6">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <DialogTitle className="wrap-anywhere">{manageRow?.registrationNumber || t('Vehicle')}</DialogTitle>
              {manageRow?.processId && (
                <Link
                  to={`/dealer/processes/${manageRow.processId}`}
                  state={vehicleState}
                  onClick={() => setManageRow(null)}
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> {t('Open vehicle page')}
                </Link>
              )}
            </div>
            <DialogDescription className="wrap-anywhere">
              {rowSubtitle(manageRow) ? `${rowSubtitle(manageRow)} · ` : ''}
              {t('Pay, receive, void payments or edit the deal.')}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto bg-background p-4 sm:p-6">
            {manageRow?.processId && <PaymentsPanel processId={manageRow.processId} />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function PaymentsContent() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = searchParams.get('tab')
  const tab = TABS.some((item) => item.value === requested) ? requested : 'sellers'
  // The tab lives in the URL so "Back" from a vehicle lands on the same list.
  const setTab = (value) => setSearchParams({ tab: value }, { replace: true })

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />
          <h1 className="text-3xl font-bold">{t('Payments')}</h1>
        </div>
        <p className="mt-1 text-muted-foreground">
          {t('Money you still have to pay sellers, and money buyers and banks still have to pay you.')}
        </p>
      </motion.div>

      <PaymentOverviewCards activeTab={tab} onSelect={setTab} />

      <Tabs value={tab} onValueChange={setTab}>
        <AnimatedTabsList layoutId="payments-tabs" value={tab} tabs={TABS} />
        {TABS.map((item) => (
          <AnimatedTabPanel key={item.value} value={item.value}>
            <PendingList party={item.party} tabValue={item.value} />
          </AnimatedTabPanel>
        ))}
      </Tabs>
    </div>
  )
}

/**
 * Dealer Payments (`/dealer/payments`): the three dealer-wide totals and three pending lists — what
 * I have to pay sellers, what buyers have to pay (overdue first) and what banks have to pay. A row
 * opens that vehicle on its Payments tab; its Actions record a payment (`payments.manage`) or open the
 * vehicle's full payments in a dialog. Needs `payments.view`.
 */
export default function DealerPayments() {
  return (
    <PaymentsAccessGate>
      <PaymentsContent />
    </PaymentsAccessGate>
  )
}
