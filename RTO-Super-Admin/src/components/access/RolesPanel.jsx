import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Edit, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchInput } from '@/components/common/SearchInput'
import { EmptyState } from '@/components/common/EmptyState'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { RoleFormDialog } from '@/components/access/RoleFormDialog'
import { ACCESS_KEYS } from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { getErrorMessage } from '@/lib/authErrors'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const STATUS_FILTERS = [
  { value: 'all', label: t('All') },
  { value: 'active', label: t('Active') },
  { value: 'inactive', label: t('Inactive') },
]


/**
 * The firm's roles: search + status filter, one card per role (click → its permission matrix), and,
 * for users allowed to manage roles, create / rename / switch on-off / delete. The built-in role can
 * be renamed and its permissions edited, but it is never deleted or switched off.
 *
 * @param {object} props
 * @param {string} props.basePath - `/dealer` or `/agent`.
 * @param {boolean} props.canManage - `team.manage-roles`.
 */
export function RolesPanel({ basePath, canManage }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [createOpen, setCreateOpen] = useState(false)
  const [editRole, setEditRole] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [switchOffTarget, setSwitchOffTarget] = useState(null)

  const { data: roles = [], isPending, isError, error, refetch } = useQuery({
    queryKey: ACCESS_KEYS.roles,
    queryFn: () => accessService.listRoles(),
  })


  const visibleRoles = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return roles.filter((role) => {
      if (status === 'active' && !role.isActive) return false
      if (status === 'inactive' && role.isActive) return false
      if (!needle) return true
      return `${role.roleName} ${role.description ?? ''}`.toLowerCase().includes(needle)
    })
  }, [roles, search, status])

  const refreshAll = () => queryClient.invalidateQueries({ queryKey: ACCESS_KEYS.all })

  const createMutation = useMutation({
    mutationFn: (payload) => accessService.createRole(payload),
    onSuccess: (role) => {
      refreshAll()
      toast({ title: t('Role created'), description: t('Now choose what this role can open and do.'), variant: 'success' })
      setCreateOpen(false)
      if (role?.roleId) navigate(`${basePath}/roles/${role.roleId}`)
    },
    onError: (err) =>
      toast({ title: t('Could not create role'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ roleId, payload }) => accessService.updateRole(roleId, payload),
    onSuccess: () => {
      refreshAll()
      toast({ title: t('Role updated'), variant: 'success' })
      setEditRole(null)
    },
    onError: (err) =>
      toast({ title: t('Could not update role'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const switchMutation = useMutation({
    mutationFn: ({ roleId, isActive }) => accessService.updateRole(roleId, { isActive }),
    onSuccess: (_role, vars) => {
      toast({
        title: vars.isActive ? t('Role switched on') : t('Role switched off'),
        description: vars.isActive
          ? t('Members with this role get its permissions again.')
          : t('Members with this role cannot use its permissions until you switch it on.'),
        variant: 'success',
      })
      setSwitchOffTarget(null)
      // Returned so the switches stay disabled until the fresh list is in.
      return refreshAll()
    },
    onError: (err) =>
      toast({ title: t('Could not update role'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const deleteMutation = useMutation({
    mutationFn: (roleId) => accessService.deleteRole(roleId),
    onSuccess: () => {
      refreshAll()
      toast({ title: t('Role deleted'), variant: 'success' })
      setDeleteTarget(null)
    },
    onError: (err) => {
      // 409 / 4252: still given to members — the server message says what to do.
      toast({ title: t('Could not delete role'), description: getErrorMessage(err), variant: 'destructive' })
      setDeleteTarget(null)
    },
  })

  const onSwitch = (role, checked) => {
    if (checked) switchMutation.mutate({ roleId: role.roleId, isActive: true })
    else if (role.memberCount > 0) setSwitchOffTarget(role)
    else switchMutation.mutate({ roleId: role.roleId, isActive: false })
  }

  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="font-bold">{t('Could not load roles')}</p>
          <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            {t('Try again')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={t('Search roles…')}
            className="w-full sm:max-w-xs"
          />
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full sm:w-40" aria-label={t('Filter roles')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_FILTERS.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {canManage && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> {t('New role')}
          </Button>
        )}
      </div>

      {isPending ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 w-full rounded-xl" />
          ))}
        </div>
      ) : visibleRoles.length === 0 ? (
        <Card>
          <CardContent className="py-4">
            {roles.length === 0 ? (
              <EmptyState title={t('No roles yet')} description={t('Create a role to choose what your team can open and do.')} />
            ) : (
              <EmptyState title={t('No roles found')} description={t('Try a different search or filter.')} />
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleRoles.map((role) => (
            <RoleCard
              key={role.roleId}
              role={role}
              memberCount={role.memberCount ?? 0}
              to={`${basePath}/roles/${role.roleId}`}
              canManage={canManage}
              switching={switchMutation.isPending}
              onSwitch={(checked) => onSwitch(role, checked)}
              onEdit={() => setEditRole(role)}
              onDelete={() => setDeleteTarget(role)}
            />
          ))}
        </div>
      )}

      <RoleFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        role={null}
        roles={roles}
        onSubmit={(payload) => createMutation.mutateAsync(payload)}
        loading={createMutation.isPending}
      />

      <RoleFormDialog
        open={Boolean(editRole)}
        onOpenChange={(open) => !open && setEditRole(null)}
        role={editRole}
        onSubmit={(payload) => updateMutation.mutateAsync({ roleId: editRole.roleId, payload })}
        loading={updateMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(switchOffTarget)}
        onOpenChange={() => setSwitchOffTarget(null)}
        title={t('Switch off this role?')}
        description={t('{count} member(s) have “{name}”. They lose the permissions it gives until you switch it on again.', {
          count: switchOffTarget?.memberCount ?? 0,
          name: switchOffTarget?.roleName ?? '',
        })}
        confirmLabel={t('Switch off')}
        variant="destructive"
        onConfirm={() => switchMutation.mutate({ roleId: switchOffTarget.roleId, isActive: false })}
        loading={switchMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onOpenChange={() => setDeleteTarget(null)}
        title={t('Delete role')}
        description={t('Delete “{name}”? This cannot be undone.', { name: deleteTarget?.roleName ?? '' })}
        confirmLabel={t('Delete')}
        variant="destructive"
        onConfirm={() => deleteMutation.mutate(deleteTarget.roleId)}
        loading={deleteMutation.isPending}
      />
    </div>
  )
}

function RoleCard({ role, memberCount, to, canManage, switching, onSwitch, onEdit, onDelete }) {
  const pageCount = role.pageCount ?? 0
  const actionCount = role.actionCount ?? 0
  return (
    <Card
      className={cn(
        'relative flex flex-col transition-shadow hover:shadow-md focus-within:ring-2 focus-within:ring-ring',
        !role.isActive && 'bg-muted/40'
      )}
    >
      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            {/* The whole card opens the role (stretched link); the buttons sit above it. */}
            <Link
              to={to}
              className="block truncate font-semibold after:absolute after:inset-0 after:rounded-xl after:content-[''] focus:outline-none"
            >
              {role.roleName}
            </Link>
            {(role.builtIn || !role.isActive) && (
              <div className="flex flex-wrap gap-1.5">
                {role.builtIn && (
                  <Badge variant="secondary" className="normal-case">
                    <ShieldCheck className="mr-1 h-3 w-3" /> {t('Built-in')}
                  </Badge>
                )}
                {!role.isActive && (
                  <Badge variant="warning" className="normal-case">
                    {t('Inactive')}
                  </Badge>
                )}
              </div>
            )}
          </div>

          {canManage && (
            <div className="relative z-10 flex shrink-0 items-center gap-1">
              {!role.builtIn && (
                <Switch
                  checked={role.isActive}
                  disabled={switching}
                  onCheckedChange={onSwitch}
                  aria-label={t('Switch “{name}” on or off', { name: role.roleName })}
                  title={role.isActive ? t('On') : t('Off')}
                  className="mr-1"
                />
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={onEdit}
                aria-label={t('Edit role')}
                title={t('Edit role')}
              >
                <Edit className="h-4 w-4" />
              </Button>
              {!role.builtIn && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={onDelete}
                  aria-label={t('Delete role')}
                  title={t('Delete role')}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              )}
            </div>
          )}
        </div>

        {role.description && <p className="line-clamp-2 text-sm text-muted-foreground">{role.description}</p>}

        <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
          <Badge variant="outline" className="normal-case">
            {memberCount === 1 ? t('{count} member', { count: memberCount }) : t('{count} members', { count: memberCount })}
          </Badge>
          <Badge variant="outline" className="normal-case">
            {pageCount === 1 ? t('{count} page', { count: pageCount }) : t('{count} pages', { count: pageCount })}
          </Badge>
          <Badge variant="outline" className="normal-case">
            {actionCount === 1 ? t('{count} action', { count: actionCount }) : t('{count} actions', { count: actionCount })}
          </Badge>
        </div>
      </CardContent>
    </Card>
  )
}
