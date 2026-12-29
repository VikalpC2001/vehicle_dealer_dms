import { LogOut } from 'lucide-react'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { LogoutIllustration } from '@/components/common/LogoutIllustration'
import { APP_NAME } from '@/lib/constants'
import { t, tn } from '@/i18n'

/**
 * "Log out?" confirmation with an illustration. Cancel (focused first, so Enter never signs out by
 * accident), Escape or clicking outside keeps the user signed in; the confirm button signs out.
 * Presentational: the caller does the sign-out — use `useLogoutConfirm()` to get the whole flow
 * (sign out + go to the login page).
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {(open: boolean) => void} props.onOpenChange
 * @param {() => void} props.onConfirm - Signs the user out.
 * @param {string} [props.email] - The signed-in account, shown so the user knows which one leaves.
 */
export function LogoutConfirmDialog({ open, onOpenChange, onConfirm, email }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-2rem)] max-w-md overflow-hidden p-0">
        <div className="flex justify-center bg-gradient-to-b from-primary/10 to-transparent px-6 pb-2 pt-8">
          <LogoutIllustration className="h-32" />
        </div>
        <div className="space-y-5 px-6 pb-6">
          <DialogHeader className="items-center text-center sm:text-center">
            <DialogTitle>{t('Log out?')}</DialogTitle>
            <DialogDescription>
              {t('You will need to sign in again to use {app}.', { app: APP_NAME })}
            </DialogDescription>
            {email && (
              <p className="max-w-full truncate text-xs text-muted-foreground">
                {tn('Signed in as {email}', {
                  email: <span className="font-medium text-foreground">{email}</span>,
                })}
              </p>
            )}
          </DialogHeader>
          <DialogFooter className="gap-2 sm:grid sm:grid-cols-2 sm:space-x-0">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('Cancel')}
            </Button>
            <Button variant="destructive" onClick={onConfirm}>
              <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
              {t('Yes, log out')}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  )
}
