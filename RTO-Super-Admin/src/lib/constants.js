import { t } from '@/i18n'

export const APP_NAME = import.meta.env.VITE_APP_NAME || 'E Dealer Book'

export const OTP_PURPOSE = {
  PASSWORD_RESET: 'PASSWORD_RESET',
}
export const TOKEN_KEY = import.meta.env.VITE_TOKEN_KEY || 'rto_admin_token'
export const REFRESH_TOKEN_KEY = import.meta.env.VITE_REFRESH_TOKEN_KEY || 'rto_admin_refresh_token'
// The signed-in user's profile. Kept in the same storage as the tokens (see lib/sessionStore.js).
export const USER_KEY = 'rto_admin_user'

export const USER_ROLES = {
  SUPER_ADMIN: 'super_admin',
  DEALER: 'dealer',
  AGENT: 'agent',
}

/**
 * Landing route for an app role. Used for post-login redirects and by `ProtectedRoute`
 * when bouncing a user out of a route group they may not enter. `'none'` (authenticated
 * but not a super-admin/dealer/agent) terminates at `/no-access` — never a gated route,
 * so there is no redirect loop.
 */
export function homeForRole(role) {
  if (role === 'agent') return '/agent/dashboard'
  if (role === 'dealer') return '/dealer/dashboard'
  if (role === 'super_admin') return '/dashboard'
  return '/no-access'
}

/**
 * Where the header's account menu (Profile / Settings) sends each role. Dealer and agent users have
 * their own Profile page (their login details; owners also see the firm details there); the super
 * admin's profile is a tab of Settings (`?tab=profile`). Returns null for a user with no workspace.
 */
export function accountRoutesForRole(role) {
  if (role === 'agent') return { profile: '/agent/profile', settings: '/agent/settings' }
  if (role === 'dealer') return { profile: '/dealer/profile', settings: '/dealer/settings' }
  if (role === 'super_admin') return { profile: '/settings?tab=profile', settings: '/settings' }
  return null
}

export const USER_STATUS = {
  ACTIVE: 'active',
  PENDING: 'pending',
  SUSPENDED: 'suspended',
  REJECTED: 'rejected',
}

export const REQUEST_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  IN_PROGRESS: 'in_progress',
}

export const REQUEST_PRIORITY = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  URGENT: 'urgent',
}

export const SUBSCRIPTION_STATUS = {
  ACTIVE: 'active',
  EXPIRING: 'expiring',
  EXPIRED: 'expired',
}

export const NAV_ITEMS = [
  { label: t('Dashboard'), path: '/dashboard', icon: 'LayoutDashboard' },
  { label: t('Requests'), path: '/requests', icon: 'Inbox' },
  { label: t('Dealers'), path: '/dealers', icon: 'Store' },
  { label: t('Agents'), path: '/agents', icon: 'UserCog' },
  { label: t('RTO Services'), path: '/rto-services', icon: 'ClipboardList' },
  { label: t('Document Categories'), path: '/document-categories', icon: 'FileStack' },
  { label: t('State & City'), path: '/state-city', icon: 'MapPin' },
  { label: t('Subscriptions'), path: '/subscriptions', icon: 'CreditCard' },
  { label: t('Permission List'), path: '/access-catalog', icon: 'ShieldCheck' },
  { label: t('Settings'), path: '/settings', icon: 'Settings' },
]

/*
 * Dealer and agent menus are filtered by the user's roles & permissions (`useAccess().canRoute`):
 * an item shows only when its `path` (or `accessRoute`, when the menu path differs from the
 * permission catalog's route) is a page the user may open. The catalog lives in the backend
 * (`EDEALER_RECORD/src/config/access-catalog.ts`).
 */
export const NAV_ITEMS_DEALER = [
  { label: t('Dashboard'), path: '/dealer/dashboard', icon: 'LayoutDashboard' },
  { label: t('Vehicle Processes'), path: '/dealer/processes', icon: 'Car' },
  // Task History has no sidebar item of its own: it is opened from a button on the Task Board, so
  // the board's item also shows as the current one while that page is open (`alsoActiveOn`).
  { label: t('Task Board'), path: '/dealer/board', icon: 'LayoutGrid', alsoActiveOn: ['/dealer/tasks/history'] },
  { label: t('Agents'), path: '/dealer/agents', icon: 'UserCog' },
  { label: t('Ledger'), path: '/dealer/ledger', icon: 'BookOpen' },
  // Money per vehicle (paid to sellers, received from buyers / banks) and the finance banks. The bank
  // detail page (/dealer/banks/:bankId) keeps "Banks" highlighted (NavLink matches sub-paths).
  { label: t('Payments'), path: '/dealer/payments', icon: 'Wallet' },
  { label: t('Banks'), path: '/dealer/banks', icon: 'Landmark' },
  { label: t('Export'), path: '/dealer/export', icon: 'FileDown' },
  { label: t('Vehicle History'), path: '/dealer/vehicle-history', icon: 'History' },
  { label: t('Bin'), path: '/dealer/bin', icon: 'Trash2' },
  { label: t('Roles & Permissions'), path: '/dealer/roles', icon: 'ShieldCheck' },
  { label: t('Settings'), path: '/dealer/settings', icon: 'Settings' },
]

export const NAV_ITEMS_AGENT = [
  { label: t('Dashboard'), path: '/agent/dashboard', icon: 'LayoutDashboard' },
  { label: t('Task Board'), path: '/agent/board', icon: 'LayoutGrid' },
  { label: t('Assignments'), path: '/agent/assignments', icon: 'ClipboardList' },
  { label: t('Dealers'), path: '/agent/dealers', icon: 'Store' },
  { label: t('Bin'), path: '/agent/bin', icon: 'Trash2' },
  { label: t('Ledger'), path: '/agent/ledger', icon: 'BookOpen' },
  { label: t('Roles & Permissions'), path: '/agent/roles', icon: 'ShieldCheck' },
  { label: t('Settings'), path: '/agent/settings', icon: 'Settings' },
]

export const STATUS_COLORS = {
  active: 'bg-success/10 text-success border-success/20',
  pending: 'bg-warning/10 text-warning border-warning/20',
  suspended: 'bg-destructive/10 text-destructive border-destructive/20',
  rejected: 'bg-destructive/10 text-destructive border-destructive/20',
  approved: 'bg-success/10 text-success border-success/20',
  in_progress: 'bg-primary/10 text-primary border-primary/20',
  expiring: 'bg-warning/10 text-warning border-warning/20',
  expired: 'bg-destructive/10 text-destructive border-destructive/20',
  low: 'bg-muted text-muted-foreground border-border',
  medium: 'bg-warning/10 text-warning border-warning/20',
  high: 'bg-destructive/10 text-destructive border-destructive/20',
  urgent: 'bg-destructive text-white border-destructive',
}
