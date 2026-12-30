---
name: wire-rbac-page
description: >-
  Add a page/action to the roles & permissions catalog and gate it end to end in EDEALER_RECORD +
  RTO-Super-Admin (access-catalog.ts → requireAccess route gate → useAccess button/route guard →
  docs). Use when the user says "wire RBAC for a page", "add a permission", "gate this button/route",
  or "set up DEALER/AGENT access".
---

# Wire a permission (catalog → route → UI)

Deterministic checklist. For design questions or access debugging, delegate to the `rbac-specialist` agent.

## 0. Read first
`EDEALER_RECORD/docs/database/RBAC.md` and `EDEALER_RECORD/src/config/access-catalog.ts`.

## 1. Catalog
- Pick the app (`DEALER`, `AGENT`, or both with the SAME page code when it is the same feature).
- Add the page (`code`, `label`, `route` — the frontend route, or `null` for a section inside another screen) and its actions (`code`, `label`, `kind: 'FIELD'` only for show/hide switches like money).
- Decide if a built-in role gets it (`BUILT_IN_ROLES`: dealer Employee, agent Staff).

## 2. Backend gate
- In the route file: `requireAccess('page', 'action')` (or `requireAnyAccess([...], [...])`, `requireAppAccess({ DEALER: [...], AGENT: [...] })`) after `authenticate`, before `validate`. A wrong code fails at route load.
- In logic that branches on a permission: `await requestCan(req, 'page', 'action')`.
- Returns money? Redact with `getMoneyVisibility(req)` from `src/utils/money-visibility.ts`.

## 3. Frontend
- Button/section: `const { can } = useAccess()` → `can('page', 'action')`. Money: `useMoneyVisibility()`.
- A routed page: wrap it in `guard('/route', <Page />)` in `App.jsx` (detail pages use their list page's route) and add the nav item in `src/lib/constants.js` — the sidebar filters by `canRoute`.
- New UI text gets a Gujarati entry.

## 4. Verify
Restart the API (log: "Access catalog synced: N pages, M actions"). Check as owner (everything), as a member without the grant (403/4250, button hidden), and after granting it in Roles & Permissions.

## 5. Docs
API.md: a `**Permission:** \`page.action\`` line on the endpoint (and the RBAC summary table). Do not commit unless asked.
