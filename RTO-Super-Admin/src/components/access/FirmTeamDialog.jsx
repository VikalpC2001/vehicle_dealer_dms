import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Ban, Crown, Phone, UserCheck, UserMinus, UserPlus } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ConfirmModal } from '@/components/modals/ConfirmModal'
import { AddMemberForm } from '@/components/access/AddMemberDialog'
import { ACCESS_KEYS } from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { getErrorMessage } from '@/lib/authErrors'
import { cn, getInitials } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const memberName = (member) => member?.userName || member?.emailId || t('Team member')

/**
 * Super admin: one firm's logins and owners (Dealers and Agents pages). Lists every login of the
 * firm, makes a login an owner or takes it away, turns a login's access off or on (a firm keeps at
 * least one owner whose access is on), and adds a login
 * (email code → details → owner or built-in role). Roles beyond the built-in one are the firm's own
 * business, so they are not offered here.
 *
 * @param {object} props
 * @param {{ kind: 'dealer' | 'agent', firmId: string, firmName?: string } | null} props.firm - Null = closed.
 * @param {() => void} props.onClose
 */
export function FirmTeamDialog({ firm, onClose }) {
  return (
    <Dialog open={Boolean(firm)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {firm && <FirmTeam firm={firm} />}
      </DialogContent>
    </Dialog>
  )
}

function FirmTeam({ firm }) {
  const { kind, firmId } = firm
  const app = kind === 'agent' ? 'AGENT' : 'DEALER'
  const queryClient = useQueryClient()
  const [adding, setAdding] = useState(false)
  const [ownerChange, setOwnerChange] = useState(null) // { member, isOwner }
  const [accessChange, setAccessChange] = useState(null) // { member, isActive }
  const queryKey = ACCESS_KEYS.adminFirmMembers(kind, firmId)

  const { data: members = [], isPending, isError, error, refetch } = useQuery({
    queryKey,
    queryFn: () => accessService.adminListFirmMembers(kind, firmId),
  })
  // Only owners whose access is on count: a firm must keep at least one of them.
  const activeOwners = members.filter((member) => member.isOwner && member.isActive !== false).length

  const ownerMutation = useMutation({
    mutationFn: ({ member, isOwner }) => accessService.adminSetFirmMemberOwner(kind, firmId, member.memberId, isOwner),
    onSuccess: (_result, { member, isOwner }) => {
      toast({
        title: isOwner ? t('Owner added') : t('Owner access removed'),
        description: isOwner ? t('{name} is now an owner.', { name: memberName(member) }) : undefined,
        variant: 'success',
      })
      setOwnerChange(null)
      return queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      toast({ title: t('Could not change owner access'), description: getErrorMessage(err), variant: 'destructive' })
      setOwnerChange(null)
    },
  })

  const activeMutation = useMutation({
    mutationFn: ({ member, isActive }) =>
      accessService.adminSetFirmMemberActive(kind, firmId, member.memberId, isActive),
    onSuccess: (_result, { member, isActive }) => {
      toast({
        title: isActive ? t('Access turned on') : t('Access turned off'),
        description: isActive
          ? t('{name} can log in again.', { name: memberName(member) })
          : t('{name} is signed out on every device.', { name: memberName(member) }),
        variant: 'success',
      })
      setAccessChange(null)
      return queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      toast({ title: t('Could not change access'), description: getErrorMessage(err), variant: 'destructive' })
      setAccessChange(null)
    },
  })

  if (adding) {
    return (
      <>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Button variant="ghost" size="icon" className="-ml-2 h-8 w-8" onClick={() => setAdding(false)} aria-label={t('Back')}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            {t('Add login')}
          </DialogTitle>
          <DialogDescription>{t('A new login for {name}.', { name: firm.firmName ?? '' })}</DialogDescription>
        </DialogHeader>
        <AddMemberForm
          app={app}
          admin={{ kind, firmId }}
          canMakeOwner
          ownerFirst={activeOwners === 0}
          onCancel={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            queryClient.invalidateQueries({ queryKey })
          }}
        />
      </>
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('Logins and owners')}</DialogTitle>
        <DialogDescription>
          {t('Who can sign in to {name}. Owners have full access and can add other owners.', { name: firm.firmName ?? '' })}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        {isError ? (
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-sm text-muted-foreground">{getErrorMessage(error)}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : isPending ? (
          [0, 1].map((i) => <Skeleton key={i} className="h-16 w-full rounded-lg" />)
        ) : members.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            {t('No logins yet. Add the first owner.')}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {members.map((member) => {
              const name = memberName(member)
              const accessOff = member.isActive === false
              // A firm keeps at least one owner whose access is on.
              const lastOwner = member.isOwner && !accessOff && activeOwners <= 1
              const lastOwnerHint = lastOwner ? t('A firm needs at least one owner whose access is on.') : undefined
              return (
                <li
                  key={member.memberId}
                  className={cn(
                    'flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between',
                    accessOff && 'bg-muted/30'
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar className={cn('h-9 w-9', accessOff && 'opacity-50 grayscale')}>
                      <AvatarFallback className="gradient-bg text-xs text-primary-foreground">{getInitials(name)}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-medium">{name}</p>
                        {member.isOwner ? (
                          <Badge variant="success" className="normal-case">
                            <Crown className="mr-1 h-3 w-3" /> {t('Owner')}
                          </Badge>
                        ) : (
                          member.roleName && (
                            <Badge variant="outline" className="normal-case">
                              {member.roleName}
                            </Badge>
                          )
                        )}
                        {accessOff && (
                          <Badge variant="destructive" className="normal-case">
                            <Ban className="mr-1 h-3 w-3" /> {t('Access off')}
                          </Badge>
                        )}
                      </div>
                      <p className="flex flex-wrap items-center gap-x-2 truncate text-xs text-muted-foreground">
                        <span className="truncate">{member.emailId}</span>
                        {member.mobileNo && (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {member.mobileNo}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {member.isOwner ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={lastOwner}
                        title={lastOwnerHint}
                        onClick={() => setOwnerChange({ member, isOwner: false })}
                      >
                        <UserMinus className="h-4 w-4" /> {t('Remove owner')}
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => setOwnerChange({ member, isOwner: true })}>
                        <Crown className="h-4 w-4" /> {t('Make owner')}
                      </Button>
                    )}
                    {accessOff ? (
                      <Button variant="outline" size="sm" onClick={() => setAccessChange({ member, isActive: true })}>
                        <UserCheck className="h-4 w-4" /> {t('Turn on')}
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={lastOwner}
                        title={lastOwnerHint}
                        className="text-destructive hover:text-destructive"
                        onClick={() => setAccessChange({ member, isActive: false })}
                      >
                        <Ban className="h-4 w-4" /> {t('Turn off')}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <Button className="w-full" onClick={() => setAdding(true)}>
          <UserPlus className="h-4 w-4" /> {t('Add login')}
        </Button>
      </div>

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
            : t('{name} stops being an owner and gets the firm’s built-in role.', { name: memberName(ownerChange?.member) })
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
    </>
  )
}
