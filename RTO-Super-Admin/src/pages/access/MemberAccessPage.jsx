import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowLeft, ChevronDown, Crown, Info, Loader2 } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyState } from '@/components/common/EmptyState'
import {
  ACCESS_ERRORS,
  ACCESS_KEYS,
  accessBasePath,
  catalogLabel,
  catalogPages,
  isNotFound,
} from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { useAuth } from '@/context/AuthContext'
import { useAccess } from '@/hooks/useAccess'
import { getErrorMessage } from '@/lib/authErrors'
import { cn, getInitials } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t, tn } from '@/i18n'

const AS_ROLE = 'role'
const ALLOW = 'allow'
const DENY = 'deny'

const memberName = (member) => member?.userName || member?.emailId || member?.mobileNo || t('Team member')

/** Stored overrides as `{ [actionId]: boolean }`. */
const toOverrideMap = (overrides) => Object.fromEntries((overrides ?? []).map((o) => [o.actionId, o.allowed]))

/**
 * What the member's role gives: the pages it opens and each action's default. A switched-off role
 * gives nothing (same rule as the server).
 */
function roleDefaults(role) {
  const pages = new Set()
  const actions = new Map()
  if (!role?.isActive) return { pages, actions }
  for (const page of role.pages ?? []) {
    if (!page.canAccess) continue
    pages.add(page.pageId)
    for (const action of page.actions ?? []) actions.set(action.actionId, action.allowed === true)
  }
  return { pages, actions }
}

/**
 * One member's permissions (`/dealer/team/:memberId`, `/agent/team/:memberId`): for every action a
 * three-way choice — as the role says, always allow, or always deny. These one-off changes apply to
 * this member only. The owner always has full access (nothing to edit); a member cannot change their
 * own permissions; editing needs `team.assign-roles`. Saving sends only what changed.
 */
export default function MemberAccessPage() {
  const { memberId } = useParams()
  const { user } = useAuth()
  const { can, loaded } = useAccess()
  const basePath = accessBasePath(user?.role)

  const memberQuery = useQuery({
    queryKey: ACCESS_KEYS.member(memberId),
    queryFn: () => accessService.getMember(memberId),
    enabled: Boolean(memberId),
    retry: (count, error) => !isNotFound(error, ACCESS_ERRORS.MEMBER_NOT_FOUND) && count < 2,
  })
  const detail = memberQuery.data
  const member = detail?.member
  const needsEditor = Boolean(member && !member.isOwner)

  const catalogQuery = useQuery({
    queryKey: ACCESS_KEYS.catalog,
    queryFn: () => accessService.getCatalog(),
    enabled: needsEditor,
  })

  const roleQuery = useQuery({
    queryKey: ACCESS_KEYS.role(member?.roleId),
    queryFn: () => accessService.getRole(member.roleId),
    enabled: needsEditor && Boolean(member?.roleId),
  })

  const canAssign = loaded && can('team', 'assign-roles')
  const readOnlyReason = !member
    ? null
    : member.isYou
      ? t('You cannot change your own role or permissions. Ask your firm owner.')
      : loaded && !canAssign
        ? t('You can see these permissions, but you cannot change them.')
        : null

  const backButton = (
    <Button variant="ghost" size="sm" className="mb-1 -ml-2 h-7 px-2 text-muted-foreground" asChild>
      <Link to={`${basePath}/roles?tab=team`}>
        <ArrowLeft className="h-4 w-4" /> {t('Team')}
      </Link>
    </Button>
  )

  if (memberQuery.isError && isNotFound(memberQuery.error, ACCESS_ERRORS.MEMBER_NOT_FOUND)) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="py-4">
            <EmptyState title={t('Team member not found')} description={t('This person may have been removed from the team.')} />
          </CardContent>
        </Card>
      </div>
    )
  }

  const loadError = memberQuery.isError
    ? memberQuery.error
    : catalogQuery.isError
      ? catalogQuery.error
      : roleQuery.isError
        ? roleQuery.error
        : null
  if (loadError) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-bold">{t('Could not load these permissions')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(loadError)}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                memberQuery.refetch()
                if (needsEditor) {
                  catalogQuery.refetch()
                  roleQuery.refetch()
                }
              }}
            >
              {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const role = roleQuery.data
  // A non-owner always has a role (the built-in one when none was given); without one, the role
  // gives nothing and only one-off allows apply.
  const ready = needsEditor && Boolean(catalogQuery.data) && (Boolean(role) || !member.roleId)
  const name = memberName(member)

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        {backButton}
        {member ? (
          <div className="flex items-start gap-3">
            <Avatar className="h-12 w-12">
              <AvatarFallback className="gradient-bg text-sm text-primary-foreground">{getInitials(name)}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="min-w-0 break-words text-2xl font-bold md:text-3xl">{name}</h1>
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
              </div>
              {member.emailId && member.emailId !== name && (
                <p className="truncate text-sm text-muted-foreground">{member.emailId}</p>
              )}
              {!member.isOwner && member.roleName && (
                <div className="flex flex-wrap items-center gap-1.5 text-sm">
                  <span className="text-muted-foreground">
                    {tn('Role: {name}', {
                      name: (
                        <Link
                          to={`${basePath}/roles/${member.roleId}`}
                          className="font-medium text-primary underline-offset-4 hover:underline"
                        >
                          {member.roleName}
                        </Link>
                      ),
                    })}
                  </span>
                  {member.builtInRole && (
                    <Badge variant="secondary" className="normal-case">
                      {t('Built-in')}
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <Skeleton className="h-12 w-12 rounded-full" />
            <div className="space-y-2">
              <Skeleton className="h-8 w-56" />
              <Skeleton className="h-4 w-40" />
            </div>
          </div>
        )}
      </motion.div>

      {member?.isOwner ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-success/10">
              <Crown className="h-7 w-7 text-success" />
            </div>
            <p className="text-lg font-bold">{t('The owner always has full access')}</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {t('The owner always has full access. Roles and one-off permissions do not apply.')}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {member && (
            <Notice>
              {t('One-off changes apply to this member only, on top of their role. Giving them another role removes these changes.')}
            </Notice>
          )}
          {role && !role.isActive && (
            <Notice tone="warning">
              {t('Their role “{name}” is switched off, so it gives no access. Only what you allow here applies.', {
                name: role.roleName,
              })}
            </Notice>
          )}
          {readOnlyReason && <Notice>{readOnlyReason}</Notice>}

          {ready ? (
            <MemberOverridesEditor
              key={memberId}
              memberId={memberId}
              detail={detail}
              role={role}
              catalog={catalogQuery.data}
              canEdit={canAssign && !member.isYou}
            />
          ) : (
            <div className="space-y-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-48 w-full rounded-xl" />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Notice({ tone = 'info', children }) {
  const Icon = tone === 'warning' ? AlertTriangle : Info
  return (
    <div
      className={cn(
        'flex items-start gap-3 rounded-lg border px-4 py-3 text-sm',
        tone === 'warning' ? 'border-warning/30 bg-warning/10' : 'border-border bg-muted/40'
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', tone === 'warning' ? 'text-warning' : 'text-muted-foreground')} />
      <p className="text-foreground">{children}</p>
    </div>
  )
}

/**
 * The editable list. It keeps the member state it was loaded with (`base`), so a background refetch
 * never throws away the user's edits; only Save and Discard replace it.
 */
function MemberOverridesEditor({ memberId, detail, role, catalog, canEdit }) {
  const queryClient = useQueryClient()
  const [base, setBase] = useState(() => ({ overrides: toOverrideMap(detail.overrides), effective: detail.effective }))
  const [draft, setDraft] = useState(base.overrides)
  const [collapsed, setCollapsed] = useState([])

  const defaults = useMemo(() => roleDefaults(role), [role])
  const actionIds = useMemo(
    () => catalogPages(catalog).flatMap((page) => page.actions.map((a) => a.actionId)),
    [catalog]
  )

  // Only what changed, for actions of the firm's catalog: true / false, or null = back to the role.
  const diff = useMemo(
    () =>
      actionIds
        .filter((id) => base.overrides[id] !== draft[id])
        .map((id) => ({ actionId: id, allowed: draft[id] === undefined ? null : draft[id] })),
    [actionIds, base.overrides, draft]
  )
  const changes = diff.length
  const draftOverrideCount = actionIds.filter((id) => draft[id] !== undefined).length

  useEffect(() => {
    if (!canEdit || changes === 0) return undefined
    const onBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [canEdit, changes])

  const saveMutation = useMutation({
    mutationFn: () => accessService.saveMemberOverrides(memberId, diff),
    onSuccess: (saved) => {
      if (saved?.member) {
        const next = { overrides: toOverrideMap(saved.overrides), effective: saved.effective }
        setBase(next)
        setDraft(next.overrides)
        queryClient.setQueryData(ACCESS_KEYS.member(memberId), saved)
      }
      queryClient.invalidateQueries({ queryKey: ACCESS_KEYS.all })
      toast({ title: t('Permissions saved'), description: t('The changes apply to this member straight away.'), variant: 'success' })
    },
    onError: (err) =>
      toast({ title: t('Could not save permissions'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const setChoice = (actionId, choice) =>
    setDraft((prev) => {
      const next = { ...prev }
      if (choice === AS_ROLE) delete next[actionId]
      else next[actionId] = choice === ALLOW
      return next
    })

  const toggleCollapsed = (moduleId) =>
    setCollapsed((prev) => (prev.includes(moduleId) ? prev.filter((id) => id !== moduleId) : [...prev, moduleId]))

  const modules = catalog.filter((module) => module.pages?.length > 0)
  if (modules.length === 0) {
    return (
      <Card>
        <CardContent className="py-4">
          <EmptyState title={t('No permissions to set')} description={t('There are no pages to give yet.')} />
        </CardContent>
      </Card>
    )
  }

  const saving = saveMutation.isPending

  return (
    <div className="space-y-4">
      {modules.map((module) => {
        const open = !collapsed.includes(module.moduleId)
        const moduleChanges = module.pages.reduce(
          (sum, page) => sum + page.actions.filter((a) => draft[a.actionId] !== undefined).length,
          0
        )
        return (
          <Card key={module.moduleId} className="overflow-hidden">
            <button
              type="button"
              onClick={() => toggleCollapsed(module.moduleId)}
              aria-expanded={open}
              aria-controls={`member-module-${module.moduleId}`}
              className="flex w-full items-center gap-2 border-b border-border px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer"
            >
              <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
              <span className="truncate font-semibold">{catalogLabel(module)}</span>
              {moduleChanges > 0 && (
                <Badge variant="warning" className="normal-case">
                  {moduleChanges === 1
                    ? t('{count} one-off change', { count: moduleChanges })
                    : t('{count} one-off changes', { count: moduleChanges })}
                </Badge>
              )}
            </button>

            {open && (
              <div id={`member-module-${module.moduleId}`} className="divide-y divide-border">
                {module.pages.map((page) => (
                  <MemberPageRow
                    key={page.pageId}
                    page={page}
                    fromRole={base.effective?.pages?.[page.code]?.grantedByRole === true}
                    defaults={defaults}
                    draft={draft}
                    canEdit={canEdit}
                    onChoice={setChoice}
                  />
                ))}
              </div>
            )}
          </Card>
        )
      })}

      {canEdit && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {changes === 0
                ? t('No unsaved changes')
                : changes === 1
                  ? t('{count} unsaved change', { count: changes })
                  : t('{count} unsaved changes', { count: changes })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="ghost"
                className="flex-1 sm:flex-none"
                disabled={draftOverrideCount === 0 || saving}
                onClick={() => setDraft({})}
              >
                {t('Back to role for all')}
              </Button>
              <Button
                variant="outline"
                className="flex-1 sm:flex-none"
                disabled={changes === 0 || saving}
                onClick={() => setDraft(base.overrides)}
              >
                {t('Discard')}
              </Button>
              <Button className="flex-1 sm:flex-none" disabled={changes === 0 || saving} onClick={() => saveMutation.mutate()}>
                {saving ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> {t('Saving…')}
                  </>
                ) : (
                  t('Save')
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MemberPageRow({ page, fromRole, defaults, draft, canEdit, onChoice }) {
  // Same rule as the server: a page the role does not open is opened only by a one-off "Allow".
  const oneOff = !fromRole && page.actions.some((a) => draft[a.actionId] === true)
  return (
    <div className="space-y-3 px-4 py-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{catalogLabel(page)}</p>
          {page.route === null && (
            <p className="text-xs text-muted-foreground">
              {page.code === 'rto-receipt' ? t('Part of the assignment page') : t('Part of the vehicle page')}
            </p>
          )}
        </div>
        {fromRole ? (
          <Badge variant="success" className="normal-case">
            {t('From role')}
          </Badge>
        ) : oneOff ? (
          <Badge variant="warning" className="normal-case">
            {t('One-off')}
          </Badge>
        ) : (
          <Badge variant="outline" className="normal-case text-muted-foreground">
            {t('No access')}
          </Badge>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {page.actions.map((action) => {
          const override = draft[action.actionId]
          const roleAllows = fromRole && defaults.actions.get(action.actionId) === true
          const value = override === undefined ? AS_ROLE : override ? ALLOW : DENY
          const isField = action.kind === 'FIELD'
          return (
            <div
              key={action.actionId}
              className={cn(
                'flex flex-col gap-2 rounded-lg border px-3 py-2 sm:flex-row sm:items-center sm:justify-between',
                override === undefined ? 'border-border' : 'border-primary/40 bg-primary/5'
              )}
            >
              <div className="min-w-0 text-sm">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span>{catalogLabel(action)}</span>
                  {isField && (
                    <Badge variant="warning" className="px-1.5 py-0 text-[10px] normal-case">
                      {t('Money')}
                    </Badge>
                  )}
                </span>
                {isField && <span className="block text-xs text-muted-foreground">{t('Shows the amount')}</span>}
              </div>
              <Select value={value} onValueChange={(choice) => onChoice(action.actionId, choice)} disabled={!canEdit}>
                <SelectTrigger
                  className="h-9 w-full sm:w-52"
                  aria-label={t('{name}: permission', { name: catalogLabel(action) })}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AS_ROLE}>{roleAllows ? t('As role (Allowed)') : t('As role (Not allowed)')}</SelectItem>
                  <SelectItem value={ALLOW}>{t('Allow')}</SelectItem>
                  <SelectItem value={DENY}>{t('Deny')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )
        })}
      </div>
    </div>
  )
}
