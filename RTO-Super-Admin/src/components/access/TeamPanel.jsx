import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Crown, KeyRound, MoreVertical, Phone, Trash2, UserCheck, UserMinus, UserPlus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/common/EmptyState'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { AddMemberDialog } from '@/components/access/AddMemberDialog'
import { ACCESS_KEYS, teamWords } from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { dealerUserService } from '@/services/dealerUserService'
import { agentUserService } from '@/services/agentUserService'
import { useAccess } from '@/hooks/useAccess'
import { getErrorMessage } from '@/lib/authErrors'
import { getInitials } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const memberName = (member) => member?.userName || member?.emailId || member?.mobileNo || t('Team member')

/**
 * The firm's team (owners first), used by Settings (Employees / Staff) and by Roles & Permissions
 * (Team). Per member: their role, a role picker for users allowed to give roles, a link to their
 * one-off permissions, and a menu to make them an owner, take their owner access away, turn their
 * access off or on (owners only) or remove them from the firm. A member whose access is off cannot
 * log in, and every session of theirs ends within seconds. "Add" opens the add-member steps (email code → details → access).
 * Owners always have full access and nobody changes their own access, so those rows have no picker.
 *
 * @param {object} props
 * @param {string} props.basePath - `/dealer` or `/agent`.
 */
export function TeamPanel({ basePath }) {
  const app = basePath === '/agent' ? 'AGENT' : 'DEALER'
  const words = teamWords(app)
  const queryClient = useQueryClient()
  const { can, loaded, isOwner } = useAccess()
  // Editing waits for the rights, so buttons never show and then vanish.
  const canAssign = loaded && can('team', 'assign-roles')
  const canView = loaded && can('team', 'view')
  const canAdd = loaded && can('team', 'add-member')
  const canRemove = loaded && can('team', 'remove-member')
  const canManageOwners = loaded && isOwner

  const [adding, setAdding] = useState(false)
  const [pendingChange, setPendingChange] = useState(null) // { member, role } awaiting confirmation
  const [ownerChange, setOwnerChange] = useState(null) // { member, isOwner } awaiting confirmation
  const [accessChange, setAccessChange] = useState(null) // { member, isActive } awaiting confirmation
  const [removeTarget, setRemoveTarget] = useState(null)

  const { data: members = [], isPending, isError, error, refetch } = useQuery({
    queryKey: ACCESS_KEYS.members,
    queryFn: () => accessService.listMembers(),
  })

  const { data: roles = [] } = useQuery({
    queryKey: ACCESS_KEYS.roles,
    queryFn: () => accessService.listRoles(),
  })
  const builtInName = roles.find((role) => role.builtIn)?.roleName ?? words.builtIn

  // The task assignee lists read the firm's links, so they refresh too.
  const refreshTeam = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ACCESS_KEYS.all }),
      queryClient.invalidateQueries({ queryKey: [app === 'AGENT' ? 'agent-wise-users' : 'dealer-wise-users'] }),
    ])

  const roleMutation = useMutation({
    // The built-in role is sent as null ("no role").
    mutationFn: ({ member, role }) => accessService.setMemberRole(member.memberId, role.builtIn ? null : role.roleId),
    onSuccess: (_result, { member, role }) => {
      toast({
        title: t('Role changed'),
        description: t('{name} now has the role “{role}”.', { name: memberName(member), role: role.roleName }),
        variant: 'success',
      })
      setPendingChange(null)
      return refreshTeam()
    },
    onError: (err) => {
      toast({ title: t('Could not change role'), description: getErrorMessage(err), variant: 'destructive' })
      setPendingChange(null)
    },
  })

  const ownerMutation = useMutation({
    mutationFn: ({ member, isOwner: makeOwner }) => accessService.setMemberOwner(member.memberId, makeOwner),
    onSuccess: (_result, { member, isOwner: madeOwner }) => {
      toast({
        title: madeOwner ? t('Owner added') : t('Owner access removed'),
        description: madeOwner
          ? t('{name} is now an owner.', { name: memberName(member) })
          : t('{name} now has the role “{role}”.', { name: memberName(member), role: builtInName }),
        variant: 'success',
      })
      setOwnerChange(null)
      return refreshTeam()
    },
    onError: (err) => {
      toast({ title: t('Could not change owner access'), description: getErrorMessage(err), variant: 'destructive' })
      setOwnerChange(null)
    },
  })

  const activeMutation = useMutation({
    mutationFn: ({ member, isActive }) => accessService.setMemberActive(member.memberId, isActive),
    onSuccess: (_result, { member, isActive }) => {
      toast({
        title: isActive ? t('Access turned on') : t('Access turned off'),
        description: isActive
          ? t('{name} can log in again.', { name: memberName(member) })
          : t('{name} is signed out on every device.', { name: memberName(member) }),
        variant: 'success',
      })
      setAccessChange(null)
      return refreshTeam()
    },
    onError: (err) => {
      toast({ title: t('Could not change access'), description: getErrorMessage(err), variant: 'destructive' })
      setAccessChange(null)
    },
  })

  const removeMutation = useMutation({
    mutationFn: (member) =>
      app === 'AGENT' ? agentUserService.remove(member.memberId) : dealerUserService.remove(member.memberId),
    onSuccess: (_result, member) => {
      toast({ title: t('{name} was removed', { name: memberName(member) }), variant: 'success' })
      setRemoveTarget(null)
      return refreshTeam()
    },
    onError: (err) => {
      toast({ title: t('Could not remove'), description: getErrorMessage(err), variant: 'destructive' })
      setRemoveTarget(null)
    },
  })

  const pickRole = (member, roleId) => {
    if (roleId === member.roleId) return
    const role = roles.find((item) => item.roleId === roleId)
    if (!role) return
    if ((member.overrideCount ?? 0) > 0) setPendingChange({ member, role })
    else roleMutation.mutate({ member, role })
  }

  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="font-bold">{t('Could not load the team')}</p>
          <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            {t('Try again')}
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (isPending) {
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Crown className="mt-0.5 h-4 w-4 shrink-0 text-success" />
          {canManageOwners
            ? t('Owners have full access. To add an owner, add a person as “Owner”, or open ⋮ on a member and choose “Make owner”.')
            : t('Owners have full access. Only an owner can add or change owners.')}
        </p>
        {canAdd && (
          <Button size="sm" onClick={() => setAdding(true)} className="w-full sm:w-auto">
            <UserPlus className="h-4 w-4" /> {words.add}
          </Button>
        )}
      </div>

      {!canAssign && (
        <p className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          {t('You can see the team, but you cannot change roles.')}
        </p>
      )}

      {members.length === 0 ? (
        <Card>
          <CardContent className="py-4">
            <EmptyState title={t('No team members')} description={t('Add a team member to give them a login and a role.')} />
          </CardContent>
        </Card>
      ) : (
        members.map((member) => (
          <MemberRow
            key={member.memberId}
            member={member}
            roles={roles}
            canAssign={canAssign}
            canView={canView}
            canManageOwners={canManageOwners}
            canRemove={canRemove}
            to={`${basePath}/team/${member.memberId}`}
            saving={roleMutation.isPending && roleMutation.variables?.member?.memberId === member.memberId}
            onPickRole={(roleId) => pickRole(member, roleId)}
            onOwner={(makeOwner) => setOwnerChange({ member, isOwner: makeOwner })}
            onAccess={(isActive) => setAccessChange({ member, isActive })}
            onRemove={() => setRemoveTarget(member)}
          />
        ))
      )}

      <AddMemberDialog
        open={adding}
        onOpenChange={setAdding}
        app={app}
        canMakeOwner={canManageOwners}
        canPickRole={canAssign}
        onAdded={() => {
          setAdding(false)
          refreshTeam()
        }}
      />

      <ConfirmModal
        open={Boolean(pendingChange)}
        onOpenChange={() => setPendingChange(null)}
        title={t('Change role?')}
        description={t('Give {name} the role “{role}”? Their one-off changes will be removed.', {
          name: memberName(pendingChange?.member),
          role: pendingChange?.role?.roleName ?? '',
        })}
        confirmLabel={t('Change role')}
        onConfirm={() => roleMutation.mutate(pendingChange)}
        loading={roleMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(ownerChange)}
        onOpenChange={() => setOwnerChange(null)}
        title={
          ownerChange?.isOwner
            ? t('Make {name} an owner?', { name: memberName(ownerChange?.member) })
            : t('Take away owner access?')
        }
        description={
          ownerChange?.isOwner
            ? t('An owner sees every page and amount, and manages the team, roles and other owners.')
            : t('{name} stops being an owner and gets the role “{role}”. You can give them another role after.', {
                name: memberName(ownerChange?.member),
                role: builtInName,
              })
        }
        confirmLabel={ownerChange?.isOwner ? t('Make owner') : t('Take away')}
        variant={ownerChange?.isOwner ? 'default' : 'destructive'}
        onConfirm={() => ownerMutation.mutate(ownerChange)}
        loading={ownerMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(accessChange)}
        onOpenChange={() => setAccessChange(null)}
        title={
          accessChange?.isActive
            ? t('Turn on access for {name}?', { name: memberName(accessChange?.member) })
            : t('Turn off access for {name}?', { name: memberName(accessChange?.member) })
        }
        description={
          accessChange?.isActive
            ? t('{name} can log in again with their email or mobile number and password.', {
                name: memberName(accessChange?.member),
              })
            : t('{name} is signed out on every device within 15 seconds and cannot log in until you turn access back on. Their role and permissions are kept.', {
                name: memberName(accessChange?.member),
              })
        }
        confirmLabel={accessChange?.isActive ? t('Turn on') : t('Turn off')}
        variant={accessChange?.isActive ? 'default' : 'destructive'}
        onConfirm={() => activeMutation.mutate(accessChange)}
        loading={activeMutation.isPending}
      />

      <ConfirmModal
        open={Boolean(removeTarget)}
        onOpenChange={() => setRemoveTarget(null)}
        title={t('Remove from the firm?')}
        description={t('Remove {name} from your firm? Their login will no longer be linked to you.', {
          name: memberName(removeTarget),
        })}
        confirmLabel={t('Remove')}
        variant="destructive"
        onConfirm={() => removeMutation.mutate(removeTarget)}
        loading={removeMutation.isPending}
      />
    </div>
  )
}

function MemberRow({
  member, roles, canAssign, canView, canManageOwners, canRemove, to, saving, onPickRole, onOwner, onAccess, onRemove,
}) {
  const name = memberName(member)
  const overrides = member.overrideCount ?? 0
  // Switched-off roles can't be given; the member's current role stays listed so the picker shows it.
  const options = roles.filter((role) => role.isActive || role.roleId === member.roleId)
  const showPicker = canAssign && !member.isOwner
  const currentRole = roles.find((role) => role.roleId === member.roleId)
  // Shown in the picker even before the roles list has loaded.
  const currentLabel =
    currentRole && !currentRole.isActive
      ? t('{name} (switched off)', { name: currentRole.roleName })
      : (currentRole?.roleName ?? member.roleName)

  // Nobody changes their own access; an owner must lose owner access before being removed. Only
  // owners turn access off or on (for members and other owners alike).
  const ownerAction = canManageOwners && !member.isYou
  const accessAction = canManageOwners && !member.isYou
  const accessOff = member.isActive === false
  const removeAction = canRemove && !member.isYou && !member.isOwner

  return (
    <Card className={cn(accessOff && 'border-dashed bg-muted/30')}>
      <CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <Avatar className={cn('h-10 w-10', accessOff && 'opacity-50 grayscale')}>
            <AvatarFallback className="gradient-bg text-xs text-primary-foreground">{getInitials(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="truncate font-medium">{name}</p>
              {member.isOwner && (
                <Badge variant="success" className="normal-case">
                  <Crown className="mr-1 h-3 w-3" /> {t('Owner')}
                </Badge>
              )}
              {member.isYou && (
                <Badge variant="secondary" className="normal-case">
                  {t('You')}
                </Badge>
              )}
              {accessOff && (
                <Badge variant="destructive" className="normal-case">
                  <Ban className="mr-1 h-3 w-3" /> {t('Access off')}
                </Badge>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
              {member.emailId && member.emailId !== name && <span className="truncate">{member.emailId}</span>}
              {member.mobileNo && (
                <span className="flex items-center gap-1">
                  <Phone className="h-3 w-3" /> {member.mobileNo}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {member.isOwner ? (
                <span className="text-xs text-muted-foreground">{t('Owner has full access')}</span>
              ) : (
                !showPicker &&
                member.roleName && (
                  <Badge variant="outline" className="normal-case">
                    {member.roleName}
                  </Badge>
                )
              )}
              {overrides > 0 && (
                <Badge variant="warning" className="normal-case">
                  {overrides === 1
                    ? t('{count} one-off change', { count: overrides })
                    : t('{count} one-off changes', { count: overrides })}
                </Badge>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-start md:shrink-0">
          {showPicker && (
            <div className="space-y-1 sm:w-60">
              <Select value={member.roleId ?? undefined} onValueChange={onPickRole} disabled={member.isYou || saving}>
                <SelectTrigger aria-label={t('Role of {name}', { name })}>
                  <SelectValue placeholder={t('Choose a role')}>{currentLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {options.map((role) => (
                    <SelectItem key={role.roleId} value={role.roleId} disabled={!role.isActive}>
                      {role.isActive ? role.roleName : t('{name} (switched off)', { name: role.roleName })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {member.isYou && (
                <p className="text-xs text-muted-foreground">{t('You cannot change your own role.')}</p>
              )}
            </div>
          )}

          <div className="flex gap-2">
            {member.isOwner || !canView ? (
              <Button
                variant="outline"
                disabled
                title={member.isOwner ? t('Owner has full access') : undefined}
                className="flex-1 sm:flex-none"
              >
                <KeyRound className="h-4 w-4" /> {t('Permissions')}
              </Button>
            ) : (
              <Button variant="outline" asChild className="flex-1 sm:flex-none">
                <Link to={to}>
                  <KeyRound className="h-4 w-4" /> {t('Permissions')}
                </Link>
              </Button>
            )}

            {(ownerAction || accessAction || removeAction) && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t('More for {name}', { name })}>
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {ownerAction &&
                    (member.isOwner ? (
                      <DropdownMenuItem onSelect={() => onOwner(false)}>
                        <UserMinus className="mr-2 h-4 w-4" /> {t('Take away owner access')}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onSelect={() => onOwner(true)}>
                        <Crown className="mr-2 h-4 w-4" /> {t('Make owner')}
                      </DropdownMenuItem>
                    ))}
                  {accessAction &&
                    (accessOff ? (
                      <DropdownMenuItem onSelect={() => onAccess(true)}>
                        <UserCheck className="mr-2 h-4 w-4" /> {t('Turn on access')}
                      </DropdownMenuItem>
                    ) : (
                      <DropdownMenuItem onSelect={() => onAccess(false)} className="text-destructive focus:text-destructive">
                        <Ban className="mr-2 h-4 w-4" /> {t('Turn off access')}
                      </DropdownMenuItem>
                    ))}
                  {(ownerAction || accessAction) && removeAction && <DropdownMenuSeparator />}
                  {removeAction && (
                    <DropdownMenuItem onSelect={onRemove} className="text-destructive focus:text-destructive">
                      <Trash2 className="mr-2 h-4 w-4" /> {t('Remove from the firm')}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
