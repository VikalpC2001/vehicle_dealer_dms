import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
  getPaymentOverview,
  getProcessPayments,
  listPendingPayments,
  recordPayment,
  saveDeal,
  updatePaymentTerms,
  voidProcessPayment,
} from '../services/process-payment.service';
import { sendSuccess } from '../utils/api-response';
import { buildPaginationMeta } from '../utils/pagination';
import { resolveManagedDealerId } from '../utils/managed-dealer-scope';
import type {
  ListPendingPaymentsQuery,
  ListProcessPaymentsQuery,
  PaymentOverviewQuery,
  RecordPaymentBody,
  SaveDealBody,
  UpdatePaymentTermsBody,
  VoidPaymentBody,
  VoidPaymentParams,
} from '../validations/process-payment.validation';

const dealerOf = (req: Request, explicit?: string): Promise<string> =>
  resolveManagedDealerId(req, explicit, { gateSubscription: false });

/**
 * GET /process-payments?processId= — a vehicle's money position and payment history.
 */
export async function getProcessPaymentsHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as ListProcessPaymentsQuery;
  const dealerId = await dealerOf(req, q.dealerId);
  sendSuccess(res, 'Payments retrieved', await getProcessPayments(dealerId, q.processId));
}

/**
 * POST /process-payments — records a payment to the seller, from the buyer, or from the bank.
 */
export async function recordPaymentHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as RecordPaymentBody;
  const dealerId = await dealerOf(req, body.dealerId);
  const result = await recordPayment(dealerId, req.user.sub, {
    processId: body.processId,
    party: body.party,
    amount: body.amount,
    paidOn: body.paidOn,
    method: body.method ?? null,
    note: body.note ?? null,
  });
  sendSuccess(res, 'Payment recorded', result, StatusCodes.CREATED);
}

/**
 * POST /process-payments/:id/void — voids a payment (kept in the history, out of the totals).
 */
export async function voidPaymentHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as VoidPaymentParams;
  const body = req.body as VoidPaymentBody;
  const dealerId = await dealerOf(req, body.dealerId);
  sendSuccess(
    res,
    'Payment voided',
    await voidProcessPayment(dealerId, req.user.sub, id, body.reason),
  );
}

/**
 * PATCH /process-payments/terms — sets a vehicle's payment terms (pending note, sale mode, due date,
 * finance bank and loan).
 */
export async function updatePaymentTermsHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as UpdatePaymentTermsBody;
  const dealerId = await dealerOf(req, body.dealerId);
  const result = await updatePaymentTerms(dealerId, {
    processId: body.processId,
    purchasePendingNote: body.purchasePendingNote,
    salePaymentMode: body.salePaymentMode,
    saleDueDate: body.saleDueDate,
    financeBankId: body.financeBankId,
    financeLoanAmount: body.financeLoanAmount,
  });
  sendSuccess(res, 'Payment terms updated', result);
}

/**
 * PUT /process-payments/deal — saves prices, payment terms and the paid-now payments in one go.
 */
export async function saveDealHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as SaveDealBody;
  const dealerId = await dealerOf(req, body.dealerId);
  const result = await saveDeal(dealerId, req.user.sub, {
    processId: body.processId,
    purchasePrice: body.purchasePrice,
    salePrice: body.salePrice,
    purchaseDate: body.purchaseDate,
    saleDate: body.saleDate,
    purchasePendingNote: body.purchasePendingNote,
    salePaymentMode: body.salePaymentMode,
    saleDueDate: body.saleDueDate,
    financeBankId: body.financeBankId,
    financeLoanAmount: body.financeLoanAmount,
    sellerPayment: body.sellerPayment ?? null,
    buyerPayment: body.buyerPayment ?? null,
  });
  sendSuccess(res, 'Deal saved', result);
}

/**
 * GET /process-payments/pending?party= — vehicles with money pending to sellers / from buyers / from
 * banks, paged, with totals over the whole list.
 */
export async function listPendingPaymentsHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as ListPendingPaymentsQuery;
  const dealerId = await dealerOf(req, q.dealerId);
  const { items, total, totals } = await listPendingPayments(dealerId, {
    party: q.party,
    search: q.search,
    bankId: q.bankId,
    overdueOnly: q.overdueOnly === 'true',
    page: q.page,
    limit: q.limit,
  });
  sendSuccess(res, 'Pending payments retrieved', {
    data: items,
    meta: buildPaginationMeta(total, { page: q.page, limit: q.limit }),
    totals,
  });
}

/**
 * GET /process-payments/overview — dealer-wide totals to pay and to receive.
 */
export async function paymentOverviewHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as unknown as PaymentOverviewQuery;
  const dealerId = await dealerOf(req, q.dealerId);
  sendSuccess(res, 'Payment overview retrieved', await getPaymentOverview(dealerId));
}
