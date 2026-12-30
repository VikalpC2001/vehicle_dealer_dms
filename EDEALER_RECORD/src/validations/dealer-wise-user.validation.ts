import { z } from 'zod';

export const listDealerWiseUsersSchema = z.object({
  query: z.object({
    dealerId: z.string().uuid('Invalid dealer ID').optional(),
  }),
});

export const dealerWiseUserIdParamsSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid dwu ID'),
  }),
});

export type DealerWiseUserIdParams = z.infer<typeof dealerWiseUserIdParamsSchema>['params'];
