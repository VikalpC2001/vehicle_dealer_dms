import { z } from 'zod';

/** Optional second phone number: 10 digits; '' or null = none. Omitted = unchanged on update. */
const alternateMobileField = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Other number must be 10 digits')
    .nullable()
    .optional(),
);

/** Shared mutable person fields (create / update body). */
export const personBodyFields = {
  personName: z.string().min(1, 'Person name is required').max(255),
  address: z.string().optional().nullable(),
  mobileNumber: z.string().min(1, 'Mobile number is required').max(20),
  alternateMobile: alternateMobileField,
  personType: z.enum(['SELLER', 'BUYER'], { required_error: 'Person type is required' }),
};

/** One person object (e.g. nested in vehicle-process payloads). */
export const personSchema = z.object(personBodyFields);

export const createPersonSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: z.string().uuid('Invalid dealer ID').optional(),
    ...personBodyFields,
    // Optional flat upload key of the person's ID-proof photo, stored + linked to them on create.
    idImageName: z.string().min(1).max(512).optional(),
  }),
});

export const listPersonsSchema = z.object({
  query: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: z.string().uuid('Invalid dealer ID').optional(),
  }),
});

const optionalDealerIdQuery = z.object({
  dealerId: z.string().uuid('Invalid dealer ID').optional(),
});

export const getPersonByIdSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid person ID'),
  }),
  query: optionalDealerIdQuery,
});

export const updatePersonSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid person ID'),
  }),
  query: optionalDealerIdQuery,
  body: z.object({
    ...personBodyFields,
    // Optional flat upload key of a new ID-proof photo — replaces the person's linked ID on update.
    idImageName: z.string().min(1).max(512).optional(),
  }),
});

export const deletePersonSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid person ID'),
  }),
  query: optionalDealerIdQuery,
});

/** POST /persons/change-buyer — cancel the active buyer + add a new one (with an optional ID photo). */
export const changeBuyerSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: z.string().uuid('Invalid dealer ID').optional(),
    personName: z.string().min(1, 'Buyer name is required').max(255),
    address: z.string().optional().nullable(),
    mobileNumber: z.string().min(1, 'Mobile number is required').max(20),
    alternateMobile: alternateMobileField,
    buyerIdImageName: z.string().min(1).max(512).optional(),
  }),
});

/**
 * POST /persons/revoke-buyer — cancel the active buyer (kept in the history with the reason and the
 * sale price) and reopen the process.
 */
export const revokeBuyerSchema = z.object({
  body: z.object({
    processId: z.string().uuid('Invalid process ID'),
    dealerId: z.string().uuid('Invalid dealer ID').optional(),
    reason: z.string().trim().max(255, 'Keep the reason under 255 characters').nullish(),
  }),
});

export type CreatePersonBody = z.infer<typeof createPersonSchema>['body'];
export type UpdatePersonBody = z.infer<typeof updatePersonSchema>['body'];
export type PersonIdParams = z.infer<typeof getPersonByIdSchema>['params'];
export type ChangeBuyerBody = z.infer<typeof changeBuyerSchema>['body'];
export type RevokeBuyerBody = z.infer<typeof revokeBuyerSchema>['body'];
