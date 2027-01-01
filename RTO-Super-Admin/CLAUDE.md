# RTO-Super-Admin — Frontend Rulebook

React 19 + Vite single-page app for the RTO platform. **Today it is the Super-Admin panel**; dealer- and agent-facing views will be added here as role-gated routes (see [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md)).

> ⚠️ Ignore `EDEALER_RECORD/.cursor/rules/frontend-ui.mdc` — it describes **Next.js + Material UI**, which this project does **not** use.

> Companion docs: [docs/COMPONENT_GUIDE.md](docs/COMPONENT_GUIDE.md) (authoring UI components + atomic design) · [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md) (services, React Query, mock→live, role-gating). Canonical design tokens & patterns live in [`Global Design System.md`](Global%20Design%20System.md) — **do not duplicate it; reference it.**

## Stack

- **React 19 + Vite**, **JavaScript / JSX (no TypeScript)**.
- **Tailwind CSS v4** with `@theme` design tokens in [`src/index.css`](src/index.css) (not a `tailwind.config.js`).
- **shadcn/ui installed manually** (Radix primitives + CVA) — **no `components.json`, no shadcn CLI**. Primitives live in [`src/components/ui/`](src/components/ui/).
- **TanStack React Query** for server state; **React Context** (`Auth`, `Theme`, `PasswordReset`) for client state.
- **react-router-dom v7**; **react-hook-form + Zod** (`@hookform/resolvers/zod`); **Axios**; **Framer Motion**; **Recharts**; **lucide-react**; **Storybook v10**.
- Path alias **`@/` → `src/`**.

## Run

```bash
npm install
cp .env.example .env        # set VITE_API_BASE_URL (default points at the backend /api/v1)
npm run dev                 # vite --host → http://localhost:5173
npm run storybook           # design-system explorer → :6006
npm run lint
```

## Folder structure (feature-domain)

```
src/
  components/
    ui/          shadcn primitives (Button, Input, Card, Badge, Dialog, Table, Toast…)
    common/      StatusBadge, SearchInput, EmptyState, PageTransition, ProtectedRoute
    layout/      DashboardLayout, Sidebar, Topbar, AuthLayout
    forms/       *Form.jsx (rhf + co-located Zod schema + defaultValues)
    tables/      DataTable (client/server pagination) + helpers
    charts/      Recharts wrappers
    modals/      ConfirmModal
    dashboard/ dealers/ locations/   domain-specific composites
  pages/         one file per route (PascalCase)
  context/       AuthContext, ThemeContext, PasswordResetContext
  hooks/         useDebounce, use-toast
  services/      <x>Service.js (axios via @/services/api)
  lib/           utils.js (cn, formatters, downloadCSV), constants.js, pagination.js, authErrors.js
  stories/       Storybook stories mirroring components (+ sampleData.js: sample rows for stories only)
```

The tree is organized by feature-domain, **not** atomic folders. New **shared/UI** components follow an atomic-design *taxonomy* (see COMPONENT_GUIDE) without renaming the existing tree.

## Data-flow contract (page → query → service → API)

The canonical example is [`src/pages/Dealers.jsx`](src/pages/Dealers.jsx) + [`src/services/dealerService.js`](src/services/dealerService.js) + [`src/components/forms/DealerForm.jsx`](src/components/forms/DealerForm.jsx). **Read these before building a page.** Pattern:

1. **Service** (`services/<x>Service.js`): import the shared axios instance `@/services/api`; expose `getAll/getById/create/update/delete`. Normalize reads with `unwrap()` and `normalizePaginatedResponse()` (from `@/lib/pagination`); export a `getXId(entity)` id resolver.
2. **Page** (`pages/<X>.jsx`): `useQuery({ queryKey: ['resource', page, pageSize], queryFn })` for reads; `useMutation` for writes with `onSuccess` → `queryClient.invalidateQueries({ queryKey: ['resource'] })` + a success `toast`, and `onError` → `toast({ variant: 'destructive', description: getErrorMessage(err) })`. Page sizes come from `PAGE_SIZE` in `@/lib/pagination`.
3. **List UI:** use the existing `DataTable` (`mode="server"` with `page/totalPages/total/onPageChange`).
4. **Toasts** via `import { toast } from '@/hooks/use-toast'`.

## Forms

- `react-hook-form` + `zodResolver`. **Co-locate and export** the Zod `schema` and `defaultValues` from the form component (`components/forms/<X>Form.jsx`), as `DealerForm.jsx` does.
- Surface server-side field errors with `parseValidationErrors(err)` (from `@/lib/authErrors`) → `setError(field, { message })`. Generic errors via `getErrorMessage(err)`.

## Language (English / Gujarati)

The whole app runs in English (default) or Gujarati, picked in the top bar or on the login pages (saved in this browser; the page reloads). **Every new piece of visible text goes through `t()` from `@/i18n`** (also placeholders, aria-labels, toasts, Zod messages, column/option labels) and gets a Gujarati entry in `src/i18n/gu/<area>.js`. Shown numbers and dates use the localized formatters (`formatDate`, `formatMoney`, `localDigits`); identifiers (vehicle/mobile numbers) and input values keep 0–9. Rules, glossary and `tc()` for words with two meanings: [`src/i18n/README.md`](src/i18n/README.md). Check with `npm run i18n:check -- --untranslated <files>`.

## Styling & design system

- **Use shadcn primitives** from `components/ui/`. Build variants with **CVA** + `cn()` (`@/lib/utils`).
- **Never hardcode colors.** Use `@theme` tokens as Tailwind classes: `bg-primary`, `text-foreground`, `text-muted-foreground`, `bg-card`, `border-border`, `bg-destructive`, `text-success`, `bg-warning`, plus utilities `gradient-bg`, `gradient-text`, `glass-card`. Status pills use the `STATUS_COLORS` map in `@/lib/constants`.
- **Dark mode** is driven by a `.dark` class on `<html>` (via `ThemeContext`); tokens swap automatically — don't write `dark:` overrides for colors that are already tokenized.
- Font is **Inter**; radii are tokenized (`rounded-md/lg/xl`). Primary brand color `#2563EB`.

## Service status (live vs mock) — state which you target

- **Every service is live.** The last mock ones were removed on 2026-12-29: `dashboardService` now reads `GET /platform-stats`; the mock Users, Notifications, Activity Logs and old Requests pages (and `userService`, `notificationService`, `requestService`, `src/data/mockData.js`) were deleted. Registration requests are the live `/requests` page (`registrationService`).
- Don't add fake/sample data to the app. Sample rows for Storybook live in `src/stories/sampleData.js` only.

## Storybook & accessibility

- Every new **shared/ui** component gets a Storybook story under `src/stories/` mirroring its folder, and proper a11y (labels, `aria-*`, focus rings) as the existing primitives do.

## Role-gating and permissions

- **App role** (`useAuth().user.role`: `super_admin` / `dealer` / `agent` / `none`): `ProtectedRoute allowedRoles` keeps each route group to its role (App.jsx), and the sidebar shows `NAV_ITEMS` / `NAV_ITEMS_DEALER` / `NAV_ITEMS_AGENT`.
- **Permissions inside a firm** come from `GET /access/me` through [`useAccess()`](src/hooks/useAccess.js): `can(page, action)` for buttons and fields, `canPage(page)` for sections and tabs, `canRoute(route)` for pages and menu items, and `useMoneyVisibility()` for prices, profit and agent cost. Codes are the backend catalog's (`EDEALER_RECORD/src/config/access-catalog.ts`); the same code is used in the dealer and agent screens for the same feature. Owners and the super admin pass every check.
- **Pages:** wrap every dealer/agent route in `guard('<catalog route>', <Page />)` in App.jsx (detail pages use their list page's route). The sidebar filters by `canRoute(item.accessRoute ?? item.path)`.
- **Buttons:** hide what the role can't do (the server refuses it anyway with 403/4250). `can` returns true while the rights load, so buttons don't flicker. Menus, guards and tabs wait for `loaded`.
- **Money:** the server sends hidden amounts as `null`. Don't show a hidden figure as "not set" or 0, and don't show its input.
- **Screens:** Roles & Permissions (`/dealer/roles`, `/agent/roles`, the role matrix and member pages) and the super-admin Permission List (`/access-catalog`).
- **Profile vs Settings:** every firm login has a Profile page (`/dealer/profile`, `/agent/profile`, no `guard`): **My Details** (own name, mobile, and email change with a code to the new address), **Firm Details** (owners only; the API refuses others with `4270`) and **Password**. Settings holds only the lists, one permission page each with View / Edit / Remove / Add (dealer `tags`, `task-statuses`, `job-templates`, `references`, `wizard-documents`; agent `work-statuses`, `wizard-documents`); gate each button by its own action. Details in [docs/FRONTEND_INTEGRATION.md](docs/FRONTEND_INTEGRATION.md).
- **Team and owners:** one team list, [`TeamPanel`](src/components/access/TeamPanel.jsx), shows in Roles & Permissions (Team); it is no longer a Settings tab. Members are added with [`AddMemberDialog`](src/components/access/AddMemberDialog.jsx) (email code → details → role or owner); owner actions show only to owners (`useAccess().isOwner`): make/remove owner and **turn access off/on** (⋮ menu; an "Access off" badge marks the row). The super admin manages a firm's logins, owners and access with [`FirmTeamDialog`](src/components/access/FirmTeamDialog.jsx) from the Dealers and Agents pages.
- **Login and forced sign-out:** the login box takes an email **or** a 10-digit mobile number (`loginNameField` in `lib/inputMasks.js`, sent as `identifier`). A `403` with `4022` (firm paused) or `4023` (this login's access turned off) from any request signs the user out with the blocking popup ([`lib/accessPaused.js`](src/lib/accessPaused.js), [`AccessPausedDialog`](src/components/modals/AccessPausedDialog.jsx): "Access paused" / "Access turned off"). Signed-in dealer/agent tabs poll `GET /auth/session` every 10 seconds so an idle tab is signed out within about 15 seconds.

## Conventions

- Components `PascalCase`; hooks `use*`; services `*Service`; import via `@/`.
- CSV export via `downloadCSV`; dates/currency via the `lib/utils` formatters (`en-IN`).
- Keep pages thin: data fetching in the page, presentation in components, validation in the form's Zod schema.
