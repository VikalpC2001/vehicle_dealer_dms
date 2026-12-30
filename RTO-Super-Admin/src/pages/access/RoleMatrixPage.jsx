import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowLeft, ChevronDown, Info, Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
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
import { getErrorCode, getErrorMessage } from '@/lib/authErrors'
import { cn } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

/** Hint for a catalog page with no route of its own (a section inside another screen). */
function sectionHint(page) {
  return page.code === 'rto-receipt' ? t('Part of the assignment page') : t('Part of the vehicle page')
}

/**
 * A role's matrix as the editor holds it: `{ [pageId]: { [actionId]: boolean } }` for every page the
 * role opens (a page that is not a key is not granted). Only rows of the firm's catalog are kept.
 */
function toDraft(role, catalog) {
  const saved = new Map((role?.pages ?? []).map((page) => [page.pageId, page]))
  const draft = {}
  for (const page of catalogPages(catalog)) {
    const grant = saved.get(page.pageId)
    if (!grant?.canAccess) continue
    const allowed = new Map((grant.actions ?? []).map((a) => [a.actionId, a.allowed]))
    draft[page.pageId] = Object.fromEntries(page.actions.map((a) => [a.actionId, allowed.get(a.actionId) === true]))
  }
  return draft
}

/** How many things differ: a page opened/closed counts once, else each changed action. */
function countChanges(base, draft, catalog) {
  let count = 0
  for (const page of catalogPages(catalog)) {
    const before = base[page.pageId]
    const after = draft[page.pageId]
    if (!before && !after) continue
    if (!before || !after) {
      count += 1
      continue
    }
    for (const action of page.actions) {
      if (Boolean(before[action.actionId]) !== Boolean(after[action.actionId])) count += 1
    }
  }
  return count
}

/** Body of `PUT /access/roles/:id/matrix`: every granted page with all of its actions. */
function toPayload(version, draft, catalog) {
  return {
    version,
    pages: catalogPages(catalog)
      .filter((page) => draft[page.pageId])
      .map((page) => ({
        pageId: page.pageId,
        canAccess: true,
        actions: page.actions.map((a) => ({ actionId: a.actionId, allowed: Boolean(draft[page.pageId][a.actionId]) })),
      })),
  }
}

/**
 * What "Can open" (and "Allow all") grants: every action of the page, but money switches (FIELD)
 * stay off — amounts are shown only when the owner ticks them one by one.
 */
const allActions = (page) => Object.fromEntries(page.actions.map((a) => [a.actionId, a.kind !== 'FIELD']))

/**
 * The permission matrix of one role (`/dealer/roles/:roleId`, `/agent/roles/:roleId`): per module,
 * each page's "Can open" switch and its actions. Read-only for users without `team.manage-roles`
 * and for a member who holds this role. Saving sends the version that was loaded; when someone else
 * saved first (409 / 4251) a banner asks to reload, and the edits stay on screen until then.
 */
export default function RoleMatrixPage() {
  const { roleId } = useParams()
  const { user } = useAuth()
  const { can, loaded, rights } = useAccess()
  const basePath = accessBasePath(user?.role)

  const catalogQuery = useQuery({
    queryKey: ACCESS_KEYS.catalog,
    queryFn: () => accessService.getCatalog(),
  })

  const roleQuery = useQuery({
    queryKey: ACCESS_KEYS.role(roleId),
    queryFn: () => accessService.getRole(roleId),
    enabled: Boolean(roleId),
    retry: (count, error) => !isNotFound(error, ACCESS_ERRORS.ROLE_NOT_FOUND) && count < 2,
  })

  const role = roleQuery.data
  const holdsRole = Boolean(rights?.member && !rights.member.isOwner && rights.member.roleId === roleId)
  const canManage = loaded && can('team', 'manage-roles')
  const canEdit = canManage && !holdsRole
  const readOnlyReason = !loaded
    ? null
    : holdsRole
      ? t('You cannot change the role you hold yourself. Ask your firm owner.')
      : !canManage
        ? t('You can see this role, but you cannot change it.')
        : null

  const backButton = (
    <Button variant="ghost" size="sm" className="mb-1 -ml-2 h-7 px-2 text-muted-foreground" asChild>
      <Link to={`${basePath}/roles`}>
        <ArrowLeft className="h-4 w-4" /> {t('Roles & Permissions')}
      </Link>
    </Button>
  )

  if (roleQuery.isError && isNotFound(roleQuery.error, ACCESS_ERRORS.ROLE_NOT_FOUND)) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="py-4">
            <EmptyState title={t('Role not found')} description={t('This role may have been deleted.')} />
          </CardContent>
        </Card>
      </div>
    )
  }

  const loadError = roleQuery.isError ? roleQuery.error : catalogQuery.isError ? catalogQuery.error : null
  if (loadError) {
    return (
      <div className="space-y-6">
        <div>{backButton}</div>
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="font-bold">{t('Could not load this role')}</p>
            <p className="text-sm text-muted-foreground">{getErrorMessage(loadError)}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                roleQuery.refetch()
                catalogQuery.refetch()
              }}
            >
              {t('Try again')}
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const ready = Boolean(role) && Boolean(catalogQuery.data)

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        {backButton}
        {role ? (
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-6 w-6 shrink-0 text-primary" />
              <h1 className="min-w-0 break-words text-3xl font-bold">{role.roleName}</h1>
              {role.builtIn && (
                <Badge variant="secondary" className="normal-case">
                  {t('Built-in')}
                </Badge>
              )}
              {!role.isActive && (
                <Badge variant="warning" className="normal-case">
                  {t('Inactive')}
                </Badge>
              )}
            </div>
            <p className="text-muted-foreground">
              {role.description || t('Choose which pages this role can open and what it can do on each.')}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <Skeleton className="h-9 w-64" />
            <Skeleton className="h-5 w-96 max-w-full" />
          </div>
        )}
      </motion.div>

      {role && !role.isActive && (
        <Notice tone="warning">
          {t('This role is switched off. Members with it get none of these permissions until it is switched on.')}
        </Notice>
      )}
      {readOnlyReason && <Notice>{readOnlyReason}</Notice>}

      {ready ? (
        <RoleMatrixEditor
          key={roleId}
          roleId={roleId}
          initialRole={role}
          catalog={catalogQuery.data}
          canEdit={canEdit}
          reloadRole={roleQuery.refetch}
        />
      ) : (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-48 w-full rounded-xl" />
          ))}
        </div>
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
 * The editable matrix. It keeps its own copy of the role it was loaded with (`base`), so a background
 * refetch never throws away the user's edits; only Save, Discard and Reload replace it.
 */
function RoleMatrixEditor({ roleId, initialRole, catalog, canEdit, reloadRole }) {
  const queryClient = useQueryClient()
  const [base, setBase] = useState(() => ({ version: initialRole.version, pages: toDraft(initialRole, catalog) }))
  const [draft, setDraft] = useState(base.pages)
  const [stale, setStale] = useState(false)
  const [reloading, setReloading] = useState(false)
  const [collapsed, setCollapsed] = useState([]) // moduleIds folded away

  const changes = useMemo(() => countChanges(base.pages, draft, catalog), [base.pages, draft, catalog])

  // Leaving the browser tab with unsaved edits asks first.
  useEffect(() => {
    if (!canEdit || changes === 0) return undefined
    const onBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [canEdit, changes])

  const applyRole = (fresh) => {
    const pages = toDraft(fresh, catalog)
    setBase({ version: fresh.version, pages })
    setDraft(pages)
    setStale(false)
  }

  const saveMutation = useMutation({
    mutationFn: () => accessService.saveRoleMatrix(roleId, toPayload(base.version, draft, catalog)),
    onSuccess: (saved) => {
      if (saved?.roleId) {
        applyRole(saved)
        queryClient.setQueryData(ACCESS_KEYS.role(roleId), saved)
      }
      queryClient.invalidateQueries({ queryKey: ACCESS_KEYS.all })
      toast({ title: t('Permissions saved'), description: t('Members with this role get the new permissions straight away.'), variant: 'success' })
    },
    onError: (err) => {
      if (getErrorCode(err) === ACCESS_ERRORS.STALE_ROLE) {
        setStale(true)
        return
      }
      toast({ title: t('Could not save permissions'), description: getErrorMessage(err), variant: 'destructive' })
    },
  })

  const reload = async () => {
    setReloading(true)
    const result = await reloadRole()
    setReloading(false)
    if (result.isError || !result.data) {
      toast({ title: t('Could not load this role'), description: getErrorMessage(result.error), variant: 'destructive' })
      return
    }
    applyRole(result.data)
  }

  const setPage = (page, open) =>
    setDraft((prev) => {
      const next = { ...prev }
      if (open) next[page.pageId] = allActions(page)
      else delete next[page.pageId]
      return next
    })

  const setAction = (page, actionId, allowed) =>
    setDraft((prev) => (prev[page.pageId] ? { ...prev, [page.pageId]: { ...prev[page.pageId], [actionId]: allowed } } : prev))

  const setModule = (module, open) =>
    setDraft((prev) => {
      const next = { ...prev }
      for (const page of module.pages) {
        if (open) next[page.pageId] = allActions(page)
        else delete next[page.pageId]
      }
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
        const grantedCount = module.pages.filter((page) => draft[page.pageId]).length
        const total = module.pages.length
        return (
          <Card key={module.moduleId} className="overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => toggleCollapsed(module.moduleId)}
                aria-expanded={open}
                aria-controls={`module-${module.moduleId}`}
                className="flex min-w-0 items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
              >
                <ChevronDown className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')} />
                <span className="truncate font-semibold">{catalogLabel(module)}</span>
                <Badge variant="outline" className="normal-case">
                  {t('{count} of {total} pages open', { count: grantedCount, total })}
                </Badge>
              </button>
              {canEdit && (
                <div className="flex gap-1 pl-6 sm:pl-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={grantedCount === total && module.pages.every((p) => p.actions.every((a) => draft[p.pageId]?.[a.actionId]))}
                    onClick={() => setModule(module, true)}
                  >
                    {t('Allow all')}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={grantedCount === 0} onClick={() => setModule(module, false)}>
                    {t('Remove all')}
                  </Button>
                </div>
              )}
            </div>

            {open && (
              <div id={`module-${module.moduleId}`} className="divide-y divide-border">
                {module.pages.map((page) => (
                  <PageRow
                    key={page.pageId}
                    page={page}
                    grant={draft[page.pageId]}
                    canEdit={canEdit}
                    onPage={(value) => setPage(page, value)}
                    onAction={(actionId, value) => setAction(page, actionId, value)}
                  />
                ))}
              </div>
            )}
          </Card>
        )
      })}

      {canEdit && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-border bg-card/95 px-4 py-3 backdrop-blur md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
          {stale ? (
            <div role="alert" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                <div>
                  <p className="font-medium">{t('Someone else changed this role')}</p>
                  <p className="text-sm text-muted-foreground">
                    {t('Reload to see the latest permissions. Your changes stay on screen until you reload.')}
                  </p>
                </div>
              </div>
              <Button variant="outline" onClick={reload} disabled={reloading} className="shrink-0">
                {reloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} {t('Reload')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {changes === 0
                  ? t('No unsaved changes')
                  : changes === 1
                    ? t('{count} unsaved change', { count: changes })
                    : t('{count} unsaved changes', { count: changes })}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 sm:flex-none"
                  disabled={changes === 0 || saving}
                  onClick={() => setDraft(base.pages)}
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
          )}
        </div>
      )}
    </div>
  )
}

function PageRow({ page, grant, canEdit, onPage, onAction }) {
  const granted = Boolean(grant)
  const pageInputId = `page-${page.pageId}`
  return (
    <div className="space-y-3 px-4 py-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-medium">{catalogLabel(page)}</p>
          {page.route === null && <p className="text-xs text-muted-foreground">{sectionHint(page)}</p>}
        </div>
        <label htmlFor={pageInputId} className={cn('flex shrink-0 items-center gap-2 text-sm font-medium', canEdit && 'cursor-pointer')}>
          <Checkbox
            id={pageInputId}
            checked={granted}
            disabled={!canEdit}
            onCheckedChange={(value) => onPage(value === true)}
          />
          {t('Can open')}
        </label>
      </div>

      {page.actions.length > 0 && (
        <div className={cn('grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3', !granted && 'opacity-60')}>
          {page.actions.map((action) => {
            const inputId = `action-${action.actionId}`
            const isField = action.kind === 'FIELD'
            return (
              <label
                key={action.actionId}
                htmlFor={inputId}
                className={cn(
                  'flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm',
                  canEdit && granted && 'cursor-pointer hover:bg-muted/50'
                )}
              >
                <Checkbox
                  id={inputId}
                  className="mt-0.5"
                  checked={granted && Boolean(grant[action.actionId])}
                  disabled={!canEdit || !granted}
                  onCheckedChange={(value) => onAction(action.actionId, value === true)}
                />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span>{catalogLabel(action)}</span>
                    {isField && (
                      <Badge variant="warning" className="px-1.5 py-0 text-[10px] normal-case">
                        {t('Money')}
                      </Badge>
                    )}
                  </span>
                  {isField && <span className="block text-xs text-muted-foreground">{t('Shows the amount')}</span>}
                </span>
              </label>
            )
          })}
        </div>
      )}
    </div>
  )
}
