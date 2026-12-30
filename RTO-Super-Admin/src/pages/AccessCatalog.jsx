import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { AlertTriangle, ListChecks } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs } from '@/components/ui/tabs'
import { AnimatedTabsList, AnimatedTabPanel } from '@/components/common/AnimatedTabs'
import { EmptyState } from '@/components/common/EmptyState'
import { CatalogRow } from '@/components/access/CatalogRow'
import { ACCESS_KEYS, catalogLabel } from '@/components/access/accessShared'
import { accessService } from '@/services/accessService'
import { getErrorMessage } from '@/lib/authErrors'
import { toast } from '@/hooks/use-toast'
import { t } from '@/i18n'

const APPS = [
  { value: 'DEALER', param: 'dealer', label: t('Dealer app') },
  { value: 'AGENT', param: 'agent', label: t('Agent app') },
]

/**
 * Super-admin Permission List (`/access-catalog`): every module → page → action of the dealer app
 * and the agent app, as firms see them in their role editors. The super admin can rename a row
 * (Reset goes back to the name from the code) and switch it off, which hides it from every firm,
 * owners included. The list itself comes from the backend code; rows cannot be added here.
 */
export default function AccessCatalog() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requested = APPS.find((item) => item.param === searchParams.get('app'))
  const app = requested?.value ?? 'DEALER'
  const setApp = (value) => {
    const next = APPS.find((item) => item.value === value)
    setSearchParams(next && next.value !== 'DEALER' ? { app: next.param } : {}, { replace: true })
  }

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <ListChecks className="h-6 w-6 shrink-0 text-primary" />
          <h1 className="text-3xl font-bold">{t('Permission List')}</h1>
        </div>
        <p className="text-muted-foreground">
          {t('The pages and actions dealers and agents can give in their roles. Rename them, or switch off what firms should not see.')}
        </p>
      </motion.div>

      <div className="flex items-start gap-3 rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        <p>{t('Switching a row off hides it from every firm, owners included.')}</p>
      </div>

      <Tabs value={app} onValueChange={setApp} activationMode="manual">
        <AnimatedTabsList layoutId="access-catalog-app" value={app} tabs={APPS} />
        {APPS.map((item) => (
          <AnimatedTabPanel key={item.value} value={item.value}>
            <CatalogTree app={item.value} />
          </AnimatedTabPanel>
        ))}
      </Tabs>
    </div>
  )
}

function CatalogTree({ app }) {
  const queryClient = useQueryClient()

  const { data: modules = [], isPending, isError, error, refetch } = useQuery({
    queryKey: ACCESS_KEYS.adminCatalog(app),
    queryFn: () => accessService.getAdminCatalog(app),
  })

  const mutation = useMutation({
    mutationFn: ({ kind, row, payload }) => accessService.updateCatalogRow(kind, idOf(kind, row), payload),
    onSuccess: (_result, { row, payload }) => {
      const name = catalogLabel(row)
      if (payload.isActive !== undefined) {
        toast({
          title: payload.isActive ? t('Switched on') : t('Switched off'),
          description: payload.isActive
            ? t('{name} is shown to firms again.', { name })
            : t('{name} is hidden from every firm.', { name }),
          variant: 'success',
        })
      } else {
        toast({ title: payload.label === null ? t('Name reset') : t('Name saved'), variant: 'success' })
      }
      // Returned so the row stays disabled until the fresh list is in.
      return queryClient.invalidateQueries({ queryKey: ACCESS_KEYS.all })
    },
    onError: (err) => toast({ title: t('Could not save'), description: getErrorMessage(err), variant: 'destructive' }),
  })

  const change = (kind, row) => (payload) => mutation.mutateAsync({ kind, row, payload })
  const pendingId = mutation.isPending ? idOf(mutation.variables?.kind, mutation.variables?.row) : null

  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="font-bold">{t('Could not load the permission list')}</p>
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
      <div className="space-y-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-48 w-full rounded-xl" />
        ))}
      </div>
    )
  }

  if (modules.length === 0) {
    return (
      <Card>
        <CardContent className="py-4">
          <EmptyState title={t('No permissions yet')} description={t('The list is filled when the API starts.')} />
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {modules.map((module) => (
        <Card key={module.moduleId} className="overflow-hidden">
          <CatalogRow
            kind="module"
            row={module}
            className="border-b border-border bg-muted/30"
            pending={pendingId === module.moduleId}
            onChange={change('module', module)}
            meta={
              <span>
                {module.pages.length === 1
                  ? t('{count} page', { count: module.pages.length })
                  : t('{count} pages', { count: module.pages.length })}
              </span>
            }
          />
          <div className="divide-y divide-border">
            {module.pages.map((page) => {
              const pageHidden = !module.isActive ? t('Hidden because its module is switched off.') : null
              const roleCount = page.roleCount ?? 0
              return (
                <div key={page.pageId}>
                  <CatalogRow
                    kind="page"
                    row={page}
                    className="sm:pl-8"
                    pending={pendingId === page.pageId}
                    hiddenReason={pageHidden}
                    onChange={change('page', page)}
                    meta={
                      <>
                        {page.route ? (
                          <code className="font-mono">{page.route}</code>
                        ) : (
                          <span>{t('Section inside another page')}</span>
                        )}
                        <Badge variant="outline" className="normal-case">
                          {roleCount === 1
                            ? t('Given by {count} role', { count: roleCount })
                            : t('Given by {count} roles', { count: roleCount })}
                        </Badge>
                      </>
                    }
                  />
                  {page.actions.length > 0 && (
                    <div className="divide-y divide-border border-t border-border">
                      {page.actions.map((action) => (
                        <CatalogRow
                          key={action.actionId}
                          kind="action"
                          row={action}
                          className="pl-8 sm:pl-14"
                          pending={pendingId === action.actionId}
                          hiddenReason={
                            pageHidden ?? (!page.isActive ? t('Hidden because its page is switched off.') : null)
                          }
                          onChange={change('action', action)}
                          meta={
                            action.kind === 'FIELD' ? (
                              <Badge variant="warning" className="px-1.5 py-0 text-[10px] normal-case">
                                {t('Money')}
                              </Badge>
                            ) : null
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Card>
      ))}
    </div>
  )
}

function idOf(kind, row) {
  if (!row) return null
  return kind === 'module' ? row.moduleId : kind === 'page' ? row.pageId : row.actionId
}
