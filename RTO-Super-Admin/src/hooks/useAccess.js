import { useQuery } from '@tanstack/react-query'
import { accessService } from '@/services/accessService'
import { useAuth } from '@/context/AuthContext'
import { NAV_ITEMS_AGENT, NAV_ITEMS_DEALER } from '@/lib/constants'

/** React Query key of the signed-in user's rights (invalidate after changing your own access). */
export const ACCESS_ME_KEY = ['access', 'me']

const PERMISSIVE = {
  gated: false,
  loaded: true,
  isError: false,
  rights: null,
  fullAccess: true,
  isOwner: false,
  can: () => true,
  canPage: () => true,
  canRoute: () => true,
  refetch: () => Promise.resolve(),
}

/**
 * The signed-in user's roles & permissions, from `GET /access/me`.
 *
 * Only dealer and agent users are gated; the super admin (and logins with no firm) get a permissive
 * shape. The server checks every action anyway — this only hides what the user cannot use.
 *
 * - `can(page, action)`: an action or money field. Permissive (true) until the rights have loaded,
 *   so buttons do not flicker away and back.
 * - `canPage(page)`: the page (or detail section) is open to the user.
 * - `canRoute(route)`: a catalog route (e.g. `/dealer/payments`). Menus and page guards wait for
 *   `loaded` before using it, so a forbidden item never flashes.
 *
 * @returns {{ gated: boolean, loaded: boolean, isError: boolean, rights: object|null, fullAccess: boolean, isOwner: boolean, can: (page: string, action: string) => boolean, canPage: (page: string) => boolean, canRoute: (route: string) => boolean, refetch: () => Promise<unknown> }}
 */
export function useAccess() {
  const { user } = useAuth()
  const gated = user?.role === 'dealer' || user?.role === 'agent'

  const { data, isError, refetch } = useQuery({
    queryKey: ACCESS_ME_KEY,
    queryFn: () => accessService.getMe(),
    enabled: gated,
    staleTime: 60 * 1000,
    // Pick up a role change made by the owner when the user comes back to the tab.
    refetchOnWindowFocus: true,
  })

  if (!gated) return PERMISSIVE

  const loaded = data !== undefined
  const pages = data?.pages ?? {}
  const routes = data?.routes ?? []

  return {
    gated: true,
    loaded,
    isError: isError && !loaded,
    rights: data ?? null,
    fullAccess: Boolean(data?.fullAccess),
    isOwner: Boolean(data?.member?.isOwner),
    can: (page, action) => (!loaded ? true : pages[page]?.keys?.[action] === true),
    canPage: (page) => (!loaded ? true : Boolean(pages[page])),
    canRoute: (route) => loaded && routes.includes(route),
    refetch,
  }
}

/**
 * Which money figures the user may see. The API already removes hidden figures; this lets screens
 * hide the empty space and the inputs.
 *
 * @returns {{ purchase: boolean, sale: boolean, profit: boolean, agentCost: boolean, expenses: boolean }}
 */
export function useMoneyVisibility() {
  const { can } = useAccess()
  return {
    purchase: can('vehicles', 'show-purchase-price'),
    sale: can('vehicles', 'show-sale-price'),
    profit: can('vehicles', 'show-profit'),
    agentCost: can('rto-work', 'show-cost') || can('rto-work', 'edit-cost'),
    expenses: can('vehicle-expenses', 'view'),
  }
}

/**
 * The first menu page the user may open (for redirects away from a page they cannot open).
 *
 * @param {'dealer' | 'agent'} role
 * @param {(route: string) => boolean} canRoute
 * @param {string} [except] - A route to skip (the one being refused).
 * @returns {string|null} A route, or null when the user may open no menu page.
 */
export function firstAllowedRoute(role, canRoute, except) {
  const items = role === 'agent' ? NAV_ITEMS_AGENT : NAV_ITEMS_DEALER
  const found = items.find((item) => item.path !== except && canRoute(item.accessRoute ?? item.path))
  return found ? found.path : null
}
