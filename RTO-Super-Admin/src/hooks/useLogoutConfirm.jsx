import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { LogoutConfirmDialog } from '@/components/modals/LogoutConfirmDialog'

/**
 * The log-out flow behind every "Logout" / "Sign out" button: the button asks first, and only the
 * dialog's confirm signs out (clears the stored session and cached data) and opens the login page.
 *
 * @returns {{ askToLogout: () => void, logoutDialog: JSX.Element }} Call `askToLogout` from the
 *   button and render `logoutDialog` once in the same component.
 */
export function useLogoutConfirm() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const askToLogout = useCallback(() => setOpen(true), [])

  const confirmLogout = useCallback(async () => {
    setOpen(false)
    await logout()
    navigate('/login', { replace: true })
  }, [logout, navigate])

  const logoutDialog = (
    <LogoutConfirmDialog
      open={open}
      onOpenChange={setOpen}
      onConfirm={confirmLogout}
      email={user?.email}
    />
  )

  return { askToLogout, logoutDialog }
}
