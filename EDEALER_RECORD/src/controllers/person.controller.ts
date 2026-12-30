import type { Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import {
  createPerson,
  listPersonsByProcess,
  getPersonById,
  updatePerson,
  deletePerson,
  changeBuyer,
  revokeBuyer,
} from '../services/person.service';
import { getVehicleProcessById } from '../services/vehicle-process.service';
import { sendSuccess } from '../utils/api-response';
import { resolveManagedDealerId } from '../utils/managed-dealer-scope';
import { resolveUploadPublicOrigin } from '../utils/request-origin';
import {
  getMoneyVisibilityForDealer,
  redactPersonMoney,
  redactProcessMoney,
} from '../utils/money-visibility';
import type {
  CreatePersonBody,
  UpdatePersonBody,
  PersonIdParams,
  ChangeBuyerBody,
  RevokeBuyerBody,
} from '../validations/person.validation';

/**
 * POST /persons
 */
export async function createPersonHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as CreatePersonBody;
  const { dealerId: bodyDealerId, ...rest } = body;
  const dealerId = await resolveManagedDealerId(req, bodyDealerId, { gateSubscription: false });
  const row = await createPerson(dealerId, rest);
  const money = await getMoneyVisibilityForDealer(req, dealerId);
  sendSuccess(res, 'Person created', redactPersonMoney(row, money), StatusCodes.CREATED);
}

/**
 * GET /persons?processId=
 */
export async function listPersonsHandler(req: Request, res: Response): Promise<void> {
  const q = req.query as { processId: string; dealerId?: string };
  const dealerId = await resolveManagedDealerId(req, q.dealerId, { gateSubscription: false });
  const items = await listPersonsByProcess(dealerId, q.processId, resolveUploadPublicOrigin(req));
  const money = await getMoneyVisibilityForDealer(req, dealerId);
  sendSuccess(
    res,
    'Persons retrieved',
    items.map((item) => redactPersonMoney(item, money)),
  );
}

/**
 * POST /persons/change-buyer — cancel the current active buyer (kept for history with their ID) and
 * add a new buyer, optionally with a new ID photo. Dealer- or managing-agent-scoped.
 */
export async function changeBuyerHandler(req: Request, res: Response): Promise<void> {
  const body = req.body as ChangeBuyerBody;
  const { dealerId: bodyDealerId, processId, ...rest } = body;
  const dealerId = await resolveManagedDealerId(req, bodyDealerId, { gateSubscription: false });
  const buyer = await changeBuyer(dealerId, processId, rest);
  const money = await getMoneyVisibilityForDealer(req, dealerId);
  sendSuccess(res, 'Buyer changed', redactPersonMoney(buyer, money), StatusCodes.CREATED);
}

/**
 * GET /persons/:id
 */
export async function getPersonByIdHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as PersonIdParams;
  const q = req.query as { dealerId?: string };
  const dealerId = await resolveManagedDealerId(req, q.dealerId, { gateSubscription: false });
  const row = await getPersonById(dealerId, id);
  const money = await getMoneyVisibilityForDealer(req, dealerId);
  sendSuccess(res, 'Person retrieved', redactPersonMoney(row, money));
}

/**
 * PATCH /persons/:id
 */
export async function updatePersonHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as PersonIdParams;
  const body = req.body as UpdatePersonBody;
  const q = req.query as { dealerId?: string };
  const dealerId = await resolveManagedDealerId(req, q.dealerId, { gateSubscription: false });
  const row = await updatePerson(dealerId, id, body);
  const money = await getMoneyVisibilityForDealer(req, dealerId);
  sendSuccess(res, 'Person updated', redactPersonMoney(row, money));
}

/**
 * DELETE /persons/:id
 */
export async function deletePersonHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.params as unknown as PersonIdParams;
  const q = req.query as { dealerId?: string };
  const dealerId = await resolveManagedDealerId(req, q.dealerId, { gateSubscription: false });
  await deletePerson(dealerId, id);
  sendSuccess(res, 'Person deleted', {});
}

/**
 * POST /persons/revoke-buyer — revoke the active buyer (kept in the history) and reopen the process.
 * Dealer- or managing-agent-scoped. Responds with the reopened process.
 */
export async function revokeBuyerHandler(req: Request, res: Response): Promise<void> {
  const { dealerId: bodyDealerId, processId, reason } = req.body as RevokeBuyerBody;
  const dealerId = await resolveManagedDealerId(req, bodyDealerId, { gateSubscription: false });
  await revokeBuyer(dealerId, processId, reason);
  const process = await getVehicleProcessById(processId);
  sendSuccess(
    res,
    'Buyer revoked; the vehicle is open again',
    redactProcessMoney(process, await getMoneyVisibilityForDealer(req, dealerId)),
  );
}
