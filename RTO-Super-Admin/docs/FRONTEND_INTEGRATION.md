# Frontend Integration Guide

How the app talks to the backend, how server state is managed, and how role-gated dealer/agent views will be added. Backend contract is in [`../../EDEALER_RECORD/docs/api/API.md`](../../EDEALER_RECORD/docs/api/API.md) and [`API_CONVENTIONS.md`](../../EDEALER_RECORD/docs/API_CONVENTIONS.md).

## The axios instance ([`src/services/api.js`](../src/services/api.js))

- Base URL `import.meta.env.VITE_API_BASE_URL` (falls back to a LAN `…:4002/api/v1`). Set this in `.env`.
- **Session storage** lives in [`src/lib/sessionStore.js`](../src/lib/sessionStore.js): the access token, refresh token and user profile (`TOKEN_KEY`/`REFRESH_TOKEN_KEY`/`USER_KEY`) are always kept together in one storage — `sessionStorage` for a normal sign-in, `localStorage` for "Remember me" — and the tab's own `sessionStorage` wins. Every new sign-in wipes both storages first, so an older remembered session can never override it. `AuthContext` also clears the React Query cache on sign-in and sign-out (query keys don't include the firm), and a tab using the shared remembered session reloads when another tab signs in as a different user.
- **Request interceptor** attaches `Authorization: Bearer <token>` from that session (`getAccessToken()`).
- **Response interceptor** handles `401` with one shared refresh (`refreshSession()` — parallel 401s wait on the same `/auth/refresh` call), then retries the original request. Only a refused refresh (400/401, or no refresh token) clears the session and redirects to `/login`; a network error or 5xx keeps the user signed in. Auth public paths (login, forgot/verify/reset/resend) skip the refresh dance.
- A `403` with app code `4022` (the super admin paused the caller's firm) or `4023` (an owner turned this login's access off — the popup then says "Access turned off") from **any** guarded endpoint — the interceptor's refresh call included — force-signs the user out via [`src/lib/accessPaused.js`](../src/lib/accessPaused.js): the stored session is wiped and `AuthContext` raises the app-wide "Access paused" popup. The popup has a single OK button (no close icon, Escape/outside click ignored); the page the user was on stays behind it (requests through the shared `api` instance are held back meanwhile) and the redirect to `/login` happens only on OK. It is layered above every other overlay (`z-[70]`). A `4022` from a public sign-in path (`/auth/login`, `/auth/verify-otp`) raises the same popup but leaves the stored session alone — it is about the submitted credentials, not whoever is signed in in this browser. A signed-in dealer/agent tab also polls `GET /auth/session` every 10 s (and when the tab becomes visible again) so an idle page is signed out too, within about 15 s.
- Import it as `import api from '@/services/api'` in every service.

## Anatomy of a service module

Mirror [`src/services/dealerService.js`](../src/services/dealerService.js):

```js
import api from '@/services/api'
import { normalizePaginatedResponse } from '@/lib/pagination'

function unwrap(response) {            // backend envelope is { statusCode, message, data }
  return response?.data?.data ?? response?.data ?? response
}
function normalizeListResponse(data) { // tolerant of {data:{data,meta}} or bare arrays
  const n = normalizePaginatedResponse(data, 'widgets', 10)
  return { widgets: n.items, page: n.page, limit: n.limit, total: n.total, totalPages: n.totalPages }
}
export function getWidgetId(w) { return w?.id ?? w?._id ?? w?.widgetId }

export const widgetService = {
  async getAll({ page = 1, limit = 10 } = {}) {
    const { data } = await api.get('/widgets', { params: { page, limit } })
    return normalizeListResponse(data)
  },
  async getById(id) { const { data } = await api.get(`/widgets/${id}`); return unwrap(data) },
  async create(p) { const { data } = await api.post('/widgets', p); return unwrap(data) },
  async update(id, p) { const { data } = await api.patch(`/widgets/${id}`, p); return unwrap(data) },
  async delete(id) { const { data } = await api.delete(`/widgets/${id}`); return unwrap(data) },
}
```

Why the helpers: the backend wraps payloads in `data`, and lists in `data.data` + `data.meta`. `unwrap`/`normalizePaginatedResponse` make services resilient to both shapes so pages stay simple. `getXId` exists because records may key on `id`, `_id`, or `<entity>Id`.

## React Query conventions

- **Query keys:** `['resource', ...params]`, e.g. `['dealers', page, pageSize]`. Invalidate with the **prefix** key (`['dealers']`) after a mutation.
- Defaults (set in `App.jsx`): `staleTime` 5 min, `retry` 1, no refetch on focus.
- **Mutations:** `onSuccess` → `invalidateQueries({ queryKey: ['resource'] })` + success `toast`; `onError` → destructive `toast` with `getErrorMessage(err)`. Map field errors in the **form** via `parseValidationErrors`.
- Page sizes: `PAGE_SIZE.client` (8), `PAGE_SIZE.crud` (10), `PAGE_SIZE.location` (50) from `@/lib/pagination`.

## Live data only

Every service calls the real API — there are no mock services left (the last ones were removed on 2026-12-29). The super-admin dashboard reads `GET /platform-stats` through `dashboardService.getPlatformStats()`. Before building a screen, **verify the endpoint exists in `API.md`**; if not, the backend slice comes first (use the backend tooling). Sample rows for Storybook stories live in `src/stories/sampleData.js` and must not be imported by the app.

## Profile, firm details and Settings (dealer / agent)

- **Profile** (`/dealer/profile`, `/agent/profile`, [`pages/MyProfile.jsx`](../src/pages/MyProfile.jsx)) is open to every firm login (no `guard`). It is reached from the account menu, and from the "Open my profile" button a member sees when no page is allowed. Tabs (`?tab=`):
  - **My Details** ([`AccountProfilePanel`](../src/components/account/AccountProfilePanel.jsx)) — own name and mobile (`PATCH /auth/me`). The email is read-only; **Change email** opens [`ChangeEmailDialog`](../src/components/account/ChangeEmailDialog.jsx): code to the new email (`POST /auth/me/email/code`), then `POST /auth/me/email/verify`. The email changes only after the right code. `AuthContext.confirmEmailChange` updates the stored user.
  - **Firm Details** — owners only (`useAccess().isOwner`, shown once `loaded`). It uses `DealerProfilePanel` / `AgentProfilePanel`, and the server refuses everyone else with `403`/`4270`. The panels disable every field, the State/City dropdowns included, when the viewer may not edit.
  - **Password** — the change-password card.
  - The super admin's Settings → Profile uses the same `AccountProfilePanel`.
- **Settings** (`/dealer/settings`, `/agent/settings`) holds only the firm's lists. Each list is its own permission page with View / Edit / Remove / Add (`view`/`update`/`delete`/`create`):
  - dealer: `tags`, `task-statuses`, `job-templates`, `references`, `wizard-documents`;
  - agent: `work-statuses`, `wizard-documents`.
  - A tab shows with its page's `view`. Inside a panel, each button checks its own action: Add → `create`; rename, colour, move, switches → `update`; delete → `delete`. For task/work statuses, saved rows are read-only without `update`, and a row added in this session can still be removed before Save.
  - The Settings menu item shows only when one of these pages is allowed. Old links `?tab=profile` and `?tab=employees` / `?tab=staff` redirect to Profile and to Roles & Permissions → Team.

## Role-gating (built)

Dealer and agent views are built as role-gated routes in this app; the rules are in [`../CLAUDE.md`](../CLAUDE.md) → **Role-gating and permissions**. The original plan is kept below for history.

The product will serve super-admin, dealer, and agent from this one app. At the time this plan was written there was **no role gating**: `USER_ROLES` (`super_admin`/`dealer`/`agent`) is defined in `@/lib/constants`, but `ProtectedRoute` only checks authentication and `NAV_ITEMS` is a flat super-admin list. When implementing:

1. Store the logged-in user's role (from the auth/login response) in `AuthContext`.
2. Make `ProtectedRoute` accept an allowed-roles prop and redirect unauthorized roles to their landing page.
3. Filter `NAV_ITEMS` by role (or keep per-role nav arrays).
4. Add dealer and agent route groups + pages, each consuming the matching backend slice.
5. Align frontend role strings with the backend's `RoleType`/RBAC (`DEALER`/`AGENT`) — decide the mapping when wiring auth.

This is a backlog item; see [`../../EDEALER_RECORD/docs/ROADMAP.md`](../../EDEALER_RECORD/docs/ROADMAP.md).
