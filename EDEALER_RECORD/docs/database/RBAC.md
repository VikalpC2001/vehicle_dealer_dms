# Roles & permissions (RBAC)

Who may do what inside a **dealer firm** or an **agent firm**. Each firm's owner builds roles from a fixed list of pages and actions, gives a role to each team member, and can allow or deny single actions for one member. The super admin can rename the list's rows and switch them off for everyone.

This model replaced, in 2026-12, the old fixed-capability dealer roles (`DealerRole`, `/dealer-roles/*`, `requireCapability`) and the first generic RBAC draft (`/roles/*`, `/rbac/*`, `UserRole`). The old tables stay in the schema only so a rollback still works. Do not use them.

| Part                                                                  | Where                                                                                          |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| The catalog (pages, actions, built-in roles, old-role conversion map) | [`src/config/access-catalog.ts`](../../src/config/access-catalog.ts)                           |
| Resolving a caller's rights                                           | [`src/services/access-rights.service.ts`](../../src/services/access-rights.service.ts)         |
| Route gates                                                           | [`src/middlewares/access.middleware.ts`](../../src/middlewares/access.middleware.ts)           |
| Roles, members, catalog sync                                          | `src/services/access-role.service.ts`, `access-member.service.ts`, `access-catalog.service.ts` |
| Money hiding                                                          | [`src/utils/money-visibility.ts`](../../src/utils/money-visibility.ts)                         |
| API (`/api/v1/access/*`)                                              | [API.md → Access (roles & permissions)](../api/API.md#access-roles--permissions)               |
| Migration                                                             | `prisma/migrations/20261230090000_access_roles_permissions/`                                   |

## Tables

| Model (table)                                                   | What it holds                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Module` (`modules`)                                            | A group of pages for one app: `moduleType` (`DEALER` / `AGENT`), `code` (stable key from the code catalog; `null` = an old row that is ignored), `moduleName` (label from code), `customLabel` (super-admin rename), `isActive` (super-admin switch), `sortOrder`. Unique `(moduleType, code)`.                                                                                                    |
| `Page` (`pages`)                                                | One page: `slug` = the page **code** used by gates and the frontend, `pageName` (label from code), `route` (frontend route, or `null` for a section inside another screen), `customLabel`, `isActive`, `inCatalog` (`false` = no longer in the code catalog), `sortOrder`. Unique `(moduleId, slug)`; the code catalog keeps codes unique per app.                                                 |
| `PageAction` (`page_actions`)                                   | One action of a page: `actionName` = the action **code**, `label`, `kind` (`ACTION` = a button or verb, `FIELD` = a money figure the member may see), `customLabel`, `isActive`, `inCatalog`, `sortOrder`. Unique `(pageId, actionName)`.                                                                                                                                                          |
| `Role` (`roles`)                                                | A firm's role: `roleType` (`DEALER` / `AGENT`) + `typeId` (dealer id or agent id), `roleName` (unique per firm), `description`, `version` (optimistic lock, +1 on every matrix save), `isActive` (a switched-off role grants nothing), `systemKey` (`EMPLOYEE` / `STAFF` for the built-in role, else `null`; unique per firm), `legacyDealerRoleId` (set when converted from an old `DealerRole`). |
| `RolePage` (`role_pages`)                                       | The role grants a page when `canAccess = true`. Without it, none of the page's action defaults count for the role. Unique `(roleId, pageId)`.                                                                                                                                                                                                                                                      |
| `RolePermission` (`role_permissions`)                           | The role's default for one action of a page: `isAllowed`. No row = deny. Unique `(roleId, pageId, actionId)`.                                                                                                                                                                                                                                                                                      |
| `MemberPermissionOverride` (`member_permission_overrides`)      | A one-off allow (`allowed = true`) or deny (`false`) of one action for one member. Exactly one of `dwuId` (dealer employee) / `awuId` (agent staff) is set (SQL `CHECK`). Deleted with the member link, and when the member's role changes. Unique `(dwuId, actionId)` and `(awuId, actionId)`.                                                                                                    |
| `DealerWiseUser` (`dealer_wise_user`)                           | A dealer's team member. `isOwner` = an owner of the firm (one or more). `isActive` / `deactivatedAt` = the access switch (below). `accessRoleId` → `Role` (`onDelete: Restrict`; `null` = the built-in Employee role). `roleId` is the **legacy** `DealerRole` link (unused).                                                                                                                                                                                                    |
| `AgentWiseUser` (`agent_wise_user`)                             | An agent's team member. `isOwner` = an owner of the firm (one or more). `isActive` / `deactivatedAt` = the access switch (below). `accessRoleId` → `Role` (`onDelete: Restrict`; `null` = the built-in Staff role).                                                                                                                                                                                                                                                              |
| Legacy: `DealerRole` (`dealer_role`), `UserRole` (`user_roles`) | Not used. `DealerRole` is read once on start to convert old roles (below).                                                                                                                                                                                                                                                                                                                         |

Every role, override and member is scoped to one firm: the service checks that a role's `typeId` / `roleType` and a member's firm match the caller's firm (`4254` / `4257` otherwise).

## Resolution

`resolveRightsForUser(req.user)` runs once per request (cached on the request, so several gates and money checks share it) and reads the database fresh, so a role change applies on the member's next request with no new sign-in.

1. **Super admin** → `app: 'ADMIN'`; every gate passes.
2. A login with no firm, or whose `dealer_wise_user` / `agent_wise_user` row no longer matches the token's firm → no rights.
3. **Owner** (`isOwner = true`) → every page and action that is switched on.
4. **Everyone else** → their role (`accessRoleId`, or the firm's built-in role when `null`) plus their overrides:
   - On a page the role grants: `allowed = override ?? roleDefault ?? false`.
   - A page the role does not grant opens only when an override allows one of its actions. Then only actions with an allowing override are on.
   - A switched-off role (`isActive = false`) grants no page: only overrides count.
5. Only **switched-on** rows count, for everyone, owners included: a module, page or action the super admin switched off does not exist for the resolver. Rows marked `inCatalog = false` and old modules with no `code` are ignored too.

The switched-on catalog is cached in memory for 30 seconds (cleared at once on the instance that runs the sync or a super-admin edit).

The result (`EffectiveRights`) is what `GET /access/me` returns: `app`, `fullAccess`, `version` (changes when the rights change), `member`, `routes` (frontend routes the caller may open) and `pages` (page code → `{ pageId, label, route, keys: { action: boolean }, grantedByRole }`).

### Gates

Every dealer and agent route checks one permission after `authenticate` and before `validate`:

- `requireAccess(page, action)` — the same code in whichever app the caller is in. A code the caller's app does not have denies.
- `requireAnyAccess([page, action], …)` — any one is enough (the same data read from different screens).
- `requireAppAccess({ DEALER: [page, action], AGENT: [page, action] })` — different codes per app; an app left out is denied.
- `requireAccessBy(resolver)` — the code depends on the request (for example a document vs a vehicle photo).
- `requireFirmOwner()` — not a permission: only a firm owner (`isOwner`) or the super admin passes; anyone else gets **403 `4270`** `Only a firm owner can change the firm details.` Used on the firm details (`PATCH /dealers/:id`, `PATCH /agents/me`), which no role or override can open.
- **Whole-list saves** (`POST /dealer-task-statuses`, `POST /agent-statuses` take the full list at once): the route lets in anyone with `create`, `update` or `delete` on the page; the controller then compares the saved list with the new one (`diffListSave` in `src/utils/list-changes.ts`) and calls `assertListChangesAllowed(req, page, changes)`: a new row needs `create`, a changed or moved row `update`, a missing row `delete`. One missing action refuses the whole save (`4250`).

Denied → **403 `4250`** `You do not have permission to do this. Ask your firm owner to allow it.` The codes in gates are checked when the routes load: a typo stops the API from starting. Inside a controller or service use `requestCan(req, page, action)`. The per-route list is in [API.md](../api/API.md#permission-per-route).

### Money fields

`FIELD` actions decide which money figures a member receives. [`money-visibility.ts`](../../src/utils/money-visibility.ts) sets hidden figures to `null` in the response (the key stays):

| Switch                                       | Hides                                                                                                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vehicles.show-purchase-price`               | `purchasePrice`, `purchasePendingNote` (and BUY amounts in vehicle history, the export's Purchase column)                                                                               |
| `vehicles.show-sale-price`                   | `salePrice`, `financeLoanAmount`, `salePaymentMode`, `saleDueDate`, `financeBankId`, each person's `cancelledSalePrice` (and SELL amounts in vehicle history, the export's Sale column) |
| `vehicles.show-profit`                       | vehicle history `summary.grossMarginTotal`, `summary.expenseTotal`, `summary.netProfitTotal`; the export's Profit column                                                                |
| `rto-work.show-cost` or `rto-work.edit-cost` | assignment `cost`, assignment summary `totals.totalCost`                                                                                                                                |

The export's Expenses column and expense `amount`s follow `vehicle-expenses.view`. Writes ignore hidden prices: create/start do not store them, and an update keeps the stored value. An assignment's cost is ignored without `rto-work.edit-cost`.

**An agent never sees a real dealer's money.** For an agent, only placeholder dealers the agent owns follow the agent's own switches. Every other dealer (a real dealer that granted the agent) is treated as "all hidden", for reads and writes: prices and expense amounts come back `null`, hidden prices are not written, and expense writes are refused (`assertCanChangeDealerMoney`, `403 4250`). `GET /process-assignments/:id/details` never returns the dealer's prices to an agent.

The Payments, Banks and Ledger screens are not covered by these switches: they are gated by their own pages (`payments`, `banks`, `ledger`).

### Self-protection

- Roles and overrides do not apply to owners: giving an owner a role or overrides → `400 4256`. An owner's team link cannot be deleted → `403 4256` (take away their owner access first).
- Only an owner (or the super admin) adds an owner or changes owner access → `403 4263`, or turns access on or off → `403 4269`. A firm keeps at least one owner whose access is on → `409 4264`.
- A member cannot change their own role, overrides, owner access or access switch, or the matrix of the role they hold, and cannot delete their own team link → `403 4260`.

## The catalog

The source of truth is `ACCESS_CATALOG` in `access-catalog.ts`. Conventions: `list` = see the list, `view` = open one record, `create` / `update` / `delete` as named; other verbs are page-specific. A page code is unique within its app. The same code in both apps means the same feature (for example `vehicle-documents`), so shared screens and shared API routes can check one code for dealer employees and agent staff alike.

**Settings pages (2027-01).** Settings is one page per list, each with `view`, `update` (shown as Edit), `delete` (Remove) and `create` (Add): dealer `tags`, `task-statuses`, `job-templates`, `references`, `wizard-documents`; agent `work-statuses`, `wizard-documents`. They share the Settings route (`/dealer/settings`, `/agent/settings`), so a member who can view any of them can open Settings and sees only those tabs. They replaced the single `settings` page and its `manage-*` actions (those rows are now `inCatalog = false`); roles and overrides were carried over (see **Catalog sync on start**). The firm details are **not** a permission any more: only owners see and change them (Profile page, `requireFirmOwner`). The team list lives only in Team and roles.

**Own details.** Every login edits their own name and mobile number (`PATCH /auth/me`) and changes their sign-in email with a code sent to the new address (`POST /auth/me/email/code` → `/verify`). These are not permissions: every signed-in user may do it for themselves.

### Dealer app (`DEALER`)

| Module                    | Page (`code`)                        | Route                     | Actions                                                                                                                                                       |
| ------------------------- | ------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview (`overview`)     | Dashboard (`dashboard`)              | `/dealer/dashboard`       | `view`                                                                                                                                                        |
| Vehicles (`vehicles`)     | Vehicle Processes (`vehicles`)       | `/dealer/processes`       | `list`, `view`, `create`, `update`, `delete`, `change-status`, `manage-tags`, `show-purchase-price` (FIELD), `show-sale-price` (FIELD), `show-profit` (FIELD) |
| Vehicles (`vehicles`)     | Seller and buyer (`vehicle-persons`) | section                   | `view`, `create`, `update`, `change-buyer`, `revoke-buyer`                                                                                                    |
| Vehicles (`vehicles`)     | Documents (`vehicle-documents`)      | section                   | `view`, `upload`, `replace`, `delete`, `export`                                                                                                               |
| Vehicles (`vehicles`)     | Vehicle photos (`vehicle-photos`)    | section                   | `view`, `upload`, `set-profile`, `delete`                                                                                                                     |
| Vehicles (`vehicles`)     | Photo Bin (`photo-bin`)              | section                   | `view`, `restore`, `delete-forever`                                                                                                                           |
| Vehicles (`vehicles`)     | Expenses (`vehicle-expenses`)        | section                   | `view`, `create`, `update`, `delete`                                                                                                                          |
| Vehicles (`vehicles`)     | Comments (`vehicle-comments`)        | section                   | `view`, `create`                                                                                                                                              |
| Vehicles (`vehicles`)     | Vehicle History (`vehicle-history`)  | `/dealer/vehicle-history` | `view`                                                                                                                                                        |
| Vehicles (`vehicles`)     | Export (`export`)                    | `/dealer/export`          | `export`                                                                                                                                                      |
| Vehicles (`vehicles`)     | Bin (`bin`)                          | `/dealer/bin`             | `list`, `restore`, `delete-forever`                                                                                                                           |
| Tasks (`tasks`)           | Task Board (`task-board`)            | `/dealer/board`           | `view`, `view-all`, `create`, `update`, `delete`, `comment`                                                                                                   |
| Agents and RTO (`agents`) | Agents (`agents`)                    | `/dealer/agents`          | `list`, `view`, `add`, `switch`, `remove`                                                                                                                     |
| Agents and RTO (`agents`) | RTO work on a vehicle (`rto-work`)   | section                   | `view`, `assign`, `cancel`, `edit-cost`, `show-cost` (FIELD)                                                                                                  |
| Money (`money`)           | Payments (`payments`)                | `/dealer/payments`        | `view`, `record`, `void`, `edit-deal`                                                                                                                         |
| Money (`money`)           | Banks (`banks`)                      | `/dealer/banks`           | `list`, `view`, `create`, `update`, `delete`, `settle`, `void`                                                                                                |
| Money (`money`)           | Ledger (`ledger`)                    | `/dealer/ledger`          | `view`, `create`, `reverse`, `settle`                                                                                                                         |
| Settings (`settings`)     | Tags (`tags`)                        | `/dealer/settings`        | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)     | Task Statuses (`task-statuses`)      | `/dealer/settings`        | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)     | Job Templates (`job-templates`)      | `/dealer/settings`        | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)     | References (`references`)            | `/dealer/settings`        | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)     | Wizard Documents (`wizard-documents`) | `/dealer/settings`        | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)     | Team and roles (`team`)              | `/dealer/roles`           | `view`, `add-member`, `remove-member`, `manage-roles`, `assign-roles`                                                                                         |

### Agent app (`AGENT`)

| Module                            | Page (`code`)                           | Route                               | Actions                                                                                                                                                       |
| --------------------------------- | --------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview (`overview`)             | Dashboard (`dashboard`)                 | `/agent/dashboard`                  | `view`                                                                                                                                                        |
| Work (`work`)                     | Task Board (`agent-board`)              | `/agent/board`                      | `view`, `move`                                                                                                                                                |
| Work (`work`)                     | Assignments (`assignments`)             | `/agent/assignments`                | `list`, `view`, `change-status`                                                                                                                               |
| Work (`work`)                     | RTO receipt and RC book (`rto-receipt`) | section                             | `view`, `update`                                                                                                                                              |
| Dealers and vehicles (`vehicles`) | Dealers (`dealers`)                     | `/agent/dealers`                    | `list`, `create`, `update`, `delete`, `connect`, `manage-tags`                                                                                                |
| Dealers and vehicles (`vehicles`) | Vehicles (`vehicles`)                   | `/agent/dealers/:dealerId/vehicles` | `list`, `view`, `create`, `update`, `delete`, `change-status`, `manage-tags`, `show-purchase-price` (FIELD), `show-sale-price` (FIELD), `show-profit` (FIELD) |
| Dealers and vehicles (`vehicles`) | Seller and buyer (`vehicle-persons`)    | section                             | `view`, `create`, `update`, `change-buyer`, `revoke-buyer`                                                                                                    |
| Dealers and vehicles (`vehicles`) | Documents (`vehicle-documents`)         | section                             | `view`, `upload`, `replace`, `delete`, `export`                                                                                                               |
| Dealers and vehicles (`vehicles`) | Vehicle photos (`vehicle-photos`)       | section                             | `view`, `upload`, `set-profile`, `delete`                                                                                                                     |
| Dealers and vehicles (`vehicles`) | Photo Bin (`photo-bin`)                 | section                             | `view`, `restore`, `delete-forever`                                                                                                                           |
| Dealers and vehicles (`vehicles`) | Expenses (`vehicle-expenses`)           | section                             | `view`, `create`, `update`, `delete`                                                                                                                          |
| Dealers and vehicles (`vehicles`) | Comments (`vehicle-comments`)           | section                             | `view`, `create`                                                                                                                                              |
| Dealers and vehicles (`vehicles`) | Vehicle tasks (`vehicle-tasks`)         | section                             | `view`, `create`, `update`, `delete`                                                                                                                          |
| Dealers and vehicles (`vehicles`) | Bin (`bin`)                             | `/agent/bin`                        | `list`, `restore`, `delete-forever`                                                                                                                           |
| Money (`money`)                   | Ledger (`ledger`)                       | `/agent/ledger`                     | `view`, `create`, `reverse`, `settle`                                                                                                                         |
| Settings (`settings`)             | Work Statuses (`work-statuses`)         | `/agent/settings`                   | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)             | Wizard Documents (`wizard-documents`)   | `/agent/settings`                   | `view`, `update` (Edit), `delete` (Remove), `create` (Add)                                                                                                    |
| Settings (`settings`)             | Staff and roles (`team`)                | `/agent/roles`                      | `view`, `add-member`, `remove-member`, `manage-roles`, `assign-roles`                                                                                         |

## Built-in roles

Each firm has exactly one built-in role (`Role.systemKey`), created on first use (when the firm's roles or team are listed, or when a member who is not the owner makes a request). It can be renamed and its matrix edited, but it cannot be switched off or deleted (`409 4253`). If the firm already has a role with the built-in role's name, that role is adopted as the built-in one and switched on (its grants are kept). A member with `accessRoleId = null` is on the built-in role; choosing the built-in role for a member stores `null`.

| App    | Name (`systemKey`)        | Starts with                                                                                                                                                                                                                                                                                  |
| ------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DEALER | **Employee** (`EMPLOYEE`) | View only: `dashboard.view`; `vehicles.list`, `vehicles.view`; `vehicle-persons.view`; `vehicle-documents.view`; `vehicle-photos.view`; `vehicle-comments.view`; `vehicle-history.view`; `task-board.view`, `task-board.update` (own tasks only, since `view-all` is off). No money figures. |
| AGENT  | **Staff** (`STAFF`)       | Every page and action of the agent app **except the `team` page**: dashboard, task board, assignments, RTO receipt, dealers, vehicles (including the three money switches), every vehicle section, vehicle tasks, Bin, ledger, and the Settings pages `work-statuses` and `wizard-documents`. |

## Owners

An owner (`isOwner = true`) has full access and manages the team, roles and other owners. A firm can have **several owners** and always keeps **at least one whose access is on**.

- **First owner — dealer:** the login that registered the dealership.
- **First owner — agent:** the login that self-registered the agent, the invited agent's first login (`POST /agent-invitations/accept/:token`), or the login made by the super admin with `POST /agents/with-user` when the agent has no owner yet.
- **More owners:** only an owner of the firm, or the super admin, can add one — a new login with `isOwner: true` (`POST /access/members`, or `POST /access/admin/firms/:kind/:firmId/members` for the super admin), or an existing member made an owner (`PUT /access/members/:memberId/owner`, or the super admin's `/access/admin/firms/…/owner`). Members with team rights who are not owners cannot (`403 4263`).
- **Taking owner access away:** same people, never your own (`403 4260`), never the last owner whose access is on (`409 4264`). It runs with the firm's row locked (`SELECT … FOR UPDATE`) and re-checks that the caller is still an owner, so two owners removing each other at once cannot leave the firm without one. The member goes back to the built-in role.
- Making someone an owner, or taking it away, clears their role and one-off permissions. An owner's link cannot be deleted; take away owner access first.

## Turning access off

An owner (or the super admin) can turn any other login's access off — a member or another owner — and back on: `PUT /access/members/:memberId/active` (super admin: `PUT /access/admin/firms/:kind/:firmId/members/:memberId/active`). It sets `isActive` and `deactivatedAt` on the member link; the role, overrides and owner flag stay.

- **Off:** the person cannot sign in, by email or mobile number (`issueUserAccessToken` and `POST /auth/refresh` → `403 4023`), and `authenticate` rejects their live sessions with `403 4023`. That check shares the session-version lookup and its ~5-second cache (`session-version.service.ts`: one query returns `tokenVersion` and whether the member link is on), and the instance that made the change updates the cache at once. The web app's heartbeat (`GET /auth/session`, every 10 seconds) signs an open, idle tab out within about 15 seconds.
- **Sessions end for good:** turning access off also raises `User.tokenVersion` in the same transaction, so turning it back on does not bring the old sessions back (`401 4014` / `4017`); the person signs in again.
- **Who:** owners whose own access is on, and the super admin. Not yourself (`403 4260`), not a non-owner (`403 4269`). A firm keeps at least one owner whose access is on (`409 4264`; only reachable by the super admin, since an owner caller is one). Like owner changes, it runs with the firm's row locked and re-checks the caller, so two owners turning each other off at once cannot both win.
- Taking owner access away and the "last owner" rule both count only owners whose access is on, so an owner whose access is off can lose owner access.

## Adding a team member

Every new login is checked by email first, so nobody is added with a mistyped or someone else's address:

1. `POST /access/members/email-code` — a 6-digit code goes to the new member's email (`EmailOtp` with purpose `MEMBER_EMAIL_VERIFICATION`; its `userId` is the person adding, the new member has no login yet). One code per adder and email; 30 seconds between codes (`429 4266`).
2. `POST /access/members/email-code/verify` — the member reads the code out; a right code is used up and gives an `emailToken` (a JWT signed with its own key, valid 30 minutes, bound to the adder and the email; it is never accepted as a login). 5 wrong codes throw the code away (`EmailOtp.attempts`, `400 4267`).
3. `POST /access/members` — name, 10-digit mobile (not used by another login: it is also a login name, `409 4096`), password, the `emailToken`, and a role (default the built-in role; another role needs `team.assign-roles`) or `isOwner: true` (owners only). The login (`emailVerified = true`) and the firm link are created in one transaction.

The old routes that created or re-linked a login without this check (`POST /dealer-wise-users`, `/with-user`, `PATCH /:id`, and the agent ones) were removed.
- **Back-fill (in the migration):** logins made before the owner flag existed were never marked. For each **dealer with no owner**, the migration marks one login: the one whose email matches the dealer's email, else one without an old `DealerRole`, else the oldest. For each **agent** (the flag is new), it marks the login whose email matches the agent's email, else the oldest.

## Catalog sync on start

`syncAccessCatalog()` runs on every API start, before the first request. A failure stops the start-up, so a release with a broken catalog never goes live. It is idempotent:

- Creates or updates every module, page and action by code (label, route, kind, order). The super admin's renames and on/off switches are kept.
- Pages and actions the code no longer lists are marked `inCatalog = false`. Their grants are kept, so putting them back restores them.
- A **new `ACTION`** on a page that already existed is added to every role that grants the page, with that role's value for the page's `update` action (denied when the page has no `update`). **New `FIELD`s and new pages start denied** for every role (owners get them at once).
- **Carry-over for a page split out of an older one** (`CatalogPageSpec.carryOver = { page, action }`): when such a page is created for the first time, every role that had the old page granted **and** the old action allowed gets the new page with **all** its `ACTION`s allowed, and every one-off override on the old action (allow or deny) is copied to each new action. This runs in one transaction with the page's creation (`createPageCarryingGrants`), so it happens exactly once; later starts see the page and skip it. Used in 2027-01 when the single Settings page was split into one page per list (below), so nobody lost what they could do.

Then `convertLegacyDealerRoles()` runs once: every old `DealerRole` becomes a dealer role with the same name (`<name> (old)` when the name is taken), whose grants are the pages every employee could open before plus the mapping of its old capabilities below. Its employees (not owners, with no new role yet) are moved onto it. Converted roles are remembered by `legacyDealerRoleId`, so it never runs twice for the same role. Employees who had no old role land on the built-in Employee role. Unlike the sync, a failed conversion is only logged: it does not stop the start-up, and it is tried again on the next start.

| Old capability         | Becomes                                                                                                                                                                                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (every converted role) | `dashboard`: view; `vehicles`: list, view; `vehicle-persons`: view; `vehicle-documents`: view; `vehicle-photos`: view; `vehicle-comments`: view; `vehicle-history`: view; `task-board`: view, update                                                       |
| `processes.view`       | `vehicles`: list, view; `vehicle-persons`: view; `vehicle-documents`: view, export; `vehicle-photos`: view; `photo-bin`: view; `vehicle-expenses`: view; `vehicle-comments`: view                                                                          |
| `processes.manage`     | `vehicles`: list, view, create, update, delete, change-status, manage-tags; `vehicle-persons` (all); `vehicle-documents` (all); `vehicle-photos` (all); `photo-bin` (all); `vehicle-expenses` (all); `vehicle-comments` (all); `bin` (all); `export` (all) |
| `tasks.viewAll`        | `task-board`: view, view-all                                                                                                                                                                                                                               |
| `tasks.manage`         | `task-board`: view, create, update, delete, comment                                                                                                                                                                                                        |
| `taskStatuses.manage`  | `task-statuses` (all)                                                                                                                                                                                                                                      |
| `jobTemplates.manage`  | `job-templates` (all)                                                                                                                                                                                                                                      |
| `references.manage`    | `references` (all)                                                                                                                                                                                                                                         |
| `documents.manage`     | `wizard-documents` (all)                                                                                                                                                                                                                                   |
| `employees.manage`     | `team`: view, add-member, remove-member                                                                                                                                                                                                                    |
| `roles.manage`         | `team` (all)                                                                                                                                                                                                                                               |
| `agents.manage`        | `agents` (all); `rto-work`: view, assign, cancel, edit-cost                                                                                                                                                                                                |
| `ledger.view`          | `ledger`: view                                                                                                                                                                                                                                             |
| `payments.view`        | `payments`: view; `banks`: list, view; `vehicles`: show-purchase-price, show-sale-price, show-profit; `rto-work`: show-cost                                                                                                                                |
| `payments.manage`      | `payments` (all); `banks` (all); `vehicles`: show-purchase-price, show-sale-price, show-profit; `rto-work`: show-cost                                                                                                                                      |

## Super admin: rename and switch off

`GET /access/admin/catalog?app=DEALER|AGENT` shows the whole catalog of one app (switched-off rows included) with how many roles grant each page. `PATCH /access/admin/catalog/:kind/:id` (`kind` = `module` | `page` | `action`):

- `label` — the shown name (`customLabel`). `null` or blank goes back to the label from the code.
- `isActive` — the switch. A switched-off row is hidden from **everyone, owners included**: switching off a module hides all its pages; a switched-off page or action is no longer granted by any role or override. The stored grants stay, so switching it back on restores them. A role-matrix save only replaces switched-on rows, so it never wipes grants on switched-off ones.

Codes cannot be changed or new rows added here: that is done in code.

## How to add a page or action

1. **Catalog** — add the page (with its `route`, or `null` for a section) or the action to the right app in `ACCESS_CATALOG` (`src/config/access-catalog.ts`). Use `kind: 'FIELD'` for a money figure. For a feature that exists in both apps, use the same page code in both.
2. **Gate the route** — `requireAccess('page', 'action')` (or `requireAnyAccess` / `requireAppAccess` / `requireAccessBy`) after `authenticate`, before `validate`. In code, use `requestCan(req, 'page', 'action')`.
3. **Money** — if the endpoint returns prices, profit, expenses or agent cost, redact them with `money-visibility.ts` and ignore hidden values on writes.
4. **Frontend** — check the same code: `useAccess().can('page', 'action')` for buttons, `canPage` for sections, `canRoute` for pages (RTO-Super-Admin `src/hooks/useAccess.js`).
5. **Restart the API** — the sync writes the new rows. A new action on an existing page goes to the roles that grant the page with their `update` value; a new page or FIELD starts denied until an owner grants it (owners have it at once). When a new page takes over an action of an older page, give it `carryOver: { page, action }` so the roles that had that action get the new page.
6. **Docs** — add the **Permission:** line and the summary-table row in [API.md](../api/API.md#permission-per-route), and the request in Postman.

To **remove** a page or action, delete it from the catalog and remove its gates (a gate that names an unknown code stops the start-up). The rows are marked `inCatalog = false` and their grants are kept. **Renaming a code** is a remove plus an add: grants do not carry over (unless the new page uses `carryOver`).

## Migration

`20261230090000_access_roles_permissions` adds the `PermissionKind` enum; `code`, `custom_label`, `is_active` on `modules`; `route`, `custom_label`, `is_active`, `in_catalog` on `pages`; `kind`, `custom_label`, `is_active`, `in_catalog` on `page_actions`; `description`, `version`, `is_active`, `system_key`, `legacy_dealer_role_id` on `roles`; the `role_pages` and `member_permission_overrides` tables (with the one-member `CHECK`); `access_role_id` on `dealer_wise_user` and `agent_wise_user`; `is_owner` on `agent_wise_user`; and the owner back-fill above. Nothing is dropped, so the previous release still runs on the new schema.

`20261231090000_member_email_verification` adds the `MEMBER_EMAIL_VERIFICATION` value to `OtpPurpose` and `attempts` (default 0) to `email_otps`. Both are additive.

`20261231100000_member_access_switch` adds `is_active` (default `true`) and `deactivated_at` to `dealer_wise_user` and `agent_wise_user`. Every existing login stays on. Additive.
