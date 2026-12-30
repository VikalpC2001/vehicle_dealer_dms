import { z } from 'zod'
import { ROLE_DESCRIPTION_MAX, ROLE_NAME_MAX } from '@/components/access/accessShared'
import { t } from '@/i18n'

/** Value of the "Copy permissions from" select when the new role starts empty. */
export const START_EMPTY = '__empty__'

/** Create / rename a role (limits match `access.validation.ts`). */
export const roleFormSchema = z.object({
  roleName: z
    .string()
    .trim()
    .min(1, t('Role name is required'))
    .max(ROLE_NAME_MAX, t('Use at most {count} characters', { count: ROLE_NAME_MAX })),
  description: z
    .string()
    .trim()
    .max(ROLE_DESCRIPTION_MAX, t('Use at most {count} characters', { count: ROLE_DESCRIPTION_MAX })),
  copyFromRoleId: z.string(),
})

export const roleFormDefaultValues = {
  roleName: '',
  description: '',
  copyFromRoleId: START_EMPTY,
}
