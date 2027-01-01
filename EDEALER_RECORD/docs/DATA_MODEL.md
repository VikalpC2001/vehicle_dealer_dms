# Data Model Reference

Distilled from [`prisma/schema.prisma`](../prisma/schema.prisma). Glossary in [DOMAIN_GLOSSARY.md](DOMAIN_GLOSSARY.md). **The schema is the source of truth** — when in doubt, read it. Regenerate this doc when models change (the `add-prisma-model` skill reminds you).

## Conventions (all models)

- **PKs:** UUID `@default(dbgenerated("gen_random_uuid()")) @db.Uuid`.
- **Tables/columns:** model `PascalCase` + `@@map("snake_case")`; field `camelCase` + `@map("snake_case")`.
- **Timestamps:** `@db.Timestamp(6)`. ⚠️ **Inconsistency:** most models use `createdAt`/`updatedAt`, but `State`, `City`, and `User` use `creationDate`/`modificationDate`. Match the model you're editing.
- **Enums:** `PersonType(SELLER,BUYER)`, `ReferenceType(BUY,SELL)`, `RoleType(DEALER,AGENT)`, `OtpPurpose(SIGNUP_EMAIL_VERIFICATION,PASSWORD_RESET,MEMBER_EMAIL_VERIFICATION,EMAIL_CHANGE)`, `PermissionKind(ACTION,FIELD)`.

## Tenancy rules

Dealer-scoped models carry a `dealerId` and **must be filtered by it** in queries (resolve via `resolveDealerIdFromRequest`): `DealerReference`, `DealerWiseUploadCategory`, `DealerWiseUser`, `VehicleProcess`, `ProcessReference`. ⚠️ `dealerId` is **nullable** on `DealerReference`, `VehicleProcess`, and `ProcessReference` (legacy rows) — handle nulls and use `assertDealerMatchesToken` when reading by id. `Vehicle` is **global** (shared across dealers via its unique `registrationNumber`); a vehicle's dealer association is through its `VehicleProcess` rows.

---

## States & Cities

- **`State`** (`state_data`) — `stateId` PK · `stateName` unique · → `cities City[]`.
- **`City`** (`city_data`) — `cityId` PK · `stateId` FK→State (cascade) · `cityName` · `@@unique([stateId, cityName])`.

## Users & Auth

- **`User`** (`users`) — `userId` PK · `userName` · `password` · `emailId` unique · `mobileNo` (also a login name: `POST /auth/login` accepts the email or this number; not unique in the database, but new and changed numbers must be free — `assertMobileNotTaken`, `409`/`4096`) · `gender?` · `emailVerified` · `isSuperAdmin` · `tokenVersion` (session version, the JWT `tv` claim; a password change/reset increments it → every older token is rejected, i.e. sign out everywhere) · uses `creationDate`/`modificationDate`. Relations: `passkeys`, `userRoles`, `emailOtps`, `dealerWiseUsers`, `assignedProcessTasks` (`ProcessTask` via `ProcessTaskAssignee`).
- **`EmailOtp`** (`email_otps`) — `emailOtpId` PK · `email` · `userId` FK→User (cascade) · `purpose` (OtpPurpose) · `otpHash` · `attempts` (wrong codes, default 0) · `expiresAt` · `@@index([email, purpose])`. For `MEMBER_EMAIL_VERIFICATION` the `userId` is the person adding a team member (the new member has no login yet). For `EMAIL_CHANGE` the `email` is the **new** address the signed-in user wants, and `userId` is that user (the code is sent to the new address; migration `20270101090000_email_change_code`).
- **`Passkey`** (`passkeys`) — `id` PK · `userId` FK→User (cascade) · `credentialId` unique · `credentialPublicKey` Bytes · `counter` · `transports?` · `deviceType?` · `backedUp`.

## Dealers

- **`Dealer`** (`dealers`) — `dealerId` PK · `firmName` · `dealerName` · `address` · `city` · `state` · `pincode` · `mobileNo` unique · `emailId` unique · `displayName` · `whatsappNo` unique · `isSubscribe` (bool, default false) · `isActive` (bool, default true, column `is_active` — super-admin access switch; `false` = paused: the dealer's login users cannot sign in and live sessions get `403`/`4022`; written only by `PATCH /dealers/:id/access`). Relations: `dealerReferences`, `vehicleProcesses`, `processReferences`, `dealerWiseUploadCategories`, `dealerWiseUsers`.
- **`DealerReference`** (`dealer_references`) — `referenceId` PK · `dealerId?` FK→Dealer · `referenceName` · `referenceNumber` · → `processReferences`.
- **`DealerWiseUser`** (`dealer_wise_user`) — `dwuId` PK · `userId` **unique** FK→User (cascade) · `dealerId` FK→Dealer (cascade) · `isOwner` (bool, default false — an owner of the firm: full access, roles do not apply; a firm can have several and keeps at least one whose access is on) · `isActive` (bool, default true, column `is_active` — the owner's access switch for this login; `false` = cannot sign in and live sessions get `403`/`4023`) · `deactivatedAt?` (when it was turned off) · `accessRoleId?` FK→Role (restrict; `null` = the dealer's built-in Employee role) · `roleId?` FK→DealerRole (set null; **legacy**, unused) · `@@index([dealerId])` `@@index([accessRoleId])` · → `overrides` (MemberPermissionOverride). *User↔Dealer is 1:1 (a user belongs to one dealer).*
- **`DealerRole`** (`dealer_role`) — **legacy**, unused: the old fixed-capability dealer roles (`capabilities String[]`). Read once on start to convert them into `Role` rows (see [RBAC.md](database/RBAC.md#catalog-sync-on-start)); kept only so a rollback still works.

## Agents

- **`Agent`** (`agents`) — `agentId` PK · `firmName` · `agentName` · `address?` · `city?` · `state?` · `pincode?` · `mobileNo?` unique · `emailId?` unique · `displayName` · `whatsappNo?` unique · `isSubscribe` (bool, default false) · `isActive` (bool, default true, column `is_active` — super-admin access switch, same meaning as `Dealer.isActive`; written only by `PATCH /agents/:id/access`). *Mirrors `Dealer`; a user links to it via `AgentWiseUser`. See [SUBSCRIPTION_ACCESS_MODEL.md](SUBSCRIPTION_ACCESS_MODEL.md) for the full dealer↔agent model and how `isActive` differs from `isSubscribe` / `approvalStatus`.*
- **`AgentWiseUser`** (`agent_wise_user`) — `awuId` PK · `userId` **unique** FK→User (cascade) · `agentId` FK→Agent (cascade) · `isOwner` (bool, default false — an owner of the firm; several allowed, at least one with access on kept) · `isActive` / `deactivatedAt?` (the access switch, as on `DealerWiseUser`) · `accessRoleId?` FK→Role (restrict; `null` = the agent's built-in Staff role) · `@@index([agentId])` `@@index([accessRoleId])` · → `overrides` (MemberPermissionOverride). *A user belongs to one agent.*

## Master data

- **`RtoService`** (`rto_services`) — `serviceId` PK · `serviceName` unique · `shortName` unique · `orderRank`.
- **`UploadCategory`** (`upload_category`) — `categoryId` PK · `categoryName` unique · `orderRank` · `bothSide` · → `dealerWiseUploadCategories`.
- **`DealerWiseUploadCategory`** (`dealer_wise_upload_category`) — `dwucId` PK · `dealerId` FK→Dealer (cascade) · `uploadCategoryId` FK→UploadCategory (cascade) · `processApi?` · `orderRank` (per dealer) · `isRequired` · `isProcess` · `isViewInStep` · `@@unique([dealerId, uploadCategoryId])` · `@@index([dealerId])` · → `processUploadImages`.

## Vehicles & Process

- **`Vehicle`** (`vehicles`) — `vehicleId` PK · `registrationNumber` unique · `chassisNumber?` unique · `engineNumber?` unique · `vehicleType?` · `make?` · `model?` · `registrationDate?` (Date) · `manufactureMonth?` · `manufactureYear?` · → `vehicleProcesses`. *Most fields nullable to support OCR-partial entry.*
- **`VehicleProcess`** (`vehicle_process`) — `processId` PK · `vehicleId?` FK→Vehicle · `dealerId?` FK→Dealer · `status?` (free text) · `processDate?`. Relations: `persons`, `processReferences`, `processUploadImages`, `processUploadPhotos`, `processTasks`. *The central transaction; a vehicle has many.*
- **`Person`** (`persons`) — `personId` PK · `personName` · `address?` · `mobileNumber` · `personType` (SELLER/BUYER) · `processId` FK→VehicleProcess (cascade).
- **`ProcessReference`** (`process_references`) — `processReferenceId` PK · `processId?` FK→VehicleProcess · `referenceId?` FK→DealerReference · `dealerId?` FK→Dealer · `referenceType?` (BUY/SELL).
- **`ProcessUploadImage`** (`process_upload_image`) — `processUploadImageId` PK · `imageName` · `imageLink` (Text) · `processId` FK→VehicleProcess (cascade) · `dwucId` FK→DealerWiseUploadCategory (cascade) · `@@index([processId])` `@@index([dwucId])`.
- **`ProcessUploadPhoto`** (`process_upload_photo`) — `processUploadPhotoId` PK · `processId` FK→VehicleProcess (cascade) · `category` · `imageName` · `@@index([processId])`.
- **`ProcessUploadPhotoBin`** (`process_upload_photo_bin`) — a deleted process photo (document or vehicle photo) kept for 7 days so it can be restored, then purged with its file. `processUploadPhotoId` PK (the original photo id) · `processId` FK→VehicleProcess (cascade) · `category` · `imageName` · `kind` · `personId?` FK→Person (set null) · `originalCreatedAt` · `deletedAt`. Deleting a photo moves its row here in one transaction; restoring moves it back with the same id. A binned row still counts as a reference to its file.
- **`ProcessTask`** (`process_task`) — `processTaskId` PK · `processId` FK→VehicleProcess (cascade) · `taskName` · `taskDate` · `assignUserId?` FK→User (setNull) · `@@index([processId])` `@@index([assignUserId])`.

## RBAC (roles & permissions)

> Full write-up: [database/RBAC.md](database/RBAC.md). The pages and actions come from code (`src/config/access-catalog.ts`) and are synced into `Module` / `Page` / `PageAction` on every API start.
>
> Effective rule in app code: owners (`isOwner`) and the super admin have every switched-on page and action. Everyone else: `override ?? roleDefault ?? false` on the pages their role grants (`RolePage.canAccess`), plus pages opened only by an allowing override. **No row = deny.** Rows switched off by the super admin (`isActive: false`) or no longer in the code catalog (`inCatalog: false`) count for no one.

- **`Module`** (`modules`) — `moduleId` PK · `moduleName` (label from code) · `moduleType` (RoleType) · `code?` (stable catalog key; `null` = an old row, ignored) · `description?` · `customLabel?` (super-admin rename) · `isActive` (super-admin switch, default true) · `sortOrder` · `@@unique([moduleType, moduleName])` `@@unique([moduleType, code])` · → `pages`.
- **`Page`** (`pages`) — `pageId` PK · `moduleId` FK→Module (cascade) · `pageName` (label from code) · `slug` (the page **code** used by gates and the frontend) · `route?` (frontend route; `null` = a section inside another screen) · `description?` · `customLabel?` · `isActive` · `inCatalog` (default true) · `sortOrder` · `@@unique([moduleId, slug])` · → `actions`, `rolePages`, `permissions`.
- **`PageAction`** (`page_actions`) — `actionId` PK · `pageId` FK→Page (cascade) · `actionName` (the action **code**, e.g. `list`, `view`, `create`, `show-sale-price`) · `label?` · `kind` (PermissionKind: `ACTION` = a button or verb, `FIELD` = a money figure the member may see; default ACTION) · `customLabel?` · `isActive` · `inCatalog` · `sortOrder` · `@@unique([pageId, actionName])` · → `permissions`, `overrides`.
- **`Role`** (`roles`) — `roleId` PK · `roleName` · `roleType` (RoleType) · `typeId` (dealer or agent id) · `description?` · `version` (int, default 1; optimistic lock, +1 on every matrix save) · `isActive` (default true; a switched-off role grants nothing) · `systemKey?` (`EMPLOYEE` / `STAFF` for the firm's built-in role) · `legacyDealerRoleId?` unique (the old `DealerRole` it was converted from) · `@@unique([typeId, roleName])` `@@unique([typeId, systemKey])` `@@index([roleType, typeId])` · → `rolePages`, `permissions`, `dealerMembers`, `agentMembers`, `userRoles` (legacy).
- **`RolePage`** (`role_pages`) — `rolePageId` PK · `roleId` FK→Role (cascade) · `pageId` FK→Page (cascade) · `canAccess` (default true) · `@@unique([roleId, pageId])`. *The role grants the page; without it the page's action defaults do not count.*
- **`RolePermission`** (`role_permissions`) — `rolePermissionId` PK · `roleId` FK→Role (cascade) · `pageId` FK→Page (cascade) · `actionId` FK→PageAction (cascade) · `isAllowed` (default true) · `@@unique([roleId, pageId, actionId])`. *The role's default for one action.*
- **`MemberPermissionOverride`** (`member_permission_overrides`) — `overrideId` PK · `dwuId?` FK→DealerWiseUser (cascade) · `awuId?` FK→AgentWiseUser (cascade) · `actionId` FK→PageAction (cascade) · `allowed` (bool: one-off allow or deny) · `@@unique([dwuId, actionId])` `@@unique([awuId, actionId])` `@@index([actionId])`. *Exactly one of `dwuId` / `awuId` is set (SQL `CHECK member_permission_overrides_one_member_check`). Cleared when the member's role changes.*
- **`UserRole`** (`user_roles`) — **legacy**, unused: composite PK `@@id([userId, roleId])` · `userId` FK→User (cascade) · `roleId` FK→Role (cascade). Kept only so a rollback still works.
