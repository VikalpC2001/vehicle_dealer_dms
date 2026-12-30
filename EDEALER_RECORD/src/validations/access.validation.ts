import { z } from 'zod';

const uuid = (message: string): z.ZodString => z.string().uuid(message);

const roleIdParams = z.object({ id: uuid('Invalid role ID') });
const memberIdParams = z.object({ memberId: uuid('Invalid team member ID') });

const roleNameSchema = z.string().trim().min(1, 'Role name is required').max(255);
const descriptionSchema = z.string().trim().max(1000).nullable().optional();

/** GET /access/roles/:id, DELETE /access/roles/:id */
export const roleIdSchema = z.object({ params: roleIdParams });

/** POST /access/roles */
export const createAccessRoleSchema = z.object({
  body: z.object({
    roleName: roleNameSchema,
    description: descriptionSchema,
    copyFromRoleId: uuid('Invalid role ID').nullable().optional(),
  }),
});

/** PATCH /access/roles/:id */
export const updateAccessRoleSchema = z.object({
  params: roleIdParams,
  body: z
    .object({
      roleName: roleNameSchema.optional(),
      description: descriptionSchema,
      isActive: z.boolean().optional(),
    })
    .refine((b) => Object.keys(b).length > 0, 'Nothing to change'),
});

/** PUT /access/roles/:id/matrix */
export const saveRoleMatrixSchema = z.object({
  params: roleIdParams,
  body: z.object({
    version: z.number().int().min(1),
    pages: z
      .array(
        z.object({
          pageId: uuid('Invalid page ID'),
          canAccess: z.boolean(),
          actions: z
            .array(z.object({ actionId: uuid('Invalid action ID'), allowed: z.boolean() }))
            .max(200),
        }),
      )
      .max(500),
  }),
});

/** GET /access/members/:memberId */
export const memberIdSchema = z.object({ params: memberIdParams });

/** PUT /access/members/:memberId/role */
export const setMemberRoleSchema = z.object({
  params: memberIdParams,
  body: z.object({ roleId: uuid('Invalid role ID').nullable() }),
});

/** PUT /access/members/:memberId/overrides */
export const saveMemberOverridesSchema = z.object({
  params: memberIdParams,
  body: z.object({
    overrides: z
      .array(z.object({ actionId: uuid('Invalid action ID'), allowed: z.boolean().nullable() }))
      .max(1000),
  }),
});

const emailSchema = z.string().trim().toLowerCase().email('Invalid email').max(255);

/** POST /access/members/email-code */
export const sendMemberEmailCodeSchema = z.object({
  body: z.object({ emailId: emailSchema }),
});

/** POST /access/members/email-code/verify */
export const verifyMemberEmailCodeSchema = z.object({
  body: z.object({
    emailId: emailSchema,
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit code'),
  }),
});

const addMemberBody = z.object({
  userName: z.string().trim().min(1, 'Name is required').max(255),
  emailId: emailSchema,
  mobileNo: z
    .string()
    .trim()
    .regex(/^\d{10}$/, 'Enter a 10-digit mobile number'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(255),
  emailToken: z.string().min(1, 'Confirm the email with a code first'),
  roleId: uuid('Invalid role ID').nullable().optional(),
  isOwner: z.boolean().optional(),
});

/** POST /access/members */
export const addMemberSchema = z.object({ body: addMemberBody });

/** PUT /access/members/:memberId/owner */
export const setMemberOwnerSchema = z.object({
  params: memberIdParams,
  body: z.object({ isOwner: z.boolean() }),
});

/** PUT /access/members/:memberId/active */
export const setMemberActiveSchema = z.object({
  params: memberIdParams,
  body: z.object({ isActive: z.boolean() }),
});

const adminFirmParams = z.object({
  kind: z.enum(['dealer', 'agent']),
  firmId: uuid('Invalid firm ID'),
});

/** GET /access/admin/firms/:kind/:firmId/members */
export const adminFirmSchema = z.object({ params: adminFirmParams });

/** POST /access/admin/firms/:kind/:firmId/members (the super admin gives only owner or built-in role) */
export const adminAddMemberSchema = z.object({
  params: adminFirmParams,
  body: addMemberBody.omit({ roleId: true }),
});

/** PUT /access/admin/firms/:kind/:firmId/members/:memberId/owner */
export const adminSetMemberOwnerSchema = z.object({
  params: adminFirmParams.extend({ memberId: uuid('Invalid team member ID') }),
  body: z.object({ isOwner: z.boolean() }),
});

/** PUT /access/admin/firms/:kind/:firmId/members/:memberId/active */
export const adminSetMemberActiveSchema = z.object({
  params: adminFirmParams.extend({ memberId: uuid('Invalid team member ID') }),
  body: z.object({ isActive: z.boolean() }),
});

const appSchema = z.enum(['DEALER', 'AGENT']);

/** GET /access/admin/catalog?app= */
export const adminCatalogSchema = z.object({
  query: z.object({ app: appSchema.default('DEALER') }),
});

/** PATCH /access/admin/catalog/:kind/:id */
export const updateCatalogRowSchema = z.object({
  params: z.object({
    kind: z.enum(['module', 'page', 'action']),
    id: uuid('Invalid catalog item ID'),
  }),
  body: z
    .object({
      label: z.string().trim().max(255).nullable().optional(),
      isActive: z.boolean().optional(),
    })
    .refine((b) => b.label !== undefined || b.isActive !== undefined, 'Nothing to change'),
});

export type CreateAccessRoleBody = z.infer<typeof createAccessRoleSchema>['body'];
export type UpdateAccessRoleBody = z.infer<typeof updateAccessRoleSchema>['body'];
export type SaveRoleMatrixBody = z.infer<typeof saveRoleMatrixSchema>['body'];
export type SetMemberRoleBody = z.infer<typeof setMemberRoleSchema>['body'];
export type SaveMemberOverridesBody = z.infer<typeof saveMemberOverridesSchema>['body'];
export type AdminCatalogQuery = z.infer<typeof adminCatalogSchema>['query'];
export type UpdateCatalogRowParams = z.infer<typeof updateCatalogRowSchema>['params'];
export type UpdateCatalogRowBody = z.infer<typeof updateCatalogRowSchema>['body'];
export type SendMemberEmailCodeBody = z.infer<typeof sendMemberEmailCodeSchema>['body'];
export type VerifyMemberEmailCodeBody = z.infer<typeof verifyMemberEmailCodeSchema>['body'];
export type AddMemberBody = z.infer<typeof addMemberSchema>['body'];
export type SetMemberOwnerBody = z.infer<typeof setMemberOwnerSchema>['body'];
export type AdminFirmParams = z.infer<typeof adminFirmSchema>['params'];
export type AdminAddMemberBody = z.infer<typeof adminAddMemberSchema>['body'];
export type AdminSetMemberOwnerParams = z.infer<typeof adminSetMemberOwnerSchema>['params'];
export type SetMemberActiveBody = z.infer<typeof setMemberActiveSchema>['body'];
export type AdminSetMemberActiveParams = z.infer<typeof adminSetMemberActiveSchema>['params'];
