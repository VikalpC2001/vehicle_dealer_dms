import type { ApprovalStatus } from '@prisma/client';
import * as statsRepository from '../repositories/platform-stats.repository';
import type { FirmStatsRow } from '../repositories/platform-stats.repository';

/** How many calendar months the dashboard charts cover (this month included). */
const CHART_MONTHS = 12;
/** How many of the newest sign-ups the dashboard lists. */
const RECENT_REGISTRATIONS = 6;

/** Counts for one kind of firm (dealers or agents). `total` = approved firms. */
export interface FirmStatsDto {
  total: number;
  active: number;
  paused: number;
  subscribed: number;
  pending: number;
  rejected: number;
  /** Approved firms created this calendar month / last calendar month. */
  newThisMonth: number;
  newLastMonth: number;
}

/** Platform-wide vehicle-process counts (processes in the Bin are left out). */
export interface ProcessStatsDto {
  total: number;
  open: number;
  sold: number;
  complete: number;
  scrap: number;
  thisMonth: number;
  lastMonth: number;
}

/** One chart month. `dealers`/`agents` = new sign-ups that month; `total*` = approved at month end. */
export interface StatsMonthDto {
  month: string;
  dealers: number;
  agents: number;
  processes: number;
  totalDealers: number;
  totalAgents: number;
}

/** A recent dealer/agent sign-up (or admin-created firm). */
export interface RecentRegistrationDto {
  kind: 'dealer' | 'agent';
  id: string;
  firmName: string;
  name: string;
  city: string | null;
  approvalStatus: ApprovalStatus;
  createdAt: Date;
}

/** Everything the super-admin dashboard shows. */
export interface PlatformStatsDto {
  dealers: FirmStatsDto;
  agents: FirmStatsDto;
  processes: ProcessStatsDto;
  months: StatsMonthDto[];
  recentRegistrations: RecentRegistrationDto[];
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** `YYYY-MM` of a date in the server's local time zone. */
function monthKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/** The server's IANA time zone (production runs with `TZ=Asia/Kolkata`); falls back to UTC. */
function serverTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

/** Counts one firm list. `thisMonth`/`lastMonth` are `YYYY-MM` keys. */
function summarizeFirms(rows: FirmStatsRow[], thisMonth: string, lastMonth: string): FirmStatsDto {
  const stats: FirmStatsDto = {
    total: 0,
    active: 0,
    paused: 0,
    subscribed: 0,
    pending: 0,
    rejected: 0,
    newThisMonth: 0,
    newLastMonth: 0,
  };
  for (const row of rows) {
    if (row.approvalStatus === 'PENDING') {
      stats.pending += 1;
    } else if (row.approvalStatus === 'REJECTED') {
      stats.rejected += 1;
    } else {
      stats.total += 1;
      if (row.isActive) stats.active += 1;
      else stats.paused += 1;
      if (row.isSubscribe) stats.subscribed += 1;
      const month = monthKey(row.createdAt);
      if (month === thisMonth) stats.newThisMonth += 1;
      else if (month === lastMonth) stats.newLastMonth += 1;
    }
  }
  return stats;
}

/** New sign-ups per month (any approval state) for one firm list. */
function countByMonth(rows: FirmStatsRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const month = monthKey(row.createdAt);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return counts;
}

/** Approved firms created before `end` (the running total shown by the growth charts). */
function approvedBefore(rows: FirmStatsRow[], end: Date): number {
  let count = 0;
  for (const row of rows) {
    if (row.approvalStatus === 'APPROVED' && row.createdAt < end) count += 1;
  }
  return count;
}

/**
 * Builds the super-admin dashboard numbers from live data: dealer and agent totals (approved,
 * active, paused, subscribed, pending and rejected requests), vehicle processes by status, the last
 * {@link CHART_MONTHS} months of sign-ups / growth / new processes, and the newest sign-ups.
 *
 * Months are calendar months in the server's time zone. A firm counts in the month it was created
 * (the approval date is not stored).
 */
export async function getPlatformStats(): Promise<PlatformStatsDto> {
  const now = new Date();
  const firstMonth = new Date(now.getFullYear(), now.getMonth() - (CHART_MONTHS - 1), 1);
  const thisMonth = monthKey(now);
  const lastMonth = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1));

  const [dealerRows, agentRows, statusCounts, processMonths] = await Promise.all([
    statsRepository.listDealerStatsRows(),
    statsRepository.listAgentStatsRows(),
    statsRepository.countProcessesByStatus(),
    statsRepository.countProcessesByMonth(firstMonth, serverTimeZone()),
  ]);

  const dealerMonths = countByMonth(dealerRows);
  const agentMonths = countByMonth(agentRows);
  const processByMonth = new Map(processMonths.map((row) => [row.month, row.count]));

  const months: StatsMonthDto[] = [];
  for (let i = 0; i < CHART_MONTHS; i += 1) {
    const start = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + i, 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    const key = monthKey(start);
    months.push({
      month: key,
      dealers: dealerMonths.get(key) ?? 0,
      agents: agentMonths.get(key) ?? 0,
      processes: processByMonth.get(key) ?? 0,
      totalDealers: approvedBefore(dealerRows, end),
      totalAgents: approvedBefore(agentRows, end),
    });
  }

  const processes: ProcessStatsDto = {
    total: 0,
    open: 0,
    sold: 0,
    complete: 0,
    scrap: 0,
    thisMonth: processByMonth.get(thisMonth) ?? 0,
    lastMonth: processByMonth.get(lastMonth) ?? 0,
  };
  for (const { status, count } of statusCounts) {
    processes.total += count;
    if (status === 'SOLD') processes.sold += count;
    else if (status === 'COMPLETE') processes.complete += count;
    else if (status === 'SCRAP') processes.scrap += count;
    else processes.open += count;
  }

  const recentRegistrations: RecentRegistrationDto[] = [
    ...dealerRows.slice(0, RECENT_REGISTRATIONS).map((row) => toRecent('dealer', row)),
    ...agentRows.slice(0, RECENT_REGISTRATIONS).map((row) => toRecent('agent', row)),
  ]
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, RECENT_REGISTRATIONS);

  return {
    dealers: summarizeFirms(dealerRows, thisMonth, lastMonth),
    agents: summarizeFirms(agentRows, thisMonth, lastMonth),
    processes,
    months,
    recentRegistrations,
  };
}

/** Maps a firm row to the recent-sign-up shape. */
function toRecent(kind: 'dealer' | 'agent', row: FirmStatsRow): RecentRegistrationDto {
  return {
    kind,
    id: row.id,
    firmName: row.firmName,
    name: row.name,
    city: row.city,
    approvalStatus: row.approvalStatus,
    createdAt: row.createdAt,
  };
}
