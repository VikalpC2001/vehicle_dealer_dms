import { prisma } from '../config/prisma';
import type { ApprovalStatus, Prisma, VehicleProcessStatus } from '@prisma/client';

/**
 * Read-only aggregates for the super-admin dashboard. Unlike the one-model CRUD repositories this
 * one reads across dealers, agents and vehicle processes, so the dashboard has a single source.
 */

/** One firm (dealer or agent) as the dashboard needs it. */
export interface FirmStatsRow {
  id: string;
  firmName: string;
  name: string;
  city: string | null;
  approvalStatus: ApprovalStatus;
  isActive: boolean;
  isSubscribe: boolean;
  createdAt: Date;
}

/** Vehicle processes created in one month (`YYYY-MM`, in the given time zone). */
export interface ProcessMonthRow {
  month: string;
  count: number;
}

/** Number of active (not deleted) vehicle processes with one lifecycle status (null = open). */
export interface ProcessStatusCount {
  status: VehicleProcessStatus | null;
  count: number;
}

const FIRM_SELECT = {
  firmName: true,
  city: true,
  approvalStatus: true,
  isActive: true,
  isSubscribe: true,
  createdAt: true,
} as const;

/**
 * Real dealers the super-admin can see: not agent-owned placeholders, and either approved or a
 * self-registration whose email was verified (abandoned sign-ups are left out, as in the request
 * queue — see `listDealersByApprovalStatuses`).
 */
const VISIBLE_DEALER: Prisma.DealerWhereInput = {
  isPlaceholder: false,
  OR: [
    { approvalStatus: 'APPROVED' },
    { dealerWiseUsers: { some: { user: { emailVerified: true } } } },
  ],
};

/** Agents the super-admin can see: approved, or a self-registration with a verified email. */
const VISIBLE_AGENT: Prisma.AgentWhereInput = {
  OR: [
    { approvalStatus: 'APPROVED' },
    { agentWiseUsers: { some: { user: { emailVerified: true } } } },
  ],
};

/**
 * Lists every visible real dealer with the few fields the dashboard counts (newest first).
 */
export async function listDealerStatsRows(): Promise<FirmStatsRow[]> {
  const rows = await prisma.dealer.findMany({
    where: VISIBLE_DEALER,
    select: { ...FIRM_SELECT, dealerId: true, dealerName: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(({ dealerId, dealerName, ...rest }) => ({
    ...rest,
    id: dealerId,
    name: dealerName,
  }));
}

/**
 * Lists every visible agent with the few fields the dashboard counts (newest first).
 */
export async function listAgentStatsRows(): Promise<FirmStatsRow[]> {
  const rows = await prisma.agent.findMany({
    where: VISIBLE_AGENT,
    select: { ...FIRM_SELECT, agentId: true, agentName: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map(({ agentId, agentName, ...rest }) => ({ ...rest, id: agentId, name: agentName }));
}

/**
 * Counts active (not in the Bin) vehicle processes per lifecycle status.
 */
export async function countProcessesByStatus(): Promise<ProcessStatusCount[]> {
  const groups = await prisma.vehicleProcess.groupBy({
    by: ['status'],
    where: { deletedAt: null },
    _count: { _all: true },
  });
  return groups.map((g) => ({ status: g.status, count: g._count._all }));
}

/**
 * Counts active vehicle processes created per calendar month since `since`, grouped in `timeZone`.
 * Timestamps are stored as UTC wall-clock values (`timestamp` without zone), so they are read as
 * UTC first and then shifted to the local zone before the month is taken.
 *
 * @param since - First instant to include (start of the oldest month, local time).
 * @param timeZone - IANA zone the months are counted in (the server's `TZ`).
 */
export async function countProcessesByMonth(
  since: Date,
  timeZone: string,
): Promise<ProcessMonthRow[]> {
  const sinceUtc = since.toISOString();
  return prisma.$queryRaw<ProcessMonthRow[]>`
    SELECT to_char(
             date_trunc('month', (created_at AT TIME ZONE 'UTC') AT TIME ZONE ${timeZone}),
             'YYYY-MM'
           ) AS month,
           COUNT(*)::int AS count
    FROM vehicle_process
    WHERE deleted_at IS NULL
      AND created_at >= ${sinceUtc}::timestamptz AT TIME ZONE 'UTC'
    GROUP BY 1`;
}
