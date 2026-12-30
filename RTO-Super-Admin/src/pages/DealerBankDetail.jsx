import { Fragment, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  Ban,
  Car,
  ChevronDown,
  ChevronRight,
  Clock,
  HandCoins,
  Landmark,
  Pencil,
  Phone,
  Power,
  PowerOff,
  ReceiptText,
  User,
  Wallet,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabPanel, AnimatedTabsList } from '@/components/common/AnimatedTabs'
import { DateRangePicker } from '@/components/common/DateRangePicker'
import { EmptyState } from '@/components/common/EmptyState'
import { SearchInput } from '@/components/common/SearchInput'
import { TableContainer } from '@/components/tables/TableContainer'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { BankFormDialog } from '@/components/payments/BankFormDialog'
import { BankSettlementDialog } from '@/components/payments/BankSettlementDialog'
import { FlowAmount } from '@/components/payments/MoneyFlow'
import { LoanStateBadge } from '@/components/payments/PaymentStatusBadge'
import { VoidDialog } from '@/components/payments/VoidDialog'
import { bankService } from '@/services/bankService'
import { useAccess } from '@/hooks/useAccess'
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import {
  BANK_NOT_FOUND,
  METHOD_LABEL,
  formatDay,
  formatMoney,
  invalidatePaymentQueries,
  round2,
} from '@/lib/payments'
import { parseLocalDate, presetRange } from '@/lib/dateRanges'
import { cn, formatDate } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { localDigits, t, tc, tn } from '@/i18n'

/** Retry once, but never a request the server refused (4xx): asking again gives the same answer. */
const retryUnlessRefused = (count, err) => {
  const status = err?.response?.status
  return !(status >= 400 && status < 500) && count < 1
}

const isUnsettled = (loan) => loan.state !== 'SETTLED' && Number(loan.pending ?? 0) > 0

/** Lower-case letters and digits only, so "MH 12-AB 1234" finds "MH12AB1234". */
const compact = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

/** True when a loan's vehicle number, vehicle (make + model) or buyer name contains the search text. */
function loanMatches(loan, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  if ([loan.registrationNumber, loan.vehicle, loan.buyerName].some((f) => String(f ?? '').toLowerCase().includes(q))) {
    return true
  }
  const cq = compact(q)
  return cq.length > 0 && compact(loan.registrationNumber).includes(cq)
}

/** The page opens on this year's loans and payments; the picker changes it. */
const DEFAULT_PRESET = 'thisYear'

/** The day a loan counts on in the date filter: its sale day, or its process day if it was never marked Sold. */
const loanDay = (loan) => loan.soldDate ?? loan.processDate

/**
 * True when `value` (a timestamp, or a 'YYYY-MM-DD' day such as a payment's `paidOn`) falls in `range`.
 * No range (All time) matches everything; a row without a date matches only All time.
 */
function inRange(value, range) {
  if (!range) return true
  if (!value) return false
  const s = String(value)
  const day = /^\d{4}-\d{2}-\d{2}$/.test(s) ? parseLocalDate(s) : new Date(s)
  return day >= range.from && day <= range.to
}

/** Totals over the loans in the date range (the same sums the API gives for all of a bank's loans). */
function statsOf(loans) {
  const sum = (key) => round2(loans.reduce((total, loan) => total + Number(loan[key] ?? 0), 0))
  return {
    loanCount: loans.length,
    pendingCount: loans.filter((loan) => loan.state !== 'SETTLED').length,
    loanAmount: sum('loanAmount'),
    received: sum('received'),
    pending: sum('pending'),
  }
}

/** Tab label with its icon; takes the tab's text colour. */
const TabLabel = ({ icon: Icon, children }) => (
  <span className="inline-flex items-center gap-1.5">
    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
    {children}
  </span>
)

const TABS = [
  { value: 'loans', label: <TabLabel icon={Car}>{t('Loans')}</TabLabel> },
  { value: 'payments', label: <TabLabel icon={ReceiptText}>{t('Bank payments')}</TabLabel> },
]

function StatTile({ icon: Icon, label, value, sub, index, loading }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.06, duration: 0.35 }}>
      <Card className="h-full">
        <CardContent className="flex items-center gap-3 p-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            {loading ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <p className="truncate text-xl font-bold leading-tight" title={String(value)}>
                {value}
              </p>
            )}
            <p className="truncate text-xs text-muted-foreground">{label}</p>
            {sub && !loading && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}

/** A vehicle number linking to that vehicle's Payments tab ("Back" returns to `from`, this bank's tab). */
function VehicleLink({ processId, registrationNumber, from }) {
  if (!processId) return <span className="font-semibold">{registrationNumber || '—'}</span>
  return (
    <Link
      to={`/dealer/processes/${processId}`}
      state={{ tab: 'payments', from }}
      className="whitespace-nowrap font-semibold text-primary hover:underline"
    >
      {registrationNumber || t('Vehicle')}
    </Link>
  )
}

function BankDetailContent() {
  const { bankId } = useParams()
  const queryClient = useQueryClient()
  const { can } = useAccess()
  const canUpdate = can('banks', 'update')
  const canSettle = can('banks', 'settle')
  const canVoid = can('banks', 'void')

  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = searchParams.get('tab')
  const tab = TABS.some((item) => item.value === requestedTab) ? requestedTab : 'loans'
  // The tab lives in the URL so "Back" from a vehicle lands on the same tab.
  const setTab = (value) => setSearchParams({ tab: value }, { replace: true })
  const backHere = `/dealer/banks/${bankId}?tab=${tab}`

  const [range, setRange] = useState(() => presetRange(DEFAULT_PRESET)) // null = All time
  const [search, setSearch] = useState('') // Loans tab filter (client-side)
  const [selected, setSelected] = useState([]) // processIds of unsettled loans
  const [settleLoans, setSettleLoans] = useState(null) // snapshot of the loans being paid, or null
  const [expanded, setExpanded] = useState([]) // settlementIds whose vehicle lines are open
  const [voidTarget, setVoidTarget] = useState(null)
  const [editOpen, setEditOpen] = useState(false)
  const [deactivateOpen, setDeactivateOpen] = useState(false)

  const { data: bank, isPending, isError, error, refetch } = useQuery({
    queryKey: ['dealer-banks', 'detail', bankId],
    queryFn: () => bankService.getById(bankId),
    enabled: Boolean(bankId),
    retry: retryUnlessRefused,
  })

  const loans = useMemo(() => bank?.loans ?? [], [bank])
  const settlements = useMemo(() => bank?.settlements ?? [], [bank])
  // The date range filters loans by sale day and payments by payment day; the tiles follow the loans.
  const rangeLoans = useMemo(() => loans.filter((l) => inRange(loanDay(l), range)), [loans, range])
  const rangeSettlements = useMemo(() => settlements.filter((s) => inRange(s.paidOn, range)), [settlements, range])
  const stats = useMemo(() => statsOf(rangeLoans), [rangeLoans])
  const unsettled = useMemo(() => loans.filter(isUnsettled), [loans])
  // Unpaid loans the range hides, so old money still owed is not missed.
  const outsideUnsettled = useMemo(() => unsettled.filter((l) => !inRange(loanDay(l), range)), [unsettled, range])
  const outsidePending = round2(outsideUnsettled.reduce((sum, l) => sum + Number(l.pending ?? 0), 0))
  const visibleLoans = useMemo(() => rangeLoans.filter((l) => loanMatches(l, search)), [rangeLoans, search])
  const visibleUnsettledIds = useMemo(
    () => visibleLoans.filter(isUnsettled).map((l) => l.processId),
    [visibleLoans]
  )
  // Only loans that are still unsettled stay selected (one may have been paid since it was ticked).
  // A ticked loan stays ticked while a search or the date range hides it, so a payment can be built
  // from several searches.
  const selectedLoans = unsettled.filter((l) => selected.includes(l.processId))
  const selectedPending = round2(selectedLoans.reduce((sum, l) => sum + Number(l.pending ?? 0), 0))
  const hiddenSelected = selectedLoans.filter((l) => !visibleUnsettledIds.includes(l.processId)).length
  // "Select all" acts on the unsettled loans the search and date range show.
  const allVisibleSelected =
    visibleUnsettledIds.length > 0 && visibleUnsettledIds.every((id) => selected.includes(id))

  // Bank writes answer with the fresh bank page; they also move every covered vehicle's payments.
  const applyResult = (result) => {
    if (result?.bankId) queryClient.setQueryData(['dealer-banks', 'detail', bankId], result)
    invalidatePaymentQueries(queryClient)
  }

  const settleMutation = useMutation({
    mutationFn: (payload) => bankService.createSettlement(bankId, payload),
    onSuccess: (result) => {
      applyResult(result)
      toast({ title: t('Bank payment saved'), variant: 'success' })
      setSettleLoans(null)
      setSelected([])
    },
    onError: (err) => toast({ title: t('Could not save bank payment'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const voidMutation = useMutation({
    mutationFn: ({ settlementId, reason }) => bankService.voidSettlement(settlementId, reason),
    onSuccess: (result) => {
      applyResult(result)
      toast({ title: t('Bank payment voided'), variant: 'success' })
      setVoidTarget(null)
    },
    onError: (err) => toast({ title: t('Could not void bank payment'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const updateMutation = useMutation({
    mutationFn: (payload) => bankService.update(bankId, payload),
    onSuccess: (result, payload) => {
      applyResult(result)
      toast({
        title: 'isActive' in payload ? (payload.isActive ? t('Bank activated') : t('Bank deactivated')) : t('Bank updated'),
        variant: 'success',
      })
      setEditOpen(false)
      setDeactivateOpen(false)
    },
    onError: (err) => toast({ title: t('Could not update bank'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const toggleLoan = (processId) =>
    setSelected((prev) => (prev.includes(processId) ? prev.filter((id) => id !== processId) : [...prev, processId]))
  const toggleAll = () =>
    setSelected((prev) =>
      allVisibleSelected
        ? prev.filter((id) => !visibleUnsettledIds.includes(id))
        : [...new Set([...prev, ...visibleUnsettledIds])]
    )
  const toggleExpanded = (settlementId) =>
    setExpanded((prev) => (prev.includes(settlementId) ? prev.filter((id) => id !== settlementId) : [...prev, settlementId]))

  const backButton = (
    <Button variant="ghost" size="sm" className="mb-1 -ml-2 h-7 px-2 text-muted-foreground" asChild>
      <Link to="/dealer/banks">
        <ArrowLeft className="h-4 w-4" /> {t('Banks')}
      </Link>
    </Button>
  )

  // A wrong link or another dealer's bank: nothing on the page can load.
  const notFound =
    isError &&
    (getErrorCode(error) === BANK_NOT_FOUND || getErrorCode(error) === 4220 || error?.response?.status === 404)
  if (notFound) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="py-4">
            <EmptyState title={t('Bank not found')} description={t('This bank is not in your banks list.')} />
          </CardContent>
        </Card>
      </div>
    )
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-bold">{t('Could not load this bank')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        {backButton}
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Landmark className="h-6 w-6 shrink-0 text-primary" />
              {isPending ? (
                <Skeleton className="h-9 w-56" />
              ) : (
                <h1 className="min-w-0 wrap-anywhere text-3xl font-bold">{bank.name}</h1>
              )}
              {bank && !bank.isActive && (
                <Badge variant="secondary" className="normal-case">
                  {t('Inactive')}
                </Badge>
              )}
            </div>
            {bank && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground wrap-anywhere">
                {bank.branch && <span>{bank.branch}</span>}
                {bank.contactName && (
                  <span className="flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" /> {bank.contactName}
                  </span>
                )}
                {bank.contactNumber && (
                  <span className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5" /> {bank.contactNumber}
                  </span>
                )}
              </div>
            )}
            {bank?.note && <p className="mt-1 max-w-2xl wrap-anywhere text-sm text-muted-foreground">{bank.note}</p>}
          </div>
          {bank && canUpdate && (
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil className="h-4 w-4" /> {t('Edit')}
              </Button>
              {bank.isActive ? (
                <Button variant="outline" size="sm" onClick={() => setDeactivateOpen(true)}>
                  <PowerOff className="h-4 w-4" /> {t('Deactivate')}
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => updateMutation.mutate({ isActive: true })}
                  disabled={updateMutation.isPending}
                >
                  <Power className="h-4 w-4" /> {t('Activate')}
                </Button>
              )}
            </div>
          )}
        </div>
      </motion.div>

      {/* Date range: loans by sale date, payments by payment date */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {range
            ? tn('Showing {range} · {from} – {to}', {
                range: <span className="font-medium text-foreground">{range.label}</span>,
                from: formatDate(range.from),
                to: formatDate(range.to),
              })
            : tn('Showing {range}', { range: <span className="font-medium text-foreground">{t('all time')}</span> })}
        </p>
        <DateRangePicker defaultPreset={DEFAULT_PRESET} onChange={setRange} />
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatTile index={0} icon={Car} label={t('Financed vehicles')} value={localDigits(stats.loanCount ?? 0)} loading={isPending} />
        <StatTile index={1} icon={Wallet} label={t('Total loans')} value={formatMoney(stats.loanAmount)} loading={isPending} />
        <StatTile index={2} icon={HandCoins} label={t('Received')} value={formatMoney(stats.received)} loading={isPending} />
        <StatTile
          index={3}
          icon={Clock}
          label={t('Pending')}
          value={formatMoney(stats.pending)}
          sub={
            stats.pendingCount === 1
              ? t('{count} vehicle', { count: 1 })
              : t('{count} vehicles', { count: stats.pendingCount ?? 0 })
          }
          loading={isPending}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <AnimatedTabsList layoutId="bank-detail-tabs" value={tab} tabs={TABS} />

        {/* Loans — the financed vehicles, unsettled first */}
        <AnimatedTabPanel value="loans">
          <Card>
            {isPending ? (
              <CardContent className="pt-6">
                <Skeleton className="h-32 w-full rounded-lg" />
              </CardContent>
            ) : loans.length === 0 ? (
              <CardContent className="py-4">
                <EmptyState
                  title={t('No financed vehicles yet')}
                  description={t("Choose this bank in a vehicle's sale terms (Payments → Edit sale terms → Finance).")}
                />
              </CardContent>
            ) : (
              <>
                <CardHeader className="flex-col gap-3 space-y-0 lg:flex-row lg:items-center lg:justify-between">
                  <SearchInput
                    value={search}
                    onChange={setSearch}
                    placeholder={t('Search by vehicle number, vehicle or buyer name')}
                    className="w-full lg:max-w-md"
                  />
                  {canSettle && unsettled.length > 0 && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
                      <span className="text-sm text-muted-foreground" aria-live="polite">
                        {selectedLoans.length > 0
                          ? hiddenSelected > 0
                            ? t('{count} selected · {amount} pending ({hidden} not shown)', {
                                count: selectedLoans.length,
                                amount: formatMoney(selectedPending),
                                hidden: hiddenSelected,
                              })
                            : t('{count} selected · {amount} pending', {
                                count: selectedLoans.length,
                                amount: formatMoney(selectedPending),
                              })
                          : t('Tick the vehicles this payment covers')}
                      </span>
                      <Button size="sm" disabled={selectedLoans.length === 0} onClick={() => setSettleLoans(selectedLoans)}>
                        <HandCoins className="h-4 w-4" /> {t('Record bank payment')}
                      </Button>
                    </div>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  {range && outsideUnsettled.length > 0 && (
                    <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
                      {outsideUnsettled.length === 1
                        ? t('{count} unpaid loan ({amount}) is outside this date range. Choose All time to see it.', {
                            count: 1,
                            amount: formatMoney(outsidePending),
                          })
                        : t('{count} unpaid loans ({amount}) are outside this date range. Choose All time to see them.', {
                            count: outsideUnsettled.length,
                            amount: formatMoney(outsidePending),
                          })}
                    </p>
                  )}
                  {visibleLoans.length === 0 ? (
                    rangeLoans.length === 0 ? (
                      <EmptyState
                        title={t('No loans in this date range')}
                        description={t('Choose another date range, or All time.')}
                      />
                    ) : (
                      <EmptyState
                        title={t('No matching loans')}
                        description={t('Try a different vehicle number, vehicle or buyer name.')}
                      />
                    )
                  ) : (
                    <TableContainer>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {canSettle && (
                              <TableHead className="w-12">
                                <Checkbox
                                  checked={allVisibleSelected}
                                  onCheckedChange={toggleAll}
                                  disabled={visibleUnsettledIds.length === 0}
                                  aria-label={t('Select all unsettled loans')}
                                />
                              </TableHead>
                            )}
                            <TableHead>{t('Vehicle no.')}</TableHead>
                            <TableHead>{t('Vehicle')}</TableHead>
                            <TableHead>{t('Buyer')}</TableHead>
                            <TableHead>{t('Sale price')}</TableHead>
                            <TableHead>{t('Loan')}</TableHead>
                            <TableHead>{t('Received')}</TableHead>
                            <TableHead>{t('Pending')}</TableHead>
                            <TableHead>{tc('loan', 'State')}</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {visibleLoans.map((loan) => {
                            const open = isUnsettled(loan)
                            const checked = selected.includes(loan.processId) && open
                            return (
                              <TableRow
                                key={loan.processId}
                                data-state={checked ? 'selected' : undefined}
                                className={cn(canSettle && open && 'cursor-pointer')}
                                onClick={canSettle && open ? () => toggleLoan(loan.processId) : undefined}
                              >
                                {canSettle && (
                                  <TableCell onClick={(e) => e.stopPropagation()}>
                                    {open && (
                                      <Checkbox
                                        checked={checked}
                                        onCheckedChange={() => toggleLoan(loan.processId)}
                                        aria-label={
                                          loan.registrationNumber
                                            ? t('Select {vehicle}', { vehicle: loan.registrationNumber })
                                            : t('Select vehicle')
                                        }
                                      />
                                    )}
                                  </TableCell>
                                )}
                                <TableCell onClick={(e) => e.stopPropagation()}>
                                  <VehicleLink processId={loan.processId} registrationNumber={loan.registrationNumber} from={backHere} />
                                  {/* The day the date range filters this loan by */}
                                  {loan.soldDate && (
                                    <p className="whitespace-nowrap text-xs text-muted-foreground">
                                      {t('Sold {date}', { date: formatDate(loan.soldDate) })}
                                    </p>
                                  )}
                                </TableCell>
                                <TableCell>{loan.vehicle || <span className="text-muted-foreground">—</span>}</TableCell>
                                <TableCell>{loan.buyerName || <span className="text-muted-foreground">—</span>}</TableCell>
                                <TableCell className="whitespace-nowrap">
                                  {loan.salePrice != null ? formatMoney(loan.salePrice) : '—'}
                                </TableCell>
                                <TableCell className="whitespace-nowrap">{formatMoney(loan.loanAmount)}</TableCell>
                                <TableCell className="whitespace-nowrap">{formatMoney(loan.received)}</TableCell>
                                <TableCell>
                                  <FlowAmount direction="in" amount={loan.pending} muted={!open} />
                                </TableCell>
                                <TableCell>
                                  <LoanStateBadge state={loan.state} />
                                </TableCell>
                              </TableRow>
                            )
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </CardContent>
              </>
            )}
          </Card>
        </AnimatedTabPanel>

        {/* Bank payments — newest first, voided ones struck through */}
        <AnimatedTabPanel value="payments">
          <Card>
            <CardContent className="pt-6">
              {isPending ? (
                <Skeleton className="h-24 w-full rounded-lg" />
              ) : settlements.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('No payments from this bank yet.')}</p>
              ) : rangeSettlements.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('No bank payments in this date range.')}</p>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-10">
                          <span className="sr-only">{t('Show vehicles')}</span>
                        </TableHead>
                        <TableHead>{t('Date')}</TableHead>
                        <TableHead>{t('Reference')}</TableHead>
                        <TableHead>{t('Method')}</TableHead>
                        <TableHead>{t('Vehicles')}</TableHead>
                        <TableHead>{t('Total')}</TableHead>
                        <TableHead>{t('Note')}</TableHead>
                        {canVoid && <TableHead>{t('Action')}</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rangeSettlements.map((s) => {
                        const isOpen = expanded.includes(s.settlementId)
                        const strike = s.voided && 'text-muted-foreground line-through'
                        const lineCount = s.lines?.length ?? 0
                        return (
                          <Fragment key={s.settlementId}>
                            <TableRow>
                              <TableCell className="p-2">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={() => toggleExpanded(s.settlementId)}
                                  aria-expanded={isOpen}
                                  aria-label={isOpen ? t('Hide vehicles') : t('Show vehicles')}
                                >
                                  {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                </Button>
                              </TableCell>
                              <TableCell className={cn('whitespace-nowrap', strike)}>{formatDay(s.paidOn)}</TableCell>
                              <TableCell className={cn('whitespace-nowrap', strike)}>{s.reference || '—'}</TableCell>
                              <TableCell className={cn('whitespace-nowrap', strike)}>{METHOD_LABEL[s.method] ?? '—'}</TableCell>
                              <TableCell className="whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => toggleExpanded(s.settlementId)}
                                  className={cn('text-primary hover:underline', strike)}
                                >
                                  {lineCount === 1 ? t('{count} vehicle', { count: 1 }) : t('{count} vehicles', { count: lineCount })}
                                </button>
                              </TableCell>
                              <TableCell>
                                <FlowAmount direction="in" amount={s.total} muted={s.voided} strike={s.voided} />
                              </TableCell>
                              <TableCell>
                                <div className="min-w-[8rem] max-w-[16rem] space-y-1">
                                  <p className={cn('wrap-anywhere text-sm', strike)}>{s.note || '—'}</p>
                                  {s.voided && (
                                    <>
                                      <Badge variant="secondary" className="normal-case">
                                        {t('Voided')}
                                      </Badge>
                                      <p className="wrap-anywhere text-xs text-destructive">{t('Reason: {reason}', { reason: s.voidReason || '—' })}</p>
                                    </>
                                  )}
                                </div>
                              </TableCell>
                              {canVoid && (
                                <TableCell>
                                  {s.voided ? (
                                    <span className="text-muted-foreground">—</span>
                                  ) : (
                                    <Button variant="ghost" size="sm" onClick={() => setVoidTarget(s)} aria-label={t('Void bank payment')}>
                                      <Ban className="h-3.5 w-3.5 text-destructive" /> {t('Void')}
                                    </Button>
                                  )}
                                </TableCell>
                              )}
                            </TableRow>
                            {isOpen && (
                              <TableRow className="bg-muted/30 hover:bg-muted/30">
                                <TableCell />
                                <TableCell colSpan={canVoid ? 7 : 6}>
                                  <ul className="space-y-1.5">
                                    {(s.lines ?? []).map((line) => (
                                      <li key={line.paymentId} className="flex flex-wrap items-center justify-between gap-3 text-sm">
                                        <VehicleLink processId={line.processId} registrationNumber={line.registrationNumber} from={backHere} />
                                        <span className={cn('font-medium', strike)}>{formatMoney(line.amount)}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </TableCell>
                              </TableRow>
                            )}
                          </Fragment>
                        )
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </CardContent>
          </Card>
        </AnimatedTabPanel>
      </Tabs>

      <BankSettlementDialog
        open={Boolean(settleLoans)}
        onOpenChange={(open) => !open && setSettleLoans(null)}
        bankName={bank?.name}
        loans={settleLoans ?? []}
        onSubmit={(payload) => settleMutation.mutateAsync(payload)}
        loading={settleMutation.isPending}
      />

      <VoidDialog
        open={Boolean(voidTarget)}
        onOpenChange={(open) => !open && setVoidTarget(null)}
        title={t('Void bank payment of {amount}', { amount: formatMoney(voidTarget?.total) })}
        description={
          voidTarget?.lines?.length === 1
            ? t('Received on {date} for {count} vehicle. All its vehicle lines are voided together; they stay in the history, struck through, and no longer count in the totals.', {
                date: formatDay(voidTarget?.paidOn),
                count: 1,
              })
            : t('Received on {date} for {count} vehicles. All its vehicle lines are voided together; they stay in the history, struck through, and no longer count in the totals.', {
                date: formatDay(voidTarget?.paidOn),
                count: voidTarget?.lines?.length ?? 0,
              })
        }
        confirmLabel={t('Void bank payment')}
        onSubmit={(reason) => voidMutation.mutateAsync({ settlementId: voidTarget.settlementId, reason })}
        loading={voidMutation.isPending}
      />

      {bank && (
        <BankFormDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          bank={bank}
          onSubmit={(payload) => updateMutation.mutateAsync(payload)}
          loading={updateMutation.isPending}
        />
      )}

      <ConfirmModal
        open={deactivateOpen}
        onOpenChange={setDeactivateOpen}
        title={t('Deactivate bank')}
        description={
          bank?.name
            ? t("{name} keeps its loans and payments, but can't be chosen for a new financed sale.", { name: bank.name })
            : t("This bank keeps its loans and payments, but can't be chosen for a new financed sale.")
        }
        confirmLabel={t('Deactivate')}
        onConfirm={() => updateMutation.mutate({ isActive: false })}
        loading={updateMutation.isPending}
      />
    </div>
  )
}

/**
 * One dealer bank (`/dealer/banks/:bankId`): its header, a date range (this year by default: loans by
 * sale date, payments by payment date) and the totals of the loans in it, then two tabs (`?tab=loans|payments`):
 * - Loans — the financed vehicles, searchable by vehicle number, vehicle or buyer; tick the unsettled
 *   ones a payment covers and record ONE bank payment for all of them, fully or partly.
 * - Bank payments — the history of its payments (expand to see the vehicles; void a whole payment
 *   with a reason).
 * The route guard needs the `banks` page; buttons follow their own permission (`update` for edit /
 * deactivate, `settle` for recording a bank payment, `void` for voiding one).
 */
export default function DealerBankDetail() {
  return <BankDetailContent />
}
