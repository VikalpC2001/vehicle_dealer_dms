import { z } from 'zod';

export const listAgentWiseUsersSchema = z.object({
  query: z.object({
    agentId: z.string().uuid('Invalid agent ID').optional(),
  }),
});

export const agentWiseUserIdParamsSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid awu ID'),
  }),
});

export type AgentWiseUserIdParams = z.infer<typeof agentWiseUserIdParamsSchema>['params'];
