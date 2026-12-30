import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/context/AuthContext'
import { useMoneyVisibility } from '@/hooks/useAccess'
import { placeholderDealerService } from '@/services/placeholderDealerService'

/** No money figure at all (an agent on a real dealer's process). Expenses are not money-gated. */
const NO_PRICES = { purchase: false, sale: false, profit: false, agentCost: false }

/**
 * Which money figures the signed-in user may see on processes of one dealer.
 *
 * Dealer users (and the super admin) get their own switches (`useMoneyVisibility`). An agent sees a
 * dealer's money only on a placeholder dealer the agent owns, where the agent's own switches apply;
 * on a real dealer (granted or connected) the API never sends prices, so every price figure and
 * input is hidden. Until the agent's placeholder list has loaded (or when it cannot be read) the
 * agent's own switches are used; the server hides a real dealer's money anyway.
 *
 * @param {string} [dealerId] - Dealer of the process(es) on screen.
 * @returns {{ purchase: boolean, sale: boolean, profit: boolean, agentCost: boolean, expenses: boolean }}
 */
export function useManagedDealerMoney(dealerId) {
  const { user } = useAuth()
  const own = useMoneyVisibility()
  const isAgent = user?.role === 'agent'

  // Same query (and key) as the agent's Dealers page, so it is usually already cached.
  const { data: placeholders } = useQuery({
    queryKey: ['placeholder-dealers'],
    queryFn: () => placeholderDealerService.getAll(),
    enabled: isAgent && Boolean(dealerId),
  })

  if (!isAgent || !dealerId || !placeholders) return own
  const ownsDealer = placeholders.some((p) => String(p.dealerId) === String(dealerId))
  return ownsDealer ? own : { ...NO_PRICES, expenses: own.expenses }
}
