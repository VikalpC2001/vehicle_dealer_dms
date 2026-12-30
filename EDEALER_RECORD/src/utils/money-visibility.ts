import type { Request } from 'express';
import { accessDenied, requestCan } from '../middlewares/access.middleware';
import { findOwnedPlaceholderIds } from '../repositories/placeholder-dealer.repository';

/**
 * Which money figures the caller may see. Hidden figures are removed by the API (set to `null`),
 * not only by the screen, so a member without the switch never receives them.
 */
export interface MoneyVisibility {
  /** `vehicles.show-purchase-price`: purchase price and the purchase pending note. */
  purchase: boolean;
  /** `vehicles.show-sale-price`: sale price, sale terms and cancelled buyers' sale prices. */
  sale: boolean;
  /** `vehicles.show-profit`: profit, margin and expense totals. */
  profit: boolean;
  /** `rto-work.show-cost` or `rto-work.edit-cost`: the agent cost of an assignment. */
  agentCost: boolean;
  /** `vehicle-expenses.view`: expense amounts (and the Expenses export column). */
  expenses: boolean;
}

/** Every figure visible (super admin, owners, exports for a caller with every switch). */
export const ALL_MONEY_VISIBLE: MoneyVisibility = {
  purchase: true,
  sale: true,
  profit: true,
  agentCost: true,
  expenses: true,
};

/** Every figure hidden (e.g. an agent reading a dealer's vehicle). */
export const NO_MONEY_VISIBLE: MoneyVisibility = {
  purchase: false,
  sale: false,
  profit: false,
  agentCost: false,
  expenses: false,
};

/**
 * Works out which money figures the caller may see from their resolved rights. The super admin
 * sees everything; owners see every switched-on figure.
 *
 * @param req - The authenticated request.
 */
export async function getMoneyVisibility(req: Request): Promise<MoneyVisibility> {
  const [purchase, sale, profit, showCost, editCost, expenses] = await Promise.all([
    requestCan(req, 'vehicles', 'show-purchase-price'),
    requestCan(req, 'vehicles', 'show-sale-price'),
    requestCan(req, 'vehicles', 'show-profit'),
    requestCan(req, 'rto-work', 'show-cost'),
    requestCan(req, 'rto-work', 'edit-cost'),
    requestCan(req, 'vehicle-expenses', 'view'),
  ]);
  return { purchase, sale, profit, agentCost: showCost || editCost, expenses };
}

/** The agent id when the caller is agent staff (no dealer link, not super admin), else null. */
const agentCallerId = (req: Request): string | null =>
  !req.user.isSuperAdmin && !req.user.dealerId ? (req.user.agentId ?? null) : null;

/** Money visibility per dealer id: what the caller may see on that dealer's processes. */
export type DealerMoneyVisibility = (dealerId: string | null | undefined) => MoneyVisibility;

/**
 * The caller's money visibility for processes of the given dealers. An agent (a token with an
 * `agentId` and no `dealerId`) never sees a real dealer's money: only on placeholder dealers the
 * agent owns do the agent's own switches apply; every other dealer gets {@link NO_MONEY_VISIBLE}.
 * Dealer members and the super admin get their switches for every dealer. One query for all ids.
 *
 * @param req - The authenticated request.
 * @param dealerIds - Dealer ids of the processes about to be returned or written.
 * @returns A lookup from dealer id to visibility.
 */
export async function getMoneyVisibilityByDealer(
  req: Request,
  dealerIds: readonly (string | null | undefined)[],
): Promise<DealerMoneyVisibility> {
  const own = await getMoneyVisibility(req);
  const agentId = agentCallerId(req);
  if (!agentId) return () => own;
  const ids = dealerIds.filter((id): id is string => Boolean(id));
  const owned = await findOwnedPlaceholderIds(agentId, ids);
  return (dealerId) => (dealerId && owned.has(dealerId) ? own : NO_MONEY_VISIBLE);
}

/**
 * {@link getMoneyVisibilityByDealer} for one dealer.
 *
 * @param req - The authenticated request.
 * @param dealerId - Dealer of the process.
 */
export async function getMoneyVisibilityForDealer(
  req: Request,
  dealerId: string | null | undefined,
): Promise<MoneyVisibility> {
  return (await getMoneyVisibilityByDealer(req, [dealerId]))(dealerId);
}

/**
 * Refuses (403/4250, the access-gate message) an agent changing money on a dealer that is not one
 * of its own placeholders: an agent never changes a real dealer's money. Dealer members and the
 * super admin always pass (their route gates already decided).
 *
 * @param req - The authenticated request.
 * @param dealerId - Dealer whose money is about to change.
 * @throws AppError 403/4250.
 */
export async function assertCanChangeDealerMoney(
  req: Request,
  dealerId: string | null | undefined,
): Promise<void> {
  const agentId = agentCallerId(req);
  if (!agentId) return;
  const owned = dealerId ? await findOwnedPlaceholderIds(agentId, [dealerId]) : new Set<string>();
  if (!dealerId || !owned.has(dealerId)) throw accessDenied();
}

/** Process fields that go with the purchase price. */
const PURCHASE_FIELDS = ['purchasePrice', 'purchasePendingNote'] as const;

/** Process fields that go with the sale price (sale terms and finance). */
const SALE_FIELDS = [
  'salePrice',
  'financeLoanAmount',
  'salePaymentMode',
  'saleDueDate',
  'financeBankId',
] as const;

/** Sets each listed key that the object has to `null` (keys it does not have are not added). */
function nullKeys(target: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys) {
    if (key in target) target[key] = null;
  }
}

/**
 * Hides a cancelled buyer's sale price when the sale price is hidden. Returns the same object when
 * nothing is hidden. Pure: no request access.
 *
 * @param person - A person row or DTO (any shape; only `cancelledSalePrice` is touched).
 * @param visibility - What the caller may see.
 */
export function redactPersonMoney<T extends object>(
  person: T,
  visibility: Pick<MoneyVisibility, 'sale'>,
): T {
  if (visibility.sale || !('cancelledSalePrice' in person)) return person;
  return { ...person, cancelledSalePrice: null };
}

/**
 * Hides the money of a vehicle process row or DTO: without the purchase switch `purchasePrice` and
 * `purchasePendingNote`; without the sale switch `salePrice`, `financeLoanAmount`,
 * `salePaymentMode`, `saleDueDate`, `financeBankId` and every nested person's `cancelledSalePrice`.
 * Only keys the object already has are set to `null`. Returns the same object when nothing is
 * hidden. Pure: no request access.
 *
 * @param row - A process row (raw Prisma row, list DTO or details DTO).
 * @param visibility - What the caller may see.
 */
export function redactProcessMoney<T extends object>(
  row: T,
  visibility: Pick<MoneyVisibility, 'purchase' | 'sale'>,
): T {
  if (visibility.purchase && visibility.sale) return row;
  const out = { ...row } as Record<string, unknown>;
  if (!visibility.purchase) nullKeys(out, PURCHASE_FIELDS);
  if (!visibility.sale) {
    nullKeys(out, SALE_FIELDS);
    if (Array.isArray(out.persons)) {
      out.persons = out.persons.map((p: unknown) =>
        p && typeof p === 'object' ? redactPersonMoney(p, visibility) : p,
      );
    }
  }
  return out as T;
}

/**
 * {@link redactProcessMoney} over a list.
 *
 * @param rows - Process rows or DTOs.
 * @param visibility - What the caller may see.
 */
export function redactProcessListMoney<T extends object>(
  rows: readonly T[],
  visibility: Pick<MoneyVisibility, 'purchase' | 'sale'>,
): T[] {
  return rows.map((row) => redactProcessMoney(row, visibility));
}

/**
 * Hides the agent cost of an assignment row (`cost` → null) without the agent-cost switch. Returns
 * the same object when the cost is visible. Pure: no request access.
 *
 * @param row - An assignment row carrying a `cost`.
 * @param visibility - What the caller may see.
 */
export function redactAssignmentCost<T extends { cost: unknown }>(
  row: T,
  visibility: Pick<MoneyVisibility, 'agentCost'>,
): T {
  return visibility.agentCost ? row : { ...row, cost: null };
}

/**
 * Hides an expense's amount (`amount` → null) without the expenses switch. Label, category and
 * dates stay, so the screens still list the rows. Pure: no request access.
 *
 * @param expense - An expense row.
 * @param visibility - What the caller may see.
 */
export function redactExpenseMoney<T extends { amount: unknown }>(
  expense: T,
  visibility: Pick<MoneyVisibility, 'expenses'>,
): Omit<T, 'amount'> & { amount: T['amount'] | null } {
  return visibility.expenses ? expense : { ...expense, amount: null };
}
