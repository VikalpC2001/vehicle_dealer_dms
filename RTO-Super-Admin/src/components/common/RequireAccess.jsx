import { Navigate, useNavigate } from 'react-router-dom'
import { Loader2, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/context/AuthContext'
import { firstAllowedRoute, useAccess } from '@/hooks/useAccess'
import { accountRoutesForRole, homeForRole } from '@/lib/constants'
import { t } from '@/i18n'

/**
 * Shows a dealer/agent page only when the user's roles & permissions allow it.
 *
 * `route` is the page's route in the permission catalog (e.g. `/dealer/payments`). Detail pages
 * pass their list page's route (a vehicle's detail page uses `/dealer/processes`).
 *
 * - While the rights load: a small spinner (the page never flashes).
 * - Not allowed on the home (dashboard) route: goes to the first menu page the user may open.
 * - Not allowed elsewhere: a short "no permission" message, with a button to an allowed page.
 * - Rights could not be loaded: the page shows (the server still refuses what is not allowed).
 *
 * @param {object} props
 * @param {string} props.route - Catalog route of the page.
 * @param {React.ReactNode} props.children
 */
export function RequireAccess({ route, children }) {
  const { user } = useAuth()
  const { gated, loaded, isError, canRoute } = useAccess()
  const navigate = useNavigate()

  if (!gated || isError) return children

  if (!loaded) {
    return (
      <div className="flex h-64 items-center justify-center" role="status" aria-label={t('Loading…')}>
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (canRoute(route)) return children

  const other = firstAllowedRoute(user?.role, canRoute, route)
  if (other && route === homeForRole(user?.role)) return <Navigate to={other} replace />

  return (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-warning/10">
        <ShieldAlert className="h-7 w-7 text-warning" />
      </div>
      <h2 className="text-lg font-bold">{t('You cannot open this page')}</h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {other
          ? t('Your role does not allow this page. Ask your firm owner if you need it.')
          : t('Your role does not allow any page yet. Ask your firm owner to give you access.')}
      </p>
      {other && (
        <Button className="mt-6" onClick={() => navigate(other)}>
          {t('Go to an allowed page')}
        </Button>
      )}
      {/* Every login may open its own profile, whatever its role. */}
      {!other && accountRoutesForRole(user?.role) && (
        <Button className="mt-6" variant="outline" onClick={() => navigate(accountRoutesForRole(user?.role).profile)}>
          {t('Open my profile')}
        </Button>
      )}
    </div>
  )
}
