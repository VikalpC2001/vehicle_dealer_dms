import { useForm, Controller } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { roleFormDefaultValues, roleFormSchema, START_EMPTY } from '@/components/access/roleFormSchema'
import { ROLE_DESCRIPTION_MAX, ROLE_NAME_MAX } from '@/components/access/accessShared'
import { parseValidationErrors } from '@/lib/authErrors'
import { t } from '@/i18n'

/**
 * Create a role (name, description, optional "copy permissions from") or rename one / change its
 * description. The submit handler gets the API body and may throw: server field errors are shown on
 * the fields; the caller shows the toast.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {object|null} props.role - The role being edited, or null to create one.
 * @param {Array<object>} [props.roles] - The firm's roles, for "Copy permissions from" (create only).
 * @param {(payload: object) => Promise<unknown>} props.onSubmit
 * @param {boolean} [props.loading]
 */
export function RoleFormDialog({ open, onOpenChange, role, roles = [], onSubmit, loading }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        {/* Keyed so every open starts from fresh values (no state-syncing effect). */}
        {open && (
          <RoleFormBody
            key={role?.roleId ?? 'new'}
            role={role}
            roles={roles}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
            loading={loading}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RoleFormBody({ role, roles, onCancel, onSubmit, loading }) {
  const isEdit = Boolean(role)
  const {
    register,
    handleSubmit,
    setError,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(roleFormSchema),
    defaultValues: {
      ...roleFormDefaultValues,
      roleName: role?.roleName ?? '',
      description: role?.description ?? '',
    },
  })

  const submit = async (values) => {
    const payload = {
      roleName: values.roleName.trim(),
      description: values.description.trim() || null,
    }
    if (!isEdit) {
      payload.copyFromRoleId = values.copyFromRoleId === START_EMPTY ? null : values.copyFromRoleId
    }
    try {
      await onSubmit(payload)
    } catch (err) {
      Object.entries(parseValidationErrors(err)).forEach(([field, message]) => setError(field, { message }))
    }
  }

  return (
    <form onSubmit={handleSubmit(submit)} className="space-y-4" noValidate>
      <DialogHeader>
        <DialogTitle>{isEdit ? t('Edit role') : t('New role')}</DialogTitle>
        <DialogDescription>
          {isEdit
            ? t('Change the name or the description. Permissions are changed on the role page.')
            : t('Name the role. You choose what it can open and do on the next page.')}
        </DialogDescription>
      </DialogHeader>

      <Field label={t('Role name')} id="roleName" error={errors.roleName?.message}>
        <Input
          id="roleName"
          placeholder={t('e.g. Front Desk')}
          maxLength={ROLE_NAME_MAX}
          autoFocus
          aria-invalid={Boolean(errors.roleName)}
          {...register('roleName')}
        />
      </Field>

      <Field label={t('Description (optional)')} id="roleDescription" error={errors.description?.message}>
        <Textarea
          id="roleDescription"
          rows={3}
          maxLength={ROLE_DESCRIPTION_MAX}
          placeholder={t('What is this role for?')}
          {...register('description')}
        />
      </Field>

      {!isEdit && roles.length > 0 && (
        <Field label={t('Copy permissions from')} id="copyFromRoleId" error={errors.copyFromRoleId?.message}>
          <Controller
            control={control}
            name="copyFromRoleId"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="copyFromRoleId">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={START_EMPTY}>{t('Start with no permissions')}</SelectItem>
                  {roles.map((item) => (
                    <SelectItem key={item.roleId} value={item.roleId}>
                      {item.roleName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <p className="text-xs text-muted-foreground">
            {t('The new role starts with the same pages and actions. You can change them later.')}
          </p>
        </Field>
      )}

      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
          {t('Cancel')}
        </Button>
        <Button type="submit" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> {t('Saving…')}
            </>
          ) : isEdit ? (
            t('Save changes')
          ) : (
            t('Create role')
          )}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Field({ label, id, error, children }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
