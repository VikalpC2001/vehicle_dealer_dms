import { AccountProfilePanel } from '@/components/account/AccountProfilePanel'
import { t } from '@/i18n'

/** Super-admin Settings → Profile: the signed-in user's own name and mobile (email is the sign-in ID). */
export function AdminProfilePanel() {
  return <AccountProfilePanel roleLabel={t('Super Admin')} />
}
