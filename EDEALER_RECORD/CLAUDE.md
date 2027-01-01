# EDEALER_RECORD — Backend Rulebook

Express 4 + TypeScript 5 (strict) + Prisma 5 + PostgreSQL API for the RTO dealer/agent platform. Clean layered architecture, Zod validation, JWT/OTP/WebAuthn auth, and a full RBAC layer.

> Companion docs in [`docs/`](docs/): [DOMAIN_GLOSSARY](docs/DOMAIN_GLOSSARY.md) · [DATA_MODEL](docs/DATA_MODEL.md) · [API_CONVENTIONS](docs/API_CONVENTIONS.md) · [ROADMAP](docs/ROADMAP.md). Existing references: [docs/api/API.md](docs/api/API.md), [docs/database/RBAC.md](docs/database/RBAC.md), [docs/postman/](docs/postman/).

## Run & tooling

```bash
npm install                 # also runs `prisma generate` (postinstall)
cp .env.example .env        # then set DATABASE_URL, JWT_SECRET, GEMINI_API_KEY, etc.
npx prisma migrate dev      # applies prisma/migrations to your local database
npm run dev                 # tsx watch src/server.ts → http://localhost:4002
```

Other scripts: `build` (tsc), `start` (node dist), `lint` / `lint:fix` (eslint src --ext .ts), `format` (prettier), `prisma:migrate|deploy|status|studio|generate`, `prisma:seed` (dev seed), `prisma:seed:geography` (states + cities), `bootstrap:production` (first super-admin + default document categories; run by `deploy/scripts/bootstrap.sh`). **No test runner exists yet** — don't invent test commands. Port `4002`, prefix `/api/v1` (configurable via `PORT` / `API_PREFIX`). Liveness `GET /health`, readiness `GET /health/ready`.

### Database migrations — production applies them, so never `db push` a schema change

- Change `prisma/schema.prisma`, then `npx prisma migrate dev --name <change>` and commit the new folder in `prisma/migrations/`. Every deploy runs `prisma migrate deploy` before starting the new API (`deploy/scripts/deploy.sh`); CI fails when the schema and the migrations disagree.
- `prisma/migrations/20261014000000_baseline` is the whole schema at the move to Docker deployment. The earlier, incomplete history is kept (not applied) in `prisma/migrations-legacy/`.
- A local database made earlier with `db push` (no `_prisma_migrations` table): mark the baseline as applied **once** — `npx prisma migrate resolve --applied 20261014000000_baseline` — then use `migrate dev` as above. If `migrate dev` ever offers to **reset** the database, answer no and investigate the drift instead.
- `prisma:push` is for throwaway experiments only: it creates no migration, so production would never get the change.
- Keep migrations backward-compatible (add, backfill, then remove in a later release): a rollback runs the previous code on the newer schema.

Production deployment (Docker, OCI, Cloudflare, GitHub Actions) is documented in [`../deploy/README.md`](../deploy/README.md).

## Architecture — strict layering

```
Route → Controller → Service → Repository → Prisma
         (HTTP)      (logic)   (DB access)
```

- **Controllers** (`src/controllers/`): HTTP only. Extract the validated body, call a service, then `sendSuccess(res, message, data, statusCode)`. **Never** import `prisma`. **Never** `try/catch` — let errors propagate to the global handler.
- **Services** (`src/services/`): business logic and orchestration. Throw `AppError(message, StatusCodes.X, appCode)` for rule violations. Import repositories, **never** `prisma` directly. Export named async functions, not classes.
- **Repositories** (`src/repositories/`): the **only** layer that touches `prisma`. One file per model. Export `CreateXData` / `UpdateXData` input interfaces and CRUD functions (`createX`, `findXById`, `listX`, `updateX`, `deleteX`). Return Prisma types.
- **Validations** (`src/validations/`): Zod schemas wrapping `{ body?, params?, query? }`, applied via the `validate()` middleware. Export the inferred body/params types next to each schema.

**Canonical template to copy:** the `dealer-status` slice —
[controller](src/controllers/dealer-status.controller.ts) · [service](src/services/dealer-status.service.ts) · [repository](src/repositories/dealer-status.repository.ts) · [routes](src/routes/dealer-status.routes.ts) · [validation](src/validations/dealer-status.validation.ts). **Read it before writing a new resource.**

## File-creation order for a new resource (8 steps)

For a resource `widget` (singular, kebab-case; route group `/widgets`):

1. **Prisma** — add/confirm the model in `prisma/schema.prisma` and run a migration (use the `add-prisma-model` skill / `prisma-schema-specialist` agent).
2. **Repository** `src/repositories/widget.repository.ts` — `CreateWidgetData`/`UpdateWidgetData` interfaces + CRUD fns. All `prisma` calls live here. Use `prisma.$transaction` for multi-step writes (see dealer-status `syncDealerStatusesForDealer`).
3. **Validation** `src/validations/widget.validation.ts` — Zod `z.object({ body/params/query })` + `export type CreateWidgetBody = z.infer<typeof createWidgetSchema>['body']`.
4. **Service** `src/services/widget.service.ts` — business rules, `AppError` throws, dealer-scope enforcement. Calls the repository.
5. **Controller** `src/controllers/widget.controller.ts` — thin handlers calling the service + `sendSuccess`.
6. **Routes** `src/routes/widget.routes.ts` — `router.use(authenticate)`, then `router.<verb>('/', validate(schema), asyncHandler(handler))`.
7. **Register** in [`src/routes/index.ts`](src/routes/index.ts): `import widgetRoutes from './widget.routes'` and `router.use('/widgets', widgetRoutes)`.
8. **Docs** — add/update the endpoint in `docs/api/API.md` and `docs/postman/EDealer-API.postman_collection.json` (use the `update-api-docs` skill). **This is part of the definition of done.**

Then run `npm run lint`.

## Conventions

- **Naming:** files & routes `kebab-case` (`vehicle-process.service.ts`, `/vehicle-processes`); functions/vars `camelCase`; constants/env `UPPER_SNAKE_CASE`; Prisma models `PascalCase` + `@@map("snake_case")`; columns `camelCase` field + `@map("snake_case")`.
- **No `any`.** Use `unknown` + narrowing or a real type. **`import type`** for type-only imports.
- **JSDoc on every exported function.** Repositories document the create/update interfaces.
- **UUID PKs** via `@default(dbgenerated("gen_random_uuid()")) @db.Uuid`; timestamps `@db.Timestamp(6)`.
- **Prettier:** single quotes, trailing commas, 100 print width, 2-space indent.
- Passwords hashed with bcrypt (`config.BCRYPT_SALT_ROUNDS`); never log passwords, tokens, or secrets.

## Responses & errors

Use the helpers in [`src/utils/api-response.ts`](src/utils/api-response.ts):

- `sendSuccess(res, message, data, statusCode = 200)` → `{ statusCode, message, data }`.
- `sendPaginated(res, message, items, meta)` → `{ statusCode, message, data: { data: items, meta } }`.
- Build pagination with `parsePagination(query)` → `{ skip, take }` and `buildPaginationMeta(total, query)` from [`src/utils/pagination.ts`](src/utils/pagination.ts) (default limit 10, max 100).

For errors, **throw** `new AppError(message, StatusCodes.X, appCode)` from services; wrap handlers with `asyncHandler` in the route file so rejections reach the global `errorHandler` ([`src/middlewares/error.middleware.ts`](src/middlewares/error.middleware.ts)), which also maps Prisma errors: `P2002 → 409 (4090)`, `P2025 → 404 (4040)`, `P2003 → 400 (4000)`. The Zod `validate()` middleware returns `422` with code `4220` and field errors. See [docs/API_CONVENTIONS.md](docs/API_CONVENTIONS.md) for the full numeric code catalog.

## Auth & multi-tenancy

- `authenticate` ([auth.middleware.ts](src/middlewares/auth.middleware.ts)) verifies the Bearer token and sets `req.user` = `{ sub, email, role, dealerId?, purpose? }`. It rejects `PASSWORD_RESET` tokens. It also rejects tokens whose linked dealer/agent firm is paused by the super-admin (`isActive: false`) with `403`/`4022` on every guarded route (live, short-cached lookup via `firm-access.service.ts`; no `/auth` exemption). It also checks every token's `tv` claim against `User.tokenVersion` (`session-version.service.ts`, same short cache): a password change/reset bumps the version, so older tokens get `401`/`4014` (sign out everywhere). The same lookup says whether the user's firm login has its access turned off by an owner (`DealerWiseUser.isActive` / `AgentWiseUser.isActive`): then `403`/`4023`, checked before the version. Any new code that changes a password must use `updateUserPasswordAndEndSessions` + `recordSessionVersion`; any new sign-in path must go through `issueUserAccessToken` (it refuses `4022` and `4023`). `GET /auth/session` is the cheap heartbeat open screens poll. `authenticatePasswordReset` accepts only `PASSWORD_RESET` tokens (for `POST /auth/reset-password`). `authorize(...roles)` restricts by the **legacy** `Role` enum.
- **Own email change:** a signed-in user changes their sign-in email only with a code sent to the new address (`POST /auth/me/email/code` → `/verify`, [`email-change.service.ts`](src/services/email-change.service.ts), `OtpPurpose.EMAIL_CHANGE`; `4271` own email, `4091` taken). Never change `User.emailId` without that check.
- **Login names:** `POST /auth/login` takes `identifier` = email **or** 10-digit mobile number (`email` still accepted). A mobile number is a login name, so any code that creates a login or changes `User.mobileNo` must call `assertMobileNotTaken` (`409`/`4096`); `findUserForLogin` handles older duplicate numbers (the password picks the account, else `409`/`4024`).
- **Dealer tenancy** — every dealer-scoped query must filter by `dealerId`. Resolve it with helpers from [`src/utils/dealer-scope.ts`](src/utils/dealer-scope.ts):
  - `resolveDealerIdFromRequest(req, explicitId?)` — `ADMIN` must pass an explicit `dealerId`; other roles use the token's `dealerId` (and an explicit value must match it). Throws `4226`/`4032`/`4033`.
  - `assertDealerMatchesToken(req, entityDealerId)` — guards that a fetched resource belongs to the caller's dealer (admins bypass). Throws `4033`/`4034`.
  - Controllers call `resolveDealerIdFromRequest` and pass the result into the service (see `dealer-status.controller.ts`).

## Roles & permissions (RBAC)

Who may do what inside a dealer or agent firm. Full write-up: [docs/database/RBAC.md](docs/database/RBAC.md).

- **The catalog is code:** [`src/config/access-catalog.ts`](src/config/access-catalog.ts) lists, per app (`DEALER` | `AGENT`), the modules → pages (code + frontend route, or `null` for a section inside another screen) → actions (`ACTION`, or `FIELD` for money switches like `show-purchase-price`). The same page code in both apps means the same feature. On API start, `syncAccessCatalog()` writes it to `Module`/`Page`/`PageAction` (a failure stops the start). The super admin can rename rows and switch them off (`/access/admin/catalog`); a switched-off row is hidden from everyone, owners included.
- **Roles per firm:** `Role` (`roleType` + `typeId` = firm id, optimistic `version`) → `RolePage` (page granted) + `RolePermission` (action defaults). Every firm has one built-in role (`systemKey` EMPLOYEE for dealers = view-only vehicles; STAFF for agents = everything except team), editable but not deletable. `DealerWiseUser.accessRoleId` / `AgentWiseUser.accessRoleId` = the member's role (null = the built-in role). `MemberPermissionOverride` = one-off allow/deny per member and action.
- **Resolution** ([`access-rights.service.ts`](src/services/access-rights.service.ts)): super admin and firm owners (`isOwner`) have every switched-on page and action. Otherwise `override ?? roleDefault ?? false`, on pages the role grants plus pages opened only by an override. Default deny.
- **Gate every dealer/agent route** with [`access.middleware.ts`](src/middlewares/access.middleware.ts): `requireAccess(page, action)`, `requireAnyAccess([p, a], …)`, or `requireAppAccess({ DEALER: [p, a], AGENT: [p, a] })`, after `authenticate`, before `validate`. Denial is `403`/`4250`. Codes are checked when the routes load, so a typo fails at start-up. In a controller or service, use `requestCan(req, page, action)`.
- **Money:** responses go through [`src/utils/money-visibility.ts`](src/utils/money-visibility.ts) (`getMoneyVisibility(req)`): a hidden figure comes back `null`, and writes ignore hidden prices. An agent never sees a real dealer's money. A new endpoint that returns prices, profit, expenses or agent cost must redact the same way.
- **Owner-only and whole-list checks** (also in `access.middleware.ts`): `requireFirmOwner()` (owners + super admin only, else `403`/`4270`; used for the firm details `PATCH /dealers/:id` and `PATCH /agents/me`, which no role can open) and `assertListChangesAllowed(req, page, diffListSave(...))` for endpoints that save a whole list at once (task statuses, agent work statuses): new rows need `create`, changed or moved rows `update`, missing rows `delete`.
- **Settings pages:** one page per list, each `view` / `update` (Edit) / `delete` (Remove) / `create` (Add): dealer `tags`, `task-statuses`, `job-templates`, `references`, `wizard-documents`; agent `work-statuses`, `wizard-documents`. They replaced the old single `settings` page (2027-01).
- **Adding a page or action:** add it to `access-catalog.ts`, gate the route, give the frontend the same code, then restart. New actions on an existing page go to the roles that already grant it, using that role's `update` value; new pages and FIELDs start denied — unless the new page takes over an older page's action: then set `carryOver: { page, action }` and the roles (and overrides) that had that action get the new page, once, when it is created.
- **Owners and adding members:** a firm can have several owners and keeps at least one whose access is on (`4264`). Only an owner or the super admin adds an owner or changes owner access (`PUT /access/members/:memberId/owner`, `4263`), or turns a login's access off/on (`PUT /access/members/:memberId/active`, `4269`; turning off also bumps `tokenVersion`, so every session ends for good). Every new login is added through `POST /access/members` after its email is confirmed with a code (`/access/members/email-code` → `/verify` → `emailToken`, [`member-email.service.ts`](src/services/member-email.service.ts)); never add an endpoint that creates or links a firm login without that check. The super admin manages a firm's logins at `/access/admin/firms/:kind/:firmId/members`.
- **Self-protection:** a member cannot change their own role, overrides, owner access or access switch, or the matrix of the role they hold (`4260`). Roles and overrides do not apply to owners (`4256`), and an owner's link cannot be removed (take away owner access first).
- Old models removed in 2026-12: the fixed-capability `DealerRole` model (`/dealer-roles`, `requireCapability`) and the generic `/roles` + `/rbac` sync endpoints. `DealerRole`, `DealerWiseUser.roleId` and `UserRole` stay in the schema only for rollback; do not use them.

## ⚠️ Two meanings of "role"

1. **Legacy JWT claim**: `enum Role { ADMIN, USER }` in [`src/types/index.ts`](src/types/index.ts), used by `authorize()` and the `dealer-scope` helpers (`req.user.role === Role.ADMIN`). Every login token carries `USER`; the super admin is `req.user.isSuperAdmin`.
2. **Access roles**: the RBAC tables above, the real permission model.

**New authorization logic targets the access roles** (`requireAccess`). Keep `authorize()` / `Role.ADMIN` only where existing code already relies on it.

## External services

- **Google Gemini** vision OCR — [`src/services/ai.service.ts`](src/services/ai.service.ts), routes `/ai/*`. Extracts vehicle/owner fields from RC and ID photos. Needs `GEMINI_API_KEY` / `GEMINI_MODEL`.
- **File storage** — two-step signed-URL-style upload (`/upload/generate` then `PUT /upload/file/:key`), local disk today with a GCS provider scaffold in `src/storage/`. See API.md.
- **SMTP** (nodemailer) for OTP emails; **WebAuthn** for passkeys.

## Definition of done

Code compiles + migration created with `prisma migrate dev` and committed (if schema changed) + `docs/api/API.md` and Postman updated + `npm run lint` clean.
