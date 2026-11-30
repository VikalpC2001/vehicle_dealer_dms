import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
  createBankSettlement,
  createDealerBank,
  deleteDealerBank,
  getDealerBankDetail,
  listDealerBanks,
  listDealerBanksDdl,
  updateDealerBank,
  voidBankSettlement,
} from '../services/dealer-bank.service';
import { sendSuccess } from '../utils/api-response';
import { resolveManagedDealerId } from '../utils/managed-dealer-scope';
import type {
  CreateBankSettlementBody,
  CreateDealerBankBody,
  DealerBankIdParams,
  UpdateDealerBankBody,
  VoidBankSettlementBody,
  VoidBankSettlementParams,
} from '../validations/dealer-bank.validation';

const dealerOf = (req: Request, explicit?: string): Promise<string> =>
  resolveManagedDealerId(req, explicit, { gateSubscription: false });

/**
 * GET /dealer-banks — the dealer's banks with their loan totals.
 */
export async function listDealerBanksHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as { dealerId?: string; includeInactive?: string };
  const dealerId = await dealerOf(req, q.dealerId);
  sendSuccess(
    res,
    'Banks retrieved',
    await listDealerBanks(dealerId, q.includeInactive === 'true'),
  );
}

/**
 * GET /dealer-banks/ddl — active banks for pickers.
 */
export async function listDealerBanksDdlHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as { dealerId?: string };
  const dealerId = await dealerOf(req, q.dealerId);
  sendSuccess(res, 'Banks retrieved', await listDealerBanksDdl(dealerId));
}

/**
 * GET /dealer-banks/:id — a bank with its loans and payments.
 */
export async function getDealerBankHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerBankIdParams;
  const q = req.query as { dealerId?: string };
  const dealerId = await dealerOf(req, q.dealerId);
  sendSuccess(res, 'Bank retrieved', await getDealerBankDetail(dealerId, id));
}

/**
 * POST /dealer-banks — adds a bank.
 */
export async function createDealerBankHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as CreateDealerBankBody;
  const dealerId = await dealerOf(req, body.dealerId);
  const bank = await createDealerBank(dealerId, body);
  sendSuccess(res, 'Bank added', bank, StatusCodes.CREATED);
}

/**
 * PATCH /dealer-banks/:id — edits or (de)activates a bank.
 */
export async function updateDealerBankHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerBankIdParams;
  const body = req.body as UpdateDealerBankBody;
  const dealerId = await dealerOf(req, body.dealerId);
  sendSuccess(res, 'Bank updated', await updateDealerBank(dealerId, id, body));
}

/**
 * DELETE /dealer-banks/:id — deletes a bank that was never used.
 */
export async function deleteDealerBankHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerBankIdParams;
  const q = req.query as { dealerId?: string };
  const dealerId = await dealerOf(req, q.dealerId);
  await deleteDealerBank(dealerId, id);
  sendSuccess(res, 'Bank deleted', {});
}

/**
 * POST /dealer-banks/:id/settlements — records one payment from the bank for one or more vehicles.
 */
export async function createBankSettlementHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as DealerBankIdParams;
  const body = req.body as CreateBankSettlementBody;
  const dealerId = await dealerOf(req, body.dealerId);
  const result = await createBankSettlement(dealerId, req.user.sub, id, {
    paidOn: body.paidOn,
    method: body.method ?? null,
    reference: body.reference ?? null,
    note: body.note ?? null,
    lines: body.lines,
  });
  sendSuccess(res, 'Bank payment recorded', result, StatusCodes.CREATED);
}

/**
 * POST /dealer-banks/settlements/:settlementId/void — voids a bank payment and all its vehicle lines.
 */
export async function voidBankSettlementHandler(req: Request, res: Response): Promise<void> {
  const { settlementId } = req.params as unknown as VoidBankSettlementParams;
  const body = req.body as VoidBankSettlementBody;
  const dealerId = await dealerOf(req, body.dealerId);
  sendSuccess(
    res,
    'Bank payment voided',
    await voidBankSettlement(dealerId, req.user.sub, settlementId, body.reason),
  );
}
