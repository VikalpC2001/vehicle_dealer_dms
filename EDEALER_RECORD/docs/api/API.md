# EDealer API Reference

Base URL: `http://localhost:4002` (or your `PORT`). All API routes are prefixed with `/api/v1`.

## Response envelope

- **Success:** `{ "statusCode": number, "message": string, "data": T }`
- **Error:** `{ "success": false, "statusCode": number, "code": number, "message": string, "errors"?: Record<string, string[]>, "stack"?: string }`  
  `stack` is only present in development.

---

## Upload (signed-URL style, local storage)

Two-step flow compatible with future S3/GCS presigned URLs: (1) obtain `uploadUrl` and `fileKey`, (2) `PUT` raw bytes to `uploadUrl`, (3) read the file at `publicUrl`.  
Resolved origin: request `Host` (and `X-Forwarded-*` when `TRUST_PROXY=true`), or `BASE_URL` if `UPLOAD_PUBLIC_URLS_FROM_BASE_URL_ONLY=true`. If the host is **localhost / 127.0.0.1**, it is rewritten to the server’s **LAN IPv4** by default (`UPLOAD_REPLACE_LOOPBACK_WITH_LAN_IP=true`), so Postman/`localhost` callers still get URLs phones can use. Set `LAN_IPV4_OVERRIDE` to pin the address, or disable replacement with `UPLOAD_REPLACE_LOOPBACK_WITH_LAN_IP=false`.

**Auth:** None (simulates a pre-signed upload URL).

### POST /api/v1/upload/generate

**Request body (JSON):**

| Field        | Type   | Required | Validation |
|-------------|--------|----------|------------|
| fileName    | string | Yes      | Max 255; extension must match `contentType` (`.png`, `.jpg`/`.jpeg`, `.webp`, or `.pdf`) |
| contentType | string | Yes      | One of: `image/png`, `image/jpeg`, `image/webp`, `application/pdf` (the raw `PUT` also byte-verifies the magic header) |

**Response (201):**

```json
{
  "statusCode": 201,
  "message": "Upload URL created",
  "data": {
    "uploadUrl": "http://localhost:4002/api/v1/upload/file/xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx.png",
    "fileKey": "xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx.png",
    "publicUrl": "http://localhost:4002/uploads/xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx.png"
  }
}
```

**Errors:** `4150` unsupported MIME; `4007` filename/extension mismatch; validation `4220`.

> **Per-process folders.** Uploads are created with a **flat** `fileKey` (`<uuid>.<ext>`) because the process/vehicle are not known yet. When the file is later attached to a process (via `POST /vehicle-processes/start`'s `uploadPhotos[]`, or the `process-upload-photos` endpoints), the server **moves it into a per-process folder** `"{registrationNumber}_{processId}/<uuid>.<ext>"` and stores that folder-scoped key in `process_upload_photo.image_name`. The public URL/serving is unchanged (`/uploads/<key>` serves nested paths). Existing flat keys continue to resolve.

### PUT /api/v1/upload/file/:fileKey

**Request:** Raw binary body (not `multipart/form-data`). Header `Content-Type` must be one of the allowed image MIME types and must match the actual file bytes (magic-byte check).

**Limits:** Max 5 MB.

**Response (201):**

```json
{
  "statusCode": 201,
  "message": "File uploaded",
  "data": {
    "publicUrl": "http://localhost:4002/uploads/xxxxxxxx-xxxx-4xxx-xxxx-xxxxxxxxxxxx.png"
  }
}
```

**Errors:** `4008` invalid `fileKey`; `4009` empty body; `4010` bytes do not match declared type; `4011` body not raw buffer; `4091` file already exists; `4130` too large; `4150` unsupported MIME.

### GET /uploads/:fileKey

Served by Express static middleware from `UPLOAD_DIR` (not under `/api/v1`). Same host as `publicUrl`.

---

## Health

### GET /api/v1/health

Liveness check for load balancers and monitoring. Never touches the database (the Docker image's `HEALTHCHECK` uses it).

**Auth:** None.

**Response (200):**

```json
{
  "status": "ok",
  "timestamp": "2025-03-15T12:00:00.000Z"
}
```

### GET /api/v1/health/ready

Readiness check: the API can serve requests because its database answers a trivial query within 2 seconds. Used by the deploy health checks (`deploy/scripts/health-check.sh`) and uptime monitors.

**Auth:** None.

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Ready",
  "data": { "status": "ok", "database": "ok", "timestamp": "2026-10-14T12:00:00.000Z" }
}
```

**Errors:** `503` / `5030` — database unavailable (no answer within 2 seconds, or the query failed).

---

## Auth

Frontend guides: [`docs/frontend/AUTH_FRONTEND_FLOW.md`](../frontend/AUTH_FRONTEND_FLOW.md) (login/register/JWT). Email verification & forgot/reset: [`docs/frontend/EMAIL_VERIFICATION_AND_PASSWORD_RESET.md`](../frontend/EMAIL_VERIFICATION_AND_PASSWORD_RESET.md).

### POST /api/v1/auth/register

Create a new user account (password-based).

**Auth:** None.

**Request body:**

| Field     | Type   | Required | Validation              |
|----------|--------|----------|--------------------------|
| email    | string | Yes      | Valid email              |
| password | string | Yes      | Min 8 characters         |
| userName | string | No       | Min 1 if present         |
| mobileNo | string | No       | Max 20                   |
| gender   | string | No       | Max 50                   |

**Example:**

```json
{
  "email": "user@example.com",
  "password": "securePassword123",
  "userName": "John Doe",
  "mobileNo": "+919876543210",
  "gender": "male"
}
```

**Response (201):**

No access token is returned until the user verifies their email with `POST /auth/verify-otp` (`purpose: SIGNUP_EMAIL_VERIFICATION`).

```json
{
  "statusCode": 201,
  "message": "Account created. Enter the verification code sent to your email.",
  "data": {
    "user": {
      "userId": "uuid",
      "emailId": "user@example.com",
      "userName": "John Doe",
      "mobileNo": "+919876543210",
      "gender": "male",
      "emailVerified": false
    }
  }
}
```

After signup, a **6-digit OTP** is sent to the email (SMTP or server log when `SMTP_HOST` is empty). OTP lifetime: `OTP_EXPIRES_MINUTES` (default 15).

**Error codes:** `4091` — email already exists.

---

### POST /api/v1/auth/login

Authenticate with an **email or mobile number** and a password. Returns JWT and user info.

**Auth:** None.

**Request body:**

| Field      | Type   | Required | Notes |
|------------|--------|----------|-------|
| identifier | string | Yes*     | The email **or** the 10-digit mobile number. Spaces, dashes, brackets and a leading `+91` / `91` / `0` are allowed (`+91 98765-43210` works). Text with an `@` is read as an email. |
| email      | string | Yes*     | Older name of the same field (must be an email). Still accepted, so older app builds keep working. |
| password   | string | Yes      | |

\* Send `identifier` (or, from older clients, `email`).

**Example:**

```json
{
  "identifier": "9876543210",
  "password": "securePassword123"
}
```

**Mobile numbers.** A mobile number is matched against `User.mobileNo` with its spaces, dashes and `+` removed (a stored `+91 98765 43210` matches `9876543210`). New and changed numbers must be free (409 **`4096`**, see `POST /access/members`, `PATCH /auth/me`, registration), so normally one login has the number. Older data may have two logins with one number: then the password picks the account, and if the password fits more than one of them the API answers **409 `4024`** `More than one account uses this mobile number. Please log in with your email.`

**Response (200):** `data.user` includes `dealerId` from `DealerWiseUser` and `agentId` from `AgentWiseUser` (each `null` if not linked; a user has at most one of the two), plus `isSuperAdmin` from `User.isSuperAdmin`, the user's own `mobileNo` and `createdAt` (when the login was created). `dealerId`, `agentId` and `isSuperAdmin` drive the frontend's role routing: `isSuperAdmin` → Super-Admin panel, else `dealerId` → dealer app, else `agentId` → agent app, else no workspace.

```json
{
  "statusCode": 200,
  "message": "Login successful",
  "data": {
    "user": {
      "userId": "uuid",
      "emailId": "user@example.com",
      "userName": "John Doe",
      "mobileNo": "9876543210",
      "createdAt": "2026-10-25T09:30:00.000Z",
      "emailVerified": true,
      "dealerId": "99c609b0-a99b-4d66-9011-003c4dba83fe",
      "agentId": null,
      "isSuperAdmin": false,
      "approvalStatus": "APPROVED",
      "approvalReason": null
    },
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

`token` is the short-lived **access token** (`JWT_ACCESS_EXPIRES_IN`, default `1h`); `refreshToken` is the long-lived **refresh token** (`JWT_REFRESH_EXPIRES_IN`, default `30d`). Store both; when the access token expires, exchange the refresh token at **`POST /auth/refresh`** rather than forcing a re-login. Passkey login and signup OTP-verification return the same `token` + `refreshToken` pair.

**Error codes:** `4010` — `Invalid email or password` (or `Invalid mobile number or password` when a mobile number was sent); `422` — `identifier` is neither an email nor a 10-digit mobile number; `4024` (**409**) — the mobile number and password fit more than one account (log in with the email); `4031` — email not verified (only when `REQUIRE_EMAIL_VERIFIED_FOR_LOGIN=true`); `4023` (**403**) — an owner (or the super admin) **turned this login's access off**, message `Your access has been turned off. Please contact your firm owner.` — checked only after the password is right, no token is issued (see **Access turned off** under [Using the JWT](#using-the-jwt)); `4022` (**403**) — the user's dealer/agent firm is **paused** by the super-admin (`isActive: false`), message `Your account access has been paused. Please contact the super admin.` — no token is issued (see **Paused firms** under [Using the JWT](#using-the-jwt)).

---

### POST /api/v1/auth/refresh

Exchange a valid **refresh token** for a fresh access token and a **rotated** refresh token (so an active session never hits the refresh-token expiry). Stateless — the refresh token is validated by signature + `purpose: REFRESH`, then the access token is rebuilt from the current user so dealer/agent/admin claims stay in sync.

**Auth:** None (the refresh token is the credential; send it in the body, not the `Authorization` header).

**Request body:** `refreshToken` (string, required).

```json
{ "refreshToken": "eyJhbGciOiJIUzI1NiIs..." }
```

**Response (200):** `data` = `{ "token": "<new access token>", "refreshToken": "<rotated refresh token>" }`. The client should replace both stored tokens.

**Error codes:** `4017` — invalid or expired refresh token (bad signature, expired, wrong `purpose`, unknown user, or the password was changed/reset since the token was issued — see **Sign out everywhere** under [Using the JWT](#using-the-jwt)). Note an **access** token is rejected here (wrong `purpose`), and a **refresh** token is rejected by `authenticate` on normal API routes (**`4015`**). `4022` (**403**) — the refresh token is valid but the user's dealer/agent firm is **paused**; no new tokens are issued, so the client must sign the user out instead of retrying. `4023` (**403**) — the user's **access was turned off** by an owner (checked before the session version, so the client can say why); sign the user out the same way.

---

### POST /api/v1/auth/verify-otp

Verify a **6-digit OTP** for signup email verification or for the password-reset flow.

**Auth:** None.

**Request body:**

| Field   | Type   | Required | Notes |
|---------|--------|----------|--------|
| email   | string | Yes      | Account email |
| otp     | string | Yes      | Exactly 6 digits |
| purpose | string | Yes      | `SIGNUP_EMAIL_VERIFICATION` or `PASSWORD_RESET` |

**Signup (`SIGNUP_EMAIL_VERIFICATION`):** On success, sets `emailVerified: true` and returns a normal **access JWT** (`purpose: ACCESS`) plus user.

**Password reset (`PASSWORD_RESET`):** On success, returns a short-lived **`resetToken`** JWT (`purpose: PASSWORD_RESET`, expiry `JWT_PASSWORD_RESET_EXPIRES_IN`, default `15m`). Use it only as `Authorization: Bearer <resetToken>` on `POST /auth/reset-password`.

**Response (200) — signup:**

```json
{
  "statusCode": 200,
  "message": "Email verified successfully",
  "data": {
    "user": { "userId": "uuid", "emailId": "user@example.com", "userName": "John Doe", "emailVerified": true, "mobileNo": "...", "gender": null, "dealerId": null },
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

**Response (200) — password reset step 1:**

```json
{
  "statusCode": 200,
  "message": "Code verified. Send Authorization: Bearer resetToken to reset-password.",
  "data": { "resetToken": "eyJhbGciOiJIUzI1NiIs..." }
}
```

**Error codes:** `4006` — invalid or expired signup OTP; `4007` — invalid or expired password-reset OTP; `4004` — user missing after verification (rare); `4022` (**403**, signup purpose only) — the user's dealer/agent firm is **paused**, so no access token is issued.

---

### POST /api/v1/auth/resend-otp

Re-send OTP for signup or password reset. Response is always generic (no email enumeration).

**Auth:** None.

**Request body:** `{ "email": "user@example.com", "purpose": "SIGNUP_EMAIL_VERIFICATION" | "PASSWORD_RESET" }`

**Response (200):** Generic success message; `data` is `{}`.

---

### POST /api/v1/auth/forgot-password

Request a password reset **OTP** (same response whether or not the email exists).

**Auth:** None.

**Request body:** `{ "email": "user@example.com" }`

**Response (200):** Generic success message; `data` is `{}`.

---

### POST /api/v1/auth/reset-password

Set a new password after verifying the password-reset OTP. Requires the **`resetToken`** from `verify-otp` with `purpose: PASSWORD_RESET`.

**Auth:** `Authorization: Bearer <resetToken>` (JWT with `purpose: PASSWORD_RESET`). Do not send the reset token in the JSON body.

**Request body:**

| Field    | Type   | Required |
|----------|--------|----------|
| password | string | Yes (min 8) |

**Response (200):** Success message; `data` is `{}`. The reset **signs the user out on every device** — every access and refresh token issued before it stops working (see **Sign out everywhere** under [Using the JWT](#using-the-jwt)). The user signs in again with the new password.

**Error codes:** `4016` — missing or invalid reset session, or a reset token that was **already used** (the reset token carries the session version, so it works once; any password change since it was issued also voids it); validation errors for weak password.

---

### GET /api/v1/auth/session

Heartbeat for an open screen: "does my session still work?". The web app calls it every **10 seconds** while a dealer/agent tab is visible (and at once when the tab becomes visible again), so a login whose access was turned off is signed out within about 15 seconds even when the person is not clicking anything.

**Auth:** Bearer (any signed-in user).

**Response (200):** `{ "statusCode": 200, "message": "Session active", "data": { "active": true } }`. It does no database work of its own: everything is checked by `authenticate` (cached for ~5 seconds per user).

**Error codes:** `401` / `4014` — session ended (password changed or reset, or access was turned off and on again); `403` / `4023` — access turned off; `403` / `4022` — firm paused. Each means: clear the stored session and show the message.

---

### PATCH /api/v1/auth/me

The signed-in user edits their **own** name and/or mobile number. The email can't be changed here: it changes only with a code sent to the new address (`POST /auth/me/email/code` → `POST /auth/me/email/verify`, below). The mobile number is also a login name (see `POST /auth/login`), so it must not belong to another login. Used by the Profile page of every login (super-admin Settings → Profile, dealer `/dealer/profile`, agent `/agent/profile`).

**Auth:** Bearer access token (any signed-in user).

**Request body** (send at least one field):

| Field    | Type   | Required | Validation |
|----------|--------|----------|------------|
| userName | string | No       | Trimmed, 1–255 characters |
| mobileNo | string | No       | Exactly 10 digits |

**Response (200):** `{ "user": { … } }` — the same shape as `GET /auth/me` (including the new `mobileNo` and `createdAt`). The access token is not re-issued.

**Error codes:** `4220` — validation failed (empty name, mobile not 10 digits, or an empty body: `Nothing to update`); `4096` (**409**) — `This mobile number is already used by another login`; `4040` — user not found.

---

### POST /api/v1/auth/me/email/code

Step 1 of changing the signed-in user's **own sign-in email**. The email is a login name, so it changes only after the user proves they own the new address: this emails a 6-digit code to the **new** email. Nothing changes yet.

**Auth:** Bearer access token (any signed-in user: super admin, dealer or agent owner, employee, staff). Counted by the edge rate limit for `POST /auth/*`.

**Request body:**

| Field   | Type   | Required | Validation |
|---------|--------|----------|------------|
| emailId | string | Yes      | Valid email, max 255; trimmed and saved in lower case |

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Code sent to the new email",
  "data": { "emailId": "new.name@example.com", "expiresInMinutes": 15 }
}
```

A new request replaces the user's earlier code. The code expires after `OTP_EXPIRES_MINUTES`.

**Error codes:** `4271` (**400**) — `This is already your sign-in email`; `4091` (**409**) — another login already uses this email (compared ignoring case); `4266` (**429**) — asked again within 30 seconds for the same email; `4220` — not a valid email.

---

### POST /api/v1/auth/me/email/verify

Step 2: the code from the new inbox. A right code makes the new email the sign-in email (and marks it verified). The code is used up, and the **old** address gets a notice ("Your sign-in email was changed"). The user stays signed in: tokens are not re-issued (the token's `email` claim is not used for any check). From now on the user signs in with the new email or their mobile number; the old email no longer works.

**Auth:** Bearer access token (the same user who asked for the code — a code is tied to that user).

**Request body:**

| Field   | Type   | Required | Validation |
|---------|--------|----------|------------|
| emailId | string | Yes      | The new email the code was sent to |
| code    | string | Yes      | Exactly 6 digits (`Enter the 6-digit code`) |

**Response (200):** `{ "statusCode": 200, "message": "Email changed", "data": { "user": { … } } }` — the same `user` shape as `GET /auth/me`, with the new `email`.

**Error codes:** `4006` (**400**) — wrong or expired code (also when no code was sent for this email); `4267` (**400**) — 5 wrong codes: the code is thrown away, ask for a new one; `4091` (**409**) / `4271` (**400**) — the email stopped being free after the code was sent; `4220` — validation failed.

---

### POST /api/v1/auth/change-password

The signed-in user changes their password. The current password is required.

**Auth:** Bearer access token (any signed-in user). Counted by the edge rate limit for `POST /auth/*`.

**Request body:**

| Field           | Type   | Required |
|-----------------|--------|----------|
| currentPassword | string | Yes |
| newPassword     | string | Yes (min 8) |

**Response (200):** this device gets a fresh token pair, so it stays signed in:

```json
{
  "statusCode": 200,
  "message": "Password changed",
  "data": { "token": "<new access JWT>", "refreshToken": "<new refresh JWT>" }
}
```

**Signs out everywhere else.** Every access and refresh token issued before the change — on this and every other device — stops working: an old access token gets **401 `4014`** on its next request and an old refresh token gets **401 `4017`** (see **Sign out everywhere** under [Using the JWT](#using-the-jwt)). The client must replace its stored tokens with the ones in this response.

**Error codes:** `4018` (**400**) — current password is incorrect; `4019` (**400**) — the new password is the same as the current one; `4220` — validation failed (e.g. new password under 8 characters). These are 400, not 401, so clients don't treat a wrong password as an expired session.

---

### POST /api/v1/auth/passkey/register/options

Get WebAuthn registration options to add a passkey to the current user. Call this after the user is logged in (e.g. from account/security settings).

**Auth:** Bearer token required. `userId` in body must match the JWT `sub`.

**Request body:**

| Field  | Type   | Required | Validation |
|--------|--------|----------|------------|
| userId | string | Yes      | UUID       |

**Example:**

```json
{
  "userId": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Passkey registration options",
  "data": {
    "options": {
      "rp": { "name": "EDealer", "id": "localhost" },
      "user": { "id": "...", "name": "user@example.com", "displayName": "user@example.com" },
      "challenge": "base64url...",
      "pubKeyCredParams": [...]
    }
  }
}
```

**Error codes:** `4041` — user not found; `4030` — userId does not match authenticated user.

---

### POST /api/v1/auth/passkey/register/verify

Verify the WebAuthn registration response and store the new passkey. Call after the client has run `navigator.credentials.create(options)` and obtained the credential.

**Auth:** Bearer token required.

**Request body:**

| Field      | Type   | Required | Description                                  |
|-----------|--------|----------|----------------------------------------------|
| userId    | string | Yes      | UUID of the user (must match JWT sub)         |
| credential| object | Yes      | WebAuthn registration response (from browser) |

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Passkey registered successfully",
  "data": {}
}
```

**Error codes:** `4002` — invalid/expired challenge; `4003` — verification failed; `4030` — userId does not match authenticated user.

---

### POST /api/v1/auth/passkey/login/options

Get WebAuthn authentication options for passkey login. No prior auth required.

**Auth:** None.

**Request body:**

| Field | Type   | Required |
|-------|--------|----------|
| email | string | Yes      | Valid email |

**Example:**

```json
{
  "email": "user@example.com"
}
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Passkey authentication options",
  "data": {
    "options": {
      "challenge": "base64url...",
      "allowCredentials": [...],
      "rpId": "localhost"
    }
  }
}
```

**Error codes:** `4041` — user not found; `4004` — no passkeys registered for this account.

---

### POST /api/v1/auth/passkey/login/verify

Verify the WebAuthn authentication response and return JWT and user. Call after the client has run `navigator.credentials.get(options)` and obtained the credential.

**Auth:** None.

**Request body:**

| Field      | Type   | Required | Description                                   |
|-----------|--------|----------|-----------------------------------------------|
| credential| object | Yes      | WebAuthn authentication response (from browser)|

**Response (200):** Same `data.user` shape as password login (`emailVerified`, `dealerId`, `agentId`, `isSuperAdmin`).

```json
{
  "statusCode": 200,
  "message": "Login successful",
  "data": {
    "user": {
      "userId": "uuid",
      "emailId": "user@example.com",
      "userName": "John Doe",
      "emailVerified": true,
      "dealerId": null,
      "agentId": null,
      "isSuperAdmin": false
    },
    "token": "eyJhbGciOiJIUzI1NiIs...",
    "refreshToken": "eyJhbGciOiJIUzI1NiIs..."
  }
}
```

**Error codes:** `4005` — invalid/expired challenge; `4011` — passkey not found; `4012` — verification failed; `5001` — user not found after verification; `4022` (**403**) — the user's dealer/agent firm is **paused** by the super-admin (same as password login; no token is issued).

---

## Using the JWT

For protected endpoints, send the token in the header:

```
Authorization: Bearer <token>
```

Token payload includes `sub` (userId), `email`, `role`, **`dealerId`** (UUID or `null` — the dealer linked in `dealer_wise_user`, if any), **`agentId`** (UUID or `null` — the agent linked in `agent_wise_user`; a user is linked to at most one of dealer/agent), **`isSuperAdmin`** (boolean — from `User.isSuperAdmin`; the only privilege signal since `role` is always `USER`), **`tv`** (number — the user's session version, see **Sign out everywhere** below) and **`purpose`** (`ACCESS`). Password-reset tokens omit the firm/admin claims (they keep `sub`, `email`, `role` and `tv`). After a user’s dealer/agent assignment or admin flag changes, they must sign in again (or refresh) so the access token picks up the new claims.

**Access + refresh tokens.** Login/verify-otp/passkey return an **access token** (`purpose: ACCESS`, `JWT_ACCESS_EXPIRES_IN`, default `1h`) and a **refresh token** (`purpose: REFRESH`, `JWT_REFRESH_EXPIRES_IN`, default `30d`). Send the access token as `Authorization: Bearer`; on a `401`, exchange the refresh token at **`POST /auth/refresh`** for a new access token + rotated refresh token, then retry — the user stays logged in. `authenticate` accepts only `ACCESS` tokens (a `REFRESH` or `PASSWORD_RESET` token is rejected with **`4015`**); `/auth/refresh` accepts only `REFRESH` tokens (**`4017`** otherwise).

**Sign out everywhere (`401` / `4014`).** Every access, refresh and password-reset token carries the user's session version as the **`tv`** claim (`User.tokenVersion`; a token without `tv` counts as `0`). `POST /auth/change-password` and `POST /auth/reset-password` raise the version, which ends **every** session issued before — on all devices:

- **Old access tokens** — `authenticate` returns **401 `4014`** (`Your session has ended. Please sign in again.`) on every route it guards, `/auth` included. This is a live lookup (cached in-process for ~5 seconds, and updated at once on the instance that changed the password), so it applies on the next request, not when the token expires. A token whose user no longer exists gets the same error.
- **Old refresh tokens** — `POST /auth/refresh` returns **401 `4017`**, so the client clears the session and shows the sign-in page.
- **Old reset tokens** — `POST /auth/reset-password` returns **401 `4016`** (a reset token works once).

`POST /auth/change-password` returns a new token pair for the device that made the change, so that device stays signed in.

**Paused firms (`403` / `4022`).** A super-admin can pause a dealer or agent firm (`isActive: false`, see `PATCH /dealers/:id/access` and `PATCH /agents/:id/access`). While paused:

- **Sign-in is refused** — `POST /auth/login`, `POST /auth/refresh`, `POST /auth/passkey/login/verify` and signup `POST /auth/verify-otp` return **403 `4022`** for every login user of that firm.
- **Live sessions are rejected** — `authenticate` returns **403 `4022`** on **every** route it guards, **including `GET /auth/me`** (unlike the `4021` approval gate there is no `/auth` exemption). This is a live lookup of the firm linked to the token's `dealerId` / `agentId` claim (cached in-process for ~5 seconds), not a JWT claim, so the pause applies on the user's next request rather than after the access token expires.

The error body is the normal envelope: `{ "success": false, "statusCode": 403, "code": 4022, "message": "Your account access has been paused. Please contact the super admin." }`. It is a **403, not a 401** — clients must not try to refresh; they clear the stored session and show the message. Super-admin tokens and users with no firm link are never blocked. A pause does **not** cascade across firms (an agent holding a grant on a paused dealer keeps working). Resuming restores access — users simply sign in again.

**Access turned off (`403` / `4023`).** An owner of the firm (or the super admin) can turn one login's access off — a dealer employee, an agent's staff member or another owner — with `PUT /access/members/:memberId/active` (super admin: `PUT /access/admin/firms/:kind/:firmId/members/:memberId/active`). While it is off:

- **Sign-in is refused** — `POST /auth/login` (by email or mobile), `POST /auth/refresh`, `POST /auth/passkey/login/verify` and the other sign-in routes return **403 `4023`** `Your access has been turned off. Please contact your firm owner.` A wrong password still gets `4010`, so the switch is only told to someone who knows the password.
- **Live sessions are rejected** — `authenticate` returns **403 `4023`** on every route it guards, `/auth` included (same ~5-second cache as the session version; on the instance that made the change it applies on the very next request). The web app's heartbeat (`GET /auth/session`, every 10 seconds) makes an idle tab notice within about 15 seconds.
- **Every session ends for good** — turning access off also raises the user's session version, so when access is turned back on, the old tokens still get `401 4014` / `4017` and the person signs in again.

Like `4022` it is a **403, not a 401**: clients must not refresh; they clear the stored session and show the message. The person's role, one-off changes and owner flag are kept.

**Permissions (`403` / `4250`).** Inside a dealer or agent firm, every route also checks the caller's roles & permissions (the **Permission:** line under each endpoint). A member who lacks it gets **403 `4250`** `You do not have permission to do this. Ask your firm owner to allow it.` Rights are read fresh from the database on every request, so a role change applies at once, without a new sign-in. The firm owner and the super admin pass every check. Dealer tokens also carry an `isDealerOwner` claim; it is a hint for the frontend only. See [Access (roles & permissions)](#access-roles--permissions).

### Dealer-scoped requests

For **non-`ADMIN`** users, these endpoints resolve the active dealer from the JWT **`dealerId`** claim. You may omit `dealerId` from query, path, or body; if you send it, it **must** match the token or the API returns **403** / **`4032`**.

- **`4033`** — account not linked to a dealer (`dealerId` is null in the token).
- **`4034`** — resource belongs to another dealer (single-resource reads/updates/deletes).
- **`4226`** — role `ADMIN` must supply `dealerId` explicitly where the route needs a dealer context.

**`ADMIN`** users do not use the token’s `dealerId` for these flows; they must pass `dealerId` in the request (query, body, or path as documented per route).

---

## RTO Services

Simple master data for RTO-related services (e.g. Registration, NOC, Hypothecation, Address Change).

**Auth:** All RTO service endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

From Prisma `RtoService` model:

- `serviceId` (UUID, PK)
- `serviceName` (string, max 255, **required**, **unique**)
- `shortName` (string, max 50, **required**, **unique**)
- `orderRank` (integer; on **create**, set to **max existing `orderRank` + 1**, or **1** if the table is empty; used for display/sort order)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

Duplicate `serviceName` or `shortName` is not allowed on create or update.

---

> **Super-admin only for writes.** `POST`, `PATCH /:id`, `PUT /order`, and `DELETE /:id` require a super-admin token (`4038` otherwise). The **list/get** endpoints stay available to any authenticated user (dealers list services to assign to agents).

### POST /api/v1/rto-services

Create a new RTO service. `orderRank` is assigned server-side (max existing + 1). **Super-admin only** (`4038`).

**Auth:** Bearer token required (super-admin).

**Request body:**

| Field       | Type   | Required | Validation             |
|------------|--------|----------|------------------------|
| serviceName| string | Yes      | Min 1, max 255 chars; must be unique |
| shortName  | string | Yes      | Min 1, max 50 chars; must be unique  |

**Example:**

```json
{
  "serviceName": "Registration Transfer",
  "shortName": "REG"
}
```

**Response (201):**

```json
{
  "statusCode": 201,
  "message": "RTO service created",
  "data": {
    "serviceId": "uuid",
    "serviceName": "Registration Transfer",
    "shortName": "REG",
    "createdAt": "2025-03-15T12:00:00.000Z",
    "updatedAt": "2025-03-15T12:00:00.000Z"
  }
}
```

---

### GET /api/v1/rto-services

List RTO services (paginated).

**Auth:** Bearer token required.

**Query params:**

| Param | Type   | Required | Description                      |
|-------|--------|----------|----------------------------------|
| page  | number | No       | 1-based page index (default 1)  |
| limit | number | No       | Items per page (default 10, max 100) |

**Example:** `/api/v1/rto-services?page=1&limit=10`

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "RTO services retrieved",
  "data": {
    "data": [
      {
        "serviceId": "uuid",
        "serviceName": "Registration Transfer",
        "shortName": "REG",
        "createdAt": "2025-03-15T12:00:00.000Z",
        "updatedAt": "2025-03-15T12:00:00.000Z"
      }
    ],
    "meta": {
      "total": 1,
      "page": 1,
      "limit": 10,
      "totalPages": 1
    }
  }
}
```

---

### GET /api/v1/rto-services/:id

Get a single RTO service by ID.

**Auth:** Bearer token required.

**Path params:**

| Param | Type   | Required | Validation           |
|-------|--------|----------|----------------------|
| id    | string | Yes      | UUID (serviceId)     |

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "RTO service retrieved",
  "data": {
    "serviceId": "uuid",
    "serviceName": "Registration Transfer",
    "shortName": "REG",
    "createdAt": "2025-03-15T12:00:00.000Z",
    "updatedAt": "2025-03-15T12:00:00.000Z"
  }
}
```

**Error codes:** `4042` — RTO service not found; `4092` — service name already exists; `4093` — short name already exists.

---

### PATCH /api/v1/rto-services/:id

Update an existing RTO service.

**Auth:** Bearer token required.

**Path params:**

| Param | Type   | Required |
|-------|--------|----------|
| id    | string | Yes      |

**Request body:** Both fields are required; values must be unique (no other row may use the same serviceName or shortName).

| Field       | Type   | Required | Validation            |
|------------|--------|----------|-----------------------|
| serviceName| string | Yes      | Min 1, max 255 chars; must be unique |
| shortName  | string | Yes      | Min 1, max 50 chars; must be unique |

**Example:**

```json
{
  "serviceName": "Registration Transfer Updated",
  "shortName": "REG-UPD"
}
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "RTO service updated",
  "data": {
    "serviceId": "uuid",
    "serviceName": "Registration Transfer Updated",
    "shortName": "REG-UPD",
    "createdAt": "2025-03-15T12:00:00.000Z",
    "updatedAt": "2025-03-15T13:00:00.000Z"
  }
}
```

**Error codes:** `4042` — RTO service not found; `4092` — service name already exists; `4093` — short name already exists.

---

### PUT /api/v1/rto-services/order

Update `orderRank` for multiple RTO services in one request. Only `orderRank` is updated; `serviceName` and `shortName` in the body are optional (e.g. for client reference) and are not written to the database.

**Auth:** Bearer token required.

**Request body:** Array of objects. Each object must include `serviceId` and `orderRank`; `serviceName` and `shortName` are optional.

| Field       | Type   | Required | Validation                                      |
|------------|--------|----------|-------------------------------------------------|
| serviceId  | string | Yes      | UUID (must match an existing RTO service)       |
| orderRank  | number | Yes      | Non-negative integer                             |
| serviceName| string | No       | Ignored on update (optional for client use)     |
| shortName  | string | No       | Ignored on update (optional for client use)     |

Duplicate `serviceId` in the array is not allowed.

**Example:**

```json
[
  {
    "serviceId": "85976904-58b3-4d47-a19c-8fc37863eee3",
    "serviceName": "Transfer Of Ownership",
    "shortName": "TO",
    "orderRank": 1
  },
  {
    "serviceId": "5a490966-1931-4313-b053-e5713d014fdc",
    "serviceName": "Renewal Of Registration",
    "shortName": "RRF",
    "orderRank": 2
  },
  {
    "serviceId": "a08b34a3-0863-4754-8220-434633c24c39",
    "serviceName": "Hypothecation Addition",
    "shortName": "HPA",
    "orderRank": 3
  }
]
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Order ranks updated",
  "data": [
    {
      "serviceId": "85976904-58b3-4d47-a19c-8fc37863eee3",
      "serviceName": "Transfer Of Ownership",
      "shortName": "TO",
      "orderRank": 1,
      "createdAt": "2025-03-15T12:00:00.000Z",
      "updatedAt": "2025-03-15T14:00:00.000Z"
    },
    { "..." }
  ]
}
```

**Error codes:** `4042` — one or more RTO services not found (invalid serviceId).

---

### DELETE /api/v1/rto-services/:id

Delete an RTO service by ID.

**Auth:** Bearer token required.

**Path params:**

| Param | Type   | Required |
|-------|--------|----------|
| id    | string | Yes      |

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "RTO service deleted",
  "data": {}
}
```

**Error codes:** `4042` — RTO service not found; `4092` — service name already exists; `4093` — short name already exists.

---

## Upload categories

Master list of document types for uploads (e.g. RC, insurance, Buyer ID). Auto `orderRank` on create (max existing + 1), `PUT .../order` to reorder. **List is not paginated.** **Writes (POST/PATCH/DELETE/order) are super-admin only** (`4038`); GET is available to any authenticated user (dealers/agents read the catalog).

Per-dealer/agent flags and ordering use **Dealer-wise / Agent-wise upload categories** (see below). The **`processApi` (extraction API) is set here on the master** and inherited by dealers/agents — the create-process wizard reads it (via the per-tenant list, which returns the master's `processApi`) to auto-fill from an uploaded image; dealers/agents no longer set their own.

**Auth:** Bearer token required on all endpoints below (writes additionally require super-admin).

### Model (Prisma `UploadCategory`)

- `categoryId` (UUID, PK)
- `categoryName` (string, max 255, **required**, **unique**)
- `orderRank` (integer, assigned on create as **max(`orderRank`) + 1**)
- `bothSide` (boolean, default `false`)
- `processApi` (string, max 512, nullable) — OCR extraction endpoint (super-admin-managed)
- `createdAt` / `updatedAt`

---

### POST /api/v1/upload-categories

**Super-admin.** **Request body:** `categoryName` (string, required), `bothSide` (boolean, required), `processApi` (string ≤512, optional/nullable). `orderRank` is server-assigned.

**Error codes:** `4097` — category name already exists; `4038` — non-super-admin.

---

### GET /api/v1/upload-categories

Full list, ordered by `orderRank` ascending.

---

### GET /api/v1/upload-categories/:id

**Path:** `id` = `categoryId` (UUID). **Error codes:** `4051` — not found.

---

### PATCH /api/v1/upload-categories/:id

**Super-admin.** Body: `categoryName`, `bothSide` (both required), `processApi` (optional/nullable). **Error codes:** `4051`, `4097`, `4038`.

---

### PUT /api/v1/upload-categories/order

Body: JSON array of `{ "categoryId", "orderRank" }` (optional `categoryName` ignored). Duplicate `categoryId` not allowed.

**Error codes:** `4051` — one or more ids not found.

---

### DELETE /api/v1/upload-categories/:id

**Error codes:** `4051` — not found.

---

## Dealer-wise upload categories

Links a **dealer** to a global **upload category** with per-dealer `orderRank`, optional `processApi`, and booleans `isRequired`, `isProcess`, `isViewInStep`. **`uploadCategoryId` is unique per `dealerId`** (same global category cannot be linked twice to one dealer).

**Auth:** Bearer JWT required.

**Response shapes**

- **GET `?dealerId=`**, **GET `/view-in-step?dealerId=`**, and **PUT `.../order`:** `data` is `{ "dealerId": "<uuid>", "uploadCategory": [ ... ] }`. Each array element: `dwucId`, `categoryId`, `categoryName`, `orderRank` (dealer-wise), `isRequired`, `processApi`, `isProcess`, `isViewInStep`.
- **GET `:id`, POST, PATCH:** `data` is `{ "dwucId", "dealerId", "uploadCategory": { "categoryId", "categoryName", "orderRank", ... } }` (nested object, not an array).

Timestamps and global-only fields (e.g. master `orderRank`, `bothSide`) are not included in API responses for this resource.

### Model (Prisma `DealerWiseUploadCategory`, table `dealer_wise_upload_category`)

- `dwucId` (UUID, PK; column `dwuc_id`)
- `dealerId`, `uploadCategoryId` (FKs; **unique together**)
- `processApi` (optional string, max 512)
- `orderRank` (integer; on create = max for that dealer + 1)
- `isRequired`, `isProcess`, `isViewInStep` (booleans)
- `createdAt`, `updatedAt`

---

### POST /api/v1/dealer-wise-upload-categories

**Permission:** `wizard-documents.create`.

**Body:** `uploadCategoryId` (UUID), `processApi` (optional string or `null`; omit, empty string, or `null` stores no URL), `isRequired`, `isProcess`, `isViewInStep` (booleans). **`dealerId` is optional** — omitted for normal users (taken from JWT); **`ADMIN` must send `dealerId`**.

**Error codes:** `4043` — dealer not found; `4051` — upload category not found; `4098` — category already linked for this dealer; `4032`–`4033`, `4226` — see **Dealer-scoped requests** (under *Using the JWT*).

---

### GET /api/v1/dealer-wise-upload-categories

**Query:** `dealerId` (UUID, **optional** for users with a dealer claim; **required** for `ADMIN`). **Response `data`:** `{ dealerId, uploadCategory: [ { dwucId, categoryId, categoryName, orderRank, isRequired, processApi, isProcess, isViewInStep }, ... ] }`, ordered by `orderRank`, no pagination.

**Error codes:** `4043` — dealer not found; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-wise-upload-categories/view-in-step

Same as **list**, but **`uploadCategory` includes only rows where `isViewInStep` is `true`**, still ordered by `orderRank`. Each array item also includes **`bothSide`** (boolean) from the master `UploadCategory`.

**Response `data`:** `{ dealerId, uploadCategory: [ { dwucId, categoryId, categoryName, orderRank, isRequired, processApi, isProcess, isViewInStep, bothSide }, ... ] }`

**Query:** `dealerId` (optional for non-admin; same rules as list).

**Error codes:** `4043` — dealer not found; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-wise-upload-categories/:id

**Path:** `id` = `dwucId`. **Error codes:** `4052` — link not found; `4034` — link belongs to another dealer.

---

### PATCH /api/v1/dealer-wise-upload-categories/:id

**Permission:** `wizard-documents.update`.

Body: `uploadCategoryId`, `processApi` (optional string or `null`), `isRequired`, `isProcess`, `isViewInStep`. Cannot change `dealerId`.

**Error codes:** `4052`, `4051`, `4098`, `4034`.

---

### PUT /api/v1/dealer-wise-upload-categories/order

**Permission:** `wizard-documents.update`.

**Body:** `{ "items": [ { "dwucId", "orderRank" }, ... ] }`. Optional **`dealerId`** for `ADMIN` only; otherwise taken from JWT. Every `dwucId` must belong to that dealer. Duplicate `dwucId` in `items` is not allowed.

**Response:** Same `data` shape as list — `{ dealerId, uploadCategory: [ ... ] }`, ordered by `orderRank`.

**Error codes:** `4043` — dealer not found; `4225` — one or more `dwucId` values are not linked to this dealer; `4032`–`4033`, `4226` — dealer scope.

---

### DELETE /api/v1/dealer-wise-upload-categories/:id

**Permission:** `wizard-documents.delete`.

**Error codes:** `4052` — not found; `4034` — wrong dealer.

---

## Dealer-wise users

Links a **user** to **exactly one dealer** across the system: **`userId` is unique** in `dealer_wise_user` (a user cannot be linked to two dealers). This row is the dealer's **team member** (owner or employee). The member's role and one-off permissions are managed with [`/access/members`](#access-roles--permissions), not here.

**Auth:** Bearer JWT required.

### Model (Prisma `DealerWiseUser`, table `dealer_wise_user`)

- `dwuId` (UUID, PK) — the `memberId` in `/access/members`
- `userId` (FK to `User`, **globally unique** in this table), `dealerId` (FK to `Dealer`)
- `isOwner` (bool, default `false`) — an OWNER of the dealership (full access to every switched-on page and action, manages the team, roles and other owners). The login that **registered** the dealership is the first owner. A firm can have **several owners**: an owner (or the super admin) adds one with `POST /access/members` (`isOwner: true`) or turns a member into one with `PUT /access/members/:memberId/owner`.
- `accessRoleId` (FK to `Role`, nullable, `onDelete: Restrict`) — the member's access role. `null` = the dealer's built-in **Employee** role. Set with `PUT /access/members/:memberId/role`.
- `roleId` — **legacy** (the old fixed-capability `DealerRole`). Kept only for rollback; ignored by the API.
- `createdAt`, `updatedAt`

**Response shape:** Rows include nested `user` (`userId`, `userName`, `emailId`, `mobileNo` only; no password) plus `isOwner` and the legacy `roleId`.

**Team guards:** an owner's link cannot be deleted (**403 `4256`** `An owner cannot be removed. Take away their owner access first.`); a member cannot delete their own link (**403 `4260`** `You cannot remove yourself`).

**Adding a member** is [`POST /access/members`](#post-apiv1accessmembers): a new login whose email was first confirmed with a code, with a role or as an owner. The old `POST /dealer-wise-users`, `POST /dealer-wise-users/with-user` and `PATCH /dealer-wise-users/:id` were **removed** (2026-12): they added or re-linked a login without checking its email. They now answer 404.

---

### GET /api/v1/dealer-wise-users

**Query:** `dealerId` (UUID, optional for non-admin; **required** for `ADMIN`). Array of assignments, ordered by `createdAt` ascending, no pagination.

**Error codes:** `4043` — dealer not found; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-wise-users/:id

**Path:** `id` = `dwuId`. **Error codes:** `4053` — assignment not found; `4034` — wrong dealer.

---

### DELETE /api/v1/dealer-wise-users/:id

**Permission:** `team.remove-member`.

**Error codes:** `4053` — not found; `4034` — wrong dealer; `4256` (403) — an owner cannot be removed (take away their owner access first); `4260` (403) — you cannot remove yourself.

---

## Access (roles & permissions)

Who may do what inside a dealer firm or an agent firm. This model **replaced** the old fixed-capability dealer roles (`/dealer-roles/*`, `requireCapability`, codes `4067`/`4068`) and the generic `/roles/*` and `/rbac/*` endpoints. Those endpoints no longer exist. Full model and tables: [docs/database/RBAC.md](../database/RBAC.md).

**How it works**

- **Catalog.** The list of what can be granted is code: [`src/config/access-catalog.ts`](../../src/config/access-catalog.ts). For each app (`DEALER`, `AGENT`) it lists modules → pages → actions. A page is a screen (it has a frontend `route`) or a section inside another screen (`route: null`). An action is an `ACTION` (a button or verb, such as `create`) or a `FIELD` (a money figure the member may see, such as `show-sale-price`). The same page code in both apps means the same feature (for example `vehicle-documents`). The API writes the catalog to the database on every start. The super admin can rename rows and switch them on or off (`/access/admin/catalog`).
- **Roles.** Each firm has its own roles. A role says which pages it grants and, for each action of a granted page, a default allow or deny. Every firm has one **built-in role**: **Employee** for dealers, **Staff** for agents (see below).
- **Members.** A team member is a `DealerWiseUser` (dealer employee) or an `AgentWiseUser` (agent staff). Its id (`dwuId` / `awuId`) is the `memberId` below. `accessRoleId` is the member's role; `null` means the firm's built-in role. **One-off permissions** (overrides) force one action on or off for one member.
- **Owners.** An owner login (`isOwner = true`) has every page and action that is switched on. Roles and overrides do not apply to owners. A firm can have several owners and always keeps at least one **whose access is on**. Only an owner (or the super admin) can add an owner or take owner access away; nobody changes their own.
- **Access on/off.** An owner (or the super admin) can turn any other login's access off — a member or another owner — with `PUT /access/members/:memberId/active`. The person cannot sign in (by email or mobile), and every session of theirs ends on all devices (`403 4023`, see **Access turned off** under [Using the JWT](#using-the-jwt)). Turning it back on lets them sign in again; their role and one-off permissions are kept.
- **Adding a member.** Three steps: `POST /access/members/email-code` (a 6-digit code goes to the new member's email), `POST /access/members/email-code/verify` (gives an `emailToken`), then `POST /access/members` with the login details, the `emailToken`, and a role (default: the built-in role) or `isOwner: true`.

**Resolution** (worked out fresh on every request, so a change applies on the member's next request, with no new sign-in):

1. Super admin → every gate passes.
2. Owner → every switched-on page and action.
3. Everyone else → for each page the role grants, `allowed = override ?? roleDefault ?? false`. A page the role does not grant opens only when an override allows one of its actions; then only the actions the override allows are on. A switched-off role grants nothing (only overrides count).
4. Rows the super admin switched off are hidden from everyone, owners included.
5. A login with no firm, or no longer linked to the token's firm, has no rights.

**Gates.** Every dealer and agent route checks one permission, written `page.action` (see **Permission:** under each endpoint and the table below). Denied → **403 `4250`** `You do not have permission to do this. Ask your firm owner to allow it.` The check uses the caller's app (dealer or agent), so a page that exists only in the other app denies (for example an agent on `export.export`). Where several permissions are listed, any one is enough. Gates run after `authenticate` and before body validation, so a member without the permission gets `4250` even for a bad body. The super admin passes every gate; the route's own scope rules still apply.

The access token's `isDealerOwner` claim is only a hint for the frontend. The server always resolves rights from the database.

### Built-in roles

Created for a firm on first use (when its roles or team are listed, or when a member who is not the owner makes a request). Editable (name, description, matrix) but cannot be switched off or deleted (`4253`). If the firm already has a role with the same name, that role is adopted as the built-in one.

| App | Role (`systemKey`) | Starts with |
|---|---|---|
| DEALER | **Employee** (`EMPLOYEE`) | View only: `dashboard.view`, `vehicles.list` + `view`, `vehicle-persons.view`, `vehicle-documents.view`, `vehicle-photos.view`, `vehicle-comments.view`, `vehicle-history.view`, and `task-board.view` + `update` (own tasks only). No money figures. |
| AGENT | **Staff** (`STAFF`) | Everything except the `team` page: dashboard, board, assignments, RTO receipt, dealers, vehicles (with the three money switches), every vehicle section, vehicle tasks, Bin, ledger, and the Settings pages `work-statuses` and `wizard-documents`. |

### Money figures (FIELD switches)

A hidden figure comes back as **`null`** (the key stays, so the response shape does not change). This is done by the API, not only by the screen.

| Switch | Hides |
|---|---|
| `vehicles.show-purchase-price` | `purchasePrice`, `purchasePendingNote` |
| `vehicles.show-sale-price` | `salePrice`, `financeLoanAmount`, `salePaymentMode`, `saleDueDate`, `financeBankId`, and each person's `cancelledSalePrice` |
| `vehicles.show-profit` | `GET /vehicles/history` totals `summary.grossMarginTotal`, `summary.expenseTotal`, `summary.netProfitTotal`; the export's **Profit** column |
| `rto-work.show-cost` (or `rto-work.edit-cost`) | an assignment's `cost` and the summary's `totals.totalCost` |

- **Where:** every vehicle-process response (list, get, details, create, start, update, status, sold date, receipt, tracking, agent status, restore), `/persons` responses, the revoke-buyer response, `GET /vehicles/history` (a BUY event's `amount` needs the purchase switch, a SELL event's the sale switch), the export (Excel drops the column, PDF leaves the field empty; the **Expenses** column needs `vehicle-expenses.view`), and the assignment responses (`GET /process-assignments?processId=`, `GET /process-assignments/by-agent/:agentId` and its `/summary`).
- **Writes ignore hidden prices:** `POST /vehicle-processes` and `/start` do not store a hidden `purchasePrice` / `salePrice`; `PATCH /vehicle-processes/:id` keeps the stored value of a hidden price. `POST /process-assignments` ignores `cost`, `costDate` and `costNote` without `rto-work.edit-cost` (the assignment is still created).
- **Agents never see a real dealer's money.** Only on placeholder dealers the agent owns do the agent's own switches apply. On every other dealer (a real dealer that granted the agent), all money is hidden and hidden prices are not written. Its expense rows come back with `amount: null`, and adding, changing or deleting an expense there is refused (`403`/`4250`). `GET /process-assignments/:id/details` never returns the dealer's money to an agent.
- Not covered by these switches: the Payments and Banks screens (`payments.*`, `banks.*`) and the ledger (`ledger.view`) show their own amounts to whoever may open them.

### Self-protection

- Owners: `PUT /access/members/:memberId/role` and `.../overrides` on an owner → **400 `4256`**. An owner's team link cannot be deleted → **403 `4256`** (take away their owner access first).
- Only an owner (or the super admin) adds an owner or changes owner access → **403 `4263`**, or turns access on or off → **403 `4269`**. A firm keeps at least one owner whose access is on → **409 `4264`**.
- A member cannot change their own role, overrides, owner access or access on/off, or the matrix of the role they hold → **403 `4260`**. A member cannot delete their own team link → **403 `4260`**.

### Permission per route

Some pages exist in one app only. Dealer app: `vehicle-history`, `export`, `task-board`, `agents`, `rto-work`, `payments`, `banks`, and the Settings pages `tags`, `task-statuses`, `job-templates`, `references`. Agent app: `agent-board`, `assignments`, `rto-receipt`, `dealers`, `vehicle-tasks`, and the Settings page `work-statuses`. Both apps: `wizard-documents`. A permission on one of them always refuses the other app with `4250`; it is marked **D** or **A** below. "No gate" = any signed-in member of the firm (the route's scope rules still apply).

| Route | Permission |
|---|---|
| **`/vehicle-processes`** | |
| `POST /start`, `POST /` | `vehicles.create` |
| `GET /` | any of `vehicles.list`, `dashboard.view` |
| `GET /agent-board` | any of `agent-board.view`, `vehicles.list`, `assignments.list` |
| `GET /export` | `export.export` (D) |
| `GET /bin`, `GET /agent-bin` | `bin.list` |
| `POST /bin/restore`, `POST /:id/restore` | `bin.restore` |
| `POST /bin/permanent-delete`, `DELETE /:id/permanent` | `bin.delete-forever` |
| `GET /:id`, `GET /:id/details` | `vehicles.view` |
| `PATCH /:id`, `PATCH /:id/sold-date`, `PUT /:id/references` | `vehicles.update` |
| `PATCH /:id/status` | `vehicles.change-status` |
| `PATCH /:id/agent-status` | any of `vehicles.change-status`, `agent-board.move` |
| `PUT /:id/tags` | `vehicles.manage-tags` |
| `DELETE /:id` | `vehicles.delete` |
| `PATCH /:id/receipt`, `DELETE /:id/receipt`, `PATCH /:id/tracking` | `rto-receipt.update` (A) |
| `GET /:id/comments` | `vehicle-comments.view` |
| `POST /:id/comments`, `PATCH`/`DELETE /:id/comments/:commentId` | `vehicle-comments.create` |
| **`/persons`** | |
| `GET /`, `GET /:id` | `vehicle-persons.view` |
| `POST /` | `vehicle-persons.create` |
| `POST /change-buyer` | `vehicle-persons.change-buyer` |
| `POST /revoke-buyer` | `vehicle-persons.revoke-buyer` |
| `PATCH /:id`, `DELETE /:id` | `vehicle-persons.update` |
| **`/process-upload-photos`** | |
| `GET /`, `GET /:id` | any of `vehicle-documents.view`, `vehicle-photos.view` |
| `POST /` | `vehicle-photos.upload` when `kind` is `VEHICLE`, else `vehicle-documents.upload` |
| `POST /bulk` | `vehicle-documents.upload` |
| `PATCH /:id` | stored kind: document → `vehicle-documents.replace`, vehicle photo → `vehicle-photos.upload` |
| `PATCH /:id/star` | `vehicle-photos.set-profile` |
| `DELETE /:id` | stored kind: document → `vehicle-documents.delete`, vehicle photo → `vehicle-photos.delete` |
| `GET /bin` · `POST /bin/:id/restore` · `DELETE /bin/:id` | `photo-bin.view` · `photo-bin.restore` · `photo-bin.delete-forever` |
| **`/process-expenses`** | |
| `GET /`, `GET /:id` · `POST /` · `PATCH /:id` · `DELETE /:id` | `vehicle-expenses.view` · `.create` · `.update` · `.delete` |
| **`/process-tasks`** (dealer · agent) | |
| `GET /`, `/board`, `/history`, `/:id`, `/:id/comments` | `task-board.view` (D) · `vehicle-tasks.view` (A) |
| `POST /` | `task-board.create` (D) · `vehicle-tasks.create` (A) |
| `PATCH /:id` | `task-board.update` (D) · `vehicle-tasks.update` (A) |
| `DELETE /:id` | `task-board.delete` (D) · `vehicle-tasks.delete` (A) |
| `POST /:id/comments`, `PATCH`/`DELETE /:id/comments/:commentId` | `task-board.comment` (D) · `vehicle-tasks.update` (A) |
| Board and history: without `task-board.view-all` a dealer member sees only their own tasks | |
| **`/process-payments`** (D) | |
| `GET /`, `GET /pending`, `GET /overview` | `payments.view` |
| `POST /` | `payments.record` |
| `POST /:id/void` | `payments.void` |
| `PUT /deal`, `PATCH /terms` | `payments.edit-deal` |
| **`/dealer-banks`** (D) | |
| `GET /` · `GET /ddl` · `GET /:id` | `banks.list` · any of `banks.list`, `payments.view` · `banks.view` |
| `POST /` · `PATCH /:id` · `DELETE /:id` | `banks.create` · `banks.update` · `banks.delete` |
| `POST /:id/settlements` · `POST /settlements/:settlementId/void` | `banks.settle` · `banks.void` |
| **`/vehicles`** | |
| `POST /` · `PATCH /:id` · `DELETE /:id` | `vehicles.create` · `vehicles.update` · `vehicles.delete` |
| `GET /history` | any of `vehicle-history.view`, `vehicles.view` |
| `GET /`, `GET /:id` | No gate |
| **Settings** | |
| `/dealer-tags`: `POST /` · `PATCH /:id` · `DELETE /:id` | `tags.create` · `tags.update` · `tags.delete` (D) · `dealers.manage-tags` for all three (A) |
| `/dealer-task-statuses`: `POST /` | any of `task-statuses.create` / `update` / `delete` (D), then each change is checked: new row `create`, edited or moved row `update`, removed row `delete` |
| `/dealer-task-statuses`: `PUT /order` | `task-statuses.update` (D) |
| `/dealer-task-templates`: `POST /` · `PATCH /:id` · `DELETE /:id` | `job-templates.create` · `job-templates.update` · `job-templates.delete` (D) |
| `/dealer-references`: `POST /` | any of `references.create`, `vehicles.update` |
| `/dealer-references`: `PATCH /:id` · `DELETE /:id` | `references.update` · `references.delete` (D) |
| `/dealer-wise-upload-categories`, `/agent-wise-upload-categories`: `POST /` · `PATCH /:id`, `PUT /order` · `DELETE /:id` | `wizard-documents.create` · `wizard-documents.update` · `wizard-documents.delete` |
| `/agent-statuses`: `POST /` | any of `work-statuses.create` / `update` / `delete` (A), then each change is checked as for task statuses |
| `/agent-statuses`: `PUT /order` | `work-statuses.update` (A) |
| `PATCH /dealers/:id`, `PATCH /agents/me` (firm details) | **Firm owner or super admin only** — not a permission; anyone else `403` / `4270` |
| GET routes of these groups, `GET /agents/me` | No gate |
| **Team** | |
| `/access`: `POST /members/email-code`, `POST /members/email-code/verify`, `POST /members` | `team.add-member` (choosing a role also needs `team.assign-roles`; adding an owner needs an owner) |
| `/access`: `PUT /members/:memberId/owner` | `team.view` + the caller must be an owner (`4263`) |
| `/access`: `PUT /members/:memberId/active` | `team.view` + the caller must be an owner (`4269`) |
| `/dealer-wise-users`, `/agent-wise-users`: `DELETE /:id` | `team.remove-member` |
| `/dealer-wise-users`, `/agent-wise-users`: `GET /`, `GET /:id` | No gate |
| `/access`: `GET /catalog`, `/roles`, `/roles/:id`, `/members`, `/members/:memberId` | `team.view` |
| `/access`: `POST /roles`, `PATCH`/`DELETE /roles/:id`, `PUT /roles/:id/matrix` | `team.manage-roles` |
| `/access`: `PUT /members/:memberId/role`, `PUT /members/:memberId/overrides` | `team.assign-roles` |
| `/access`: `GET /me` · `/admin/*` | No gate · super admin only (`4038`) |
| **Agents and RTO work (dealer side, all D)** | |
| `/dealer-agents`: `POST /`, `GET /search` | `agents.add` |
| `/dealer-agents`: `GET /switch-preview`, `POST /switch` | `agents.switch` |
| `/dealer-agents`: `DELETE /:id` · `GET /` | `agents.remove` · No gate |
| `/agent-invitations`: `POST /`, `POST /:id/resend`, `DELETE /:id` · `GET /` | `agents.add` · `agents.list` (`/accept/:token` is public) |
| `/process-assignments`: `POST /` · `GET /?processId=` | `rto-work.assign` · `rto-work.view` |
| `/process-assignments`: `PATCH /:id/cost` · `DELETE /:id` | `rto-work.edit-cost` · `rto-work.cancel` |
| `/process-assignments/by-agent/:agentId`, `.../summary` | `agents.view` |
| **Agent side** | |
| `GET /process-assignments/agent` | any of `assignments.list`, `dashboard.view`, `agent-board.view`, `ledger.view` |
| `GET /process-assignments/:id/details` | `assignments.view` (A) |
| `PATCH /process-assignments/:id/agent-status` | any of `assignments.change-status`, `agent-board.move` |
| `/placeholder-dealers`: `POST /` · `GET /` | `dealers.create` (A) · any of `dealers.list`, `vehicles.list` |
| `/placeholder-dealers`: `PATCH /:id` · `DELETE /:id` | `dealers.update` (A) · `dealers.delete` (A) |
| `/placeholder-dealers`: `POST /:id/connect`, `POST /:id/disconnect` | `dealers.connect` (A) (`/:id/connect-admin` is super admin only) |
| **`/khata`** (both apps) | |
| `GET /accounts`, `GET /accounts/:counterpartyId/statement` | `ledger.view` |
| `POST /entries` · `POST /entries/:id/reverse` · `POST /accounts/:counterpartyId/settle` | `ledger.create` · `ledger.reverse` · `ledger.settle` |

The full list of pages and actions per app is in [RBAC.md](../database/RBAC.md#the-catalog) and is returned live by `GET /access/catalog`.

**Auth (all `/access` routes):** Bearer JWT required. The firm routes (`/catalog`, `/roles*`, `/members*`) work inside the caller's own firm, taken from the token. The super admin has no firm there and gets **400 `4259`**.

---

### GET /api/v1/access/me

The caller's own resolved rights. The frontend uses it for menus, page guards and buttons.

**Permission:** none (any signed-in user).

**Response (200):** `data` =

```json
{
  "app": "DEALER",
  "fullAccess": false,
  "version": "5f0c…:3:1767088800000:1",
  "member": {
    "memberId": "uuid",
    "firmId": "uuid",
    "isOwner": false,
    "roleId": "uuid",
    "roleName": "Employee",
    "builtInRole": true
  },
  "routes": ["/dealer/dashboard", "/dealer/processes", "/dealer/vehicle-history", "/dealer/board"],
  "pages": {
    "vehicles": {
      "pageId": "uuid",
      "label": "Vehicle Processes",
      "route": "/dealer/processes",
      "keys": { "list": true, "view": true, "create": false, "update": false, "delete": false, "change-status": false, "manage-tags": false, "show-purchase-price": false, "show-sale-price": false, "show-profit": false },
      "grantedByRole": true
    }
  }
}
```

- **`app`** — `DEALER`, `AGENT`, `ADMIN` (super admin) or `null` (a login with no firm).
- **`fullAccess`** — `true` for the owner and the super admin.
- **`version`** — changes whenever the caller's rights change (role version, owner flag, override count); use it to refresh client caches. `owner`, `admin` or `none` for those cases.
- **`member`** — the caller's team row: `memberId` (`dwuId` / `awuId`), `firmId` (`dealerId` / `agentId`), `isOwner`, `roleId` / `roleName` (the built-in role when they have no role; `null` for the owner), `builtInRole`. `null` for the super admin and for a login no longer linked to the token's firm.
- **`routes`** — every frontend route the caller may open.
- **`pages`** — only the pages the caller may open, keyed by page code. `keys` holds every switched-on action and field of the page with `true`/`false`. `grantedByRole: false` = only a one-off override opens it. `label` is the super admin's rename, if any.
- The super admin gets `{ "app": "ADMIN", "fullAccess": true, "version": "admin", "member": null, "routes": [], "pages": {} }` (every gate passes anyway).

---

### GET /api/v1/access/catalog

The caller's app catalog (switched-on modules, pages and actions only), for the role matrix and the member permission editor.

**Permission:** `team.view`.

**Response (200):** `data` = array of modules:

```json
[
  {
    "moduleId": "uuid",
    "code": "vehicles",
    "label": "Vehicles",
    "defaultLabel": "Vehicles",
    "isActive": true,
    "pages": [
      {
        "pageId": "uuid",
        "code": "vehicles",
        "label": "Vehicle Processes",
        "defaultLabel": "Vehicle Processes",
        "route": "/dealer/processes",
        "isActive": true,
        "actions": [
          { "actionId": "uuid", "code": "list", "label": "List", "defaultLabel": "List", "kind": "ACTION", "isActive": true },
          { "actionId": "uuid", "code": "show-sale-price", "label": "Show sale price", "defaultLabel": "Show sale price", "kind": "FIELD", "isActive": true }
        ]
      }
    ]
  }
]
```

`label` = the super admin's rename, else `defaultLabel` (the label from the code catalog). Ordered as in the code catalog.

**Error codes:** `4250` — no permission; `4259` — super admin (no firm).

---

### GET /api/v1/access/roles

The firm's roles, switched-on first, then by name. The built-in role is created first if it does not exist yet.

**Permission:** `team.view`.

**Response (200):** `data` = array of:

```json
{
  "roleId": "uuid",
  "roleName": "Employee",
  "description": "Built-in role for every employee who has no other role. …",
  "isActive": true,
  "builtIn": true,
  "version": 1,
  "memberCount": 0,
  "pageCount": 8,
  "actionCount": 10,
  "updatedAt": "2026-12-30T09:00:00.000Z"
}
```

- **`builtIn`** — the firm's built-in role (cannot be switched off or deleted).
- **`version`** — send it back with `PUT /roles/:id/matrix`.
- **`memberCount`** — members on this role. For the built-in role it also counts members with no role stored (`accessRoleId = null`); owners are never counted.
- **`pageCount`** / **`actionCount`** — pages granted and actions allowed by the role.

**Error codes:** `4250`, `4259`.

---

### POST /api/v1/access/roles

Creates a role. It starts with no pages, or with a copy of another role's matrix.

**Permission:** `team.manage-roles`.

**Body:**

| Field | Type | Required | Validation |
|---|---|---|---|
| `roleName` | string | Yes | Trimmed, 1–255; unique in the firm (ignoring case) |
| `description` | string \| null | No | Trimmed, max 1000; blank → `null` |
| `copyFromRoleId` | uuid \| null | No | A role of the same firm to copy the matrix from |

```json
{ "roleName": "Accountant", "description": "Payments and banks", "copyFromRoleId": null }
```

**Response (201):** the role with its matrix (same shape as `GET /roles/:id`).

**Error codes:** `4258` (409) — a role with this name already exists; `4254` (404) — `copyFromRoleId` not found in your firm; `4220` — invalid body; `4250`, `4259`.

---

### GET /api/v1/access/roles/:id

One role with its matrix.

**Permission:** `team.view`.

**Response (200):** the role summary (as in the list) plus `pages`:

```json
{
  "roleId": "uuid",
  "roleName": "Accountant",
  "…": "…",
  "version": 3,
  "pages": [
    {
      "pageId": "uuid",
      "canAccess": true,
      "actions": [
        { "actionId": "uuid", "allowed": true },
        { "actionId": "uuid", "allowed": false }
      ]
    }
  ]
}
```

`pages` lists every page grant stored for the role (match `pageId` / `actionId` with `GET /access/catalog`). An action with no row is denied.

**Error codes:** `4254` (404) — role not found (or another firm's); `4220` — invalid id; `4250`, `4259`.

---

### PATCH /api/v1/access/roles/:id

Renames a role, changes its description, or switches it on or off. A switched-off role grants nothing: its members keep only what their overrides allow. Does not change `version`.

**Permission:** `team.manage-roles`.

**Body** (at least one field): `roleName?` (trimmed, 1–255), `description?` (string or `null`, max 1000), `isActive?` (boolean).

```json
{ "isActive": false }
```

**Response (200):** the role summary (as in the list).

**Error codes:** `4253` (409) — the built-in role cannot be switched off; `4258` (409) — name already used; `4254` (404); `4220` — invalid body or nothing to change; `4250`, `4259`.

---

### DELETE /api/v1/access/roles/:id

Deletes a role and its grants.

**Permission:** `team.manage-roles`.

**Response (200):** `{ "statusCode": 200, "message": "Role deleted", "data": null }`.

**Error codes:** `4253` (409) — the built-in role cannot be deleted; `4252` (409) — the role is still given to team members (give them another role first); `4254` (404); `4220`; `4250`, `4259`.

---

### PUT /api/v1/access/roles/:id/matrix

Saves a role's whole matrix: which pages it grants and the default of each of their actions. Uses **optimistic locking**: send the `version` you loaded; on success the version goes up by one.

**Permission:** `team.manage-roles`.

**Body:**

```json
{
  "version": 3,
  "pages": [
    {
      "pageId": "uuid",
      "canAccess": true,
      "actions": [
        { "actionId": "uuid", "allowed": true },
        { "actionId": "uuid", "allowed": false }
      ]
    }
  ]
}
```

- `version` — integer ≥ 1. `pages` — up to 500; each page's `actions` up to 200.
- List every page the role should grant (`canAccess: true`) with its actions. A page left out is no longer granted; an action left out is denied. If the same `actionId` appears twice in a page, the last one wins.
- Every page and action must be a **switched-on** row of the caller's app, each action must belong to the page it is listed under, and a page may appear once.
- Only switched-on rows are replaced. Grants on rows the super admin switched off are kept, and come back when the row is switched on again.
- The built-in role's matrix can be edited too.

**Response (200):** the role with its new matrix and `version` (same shape as `GET /roles/:id`).

**Error codes:** `4251` (409) — someone else saved first (`Someone else changed this role. Reload to see the latest permissions.`); `4255` (400) — unknown page or action; `4260` (403) — a member cannot change the role they hold; `4254` (404); `4220`; `4250`, `4259`.

---

### GET /api/v1/access/members

The firm's team, owner first, then by join date.

**Permission:** `team.view`.

**Response (200):** `data` = array of:

```json
{
  "memberId": "uuid",
  "userId": "uuid",
  "userName": "Asha Patel",
  "emailId": "asha@example.com",
  "mobileNo": "9876500000",
  "isOwner": false,
  "roleId": "uuid",
  "roleName": "Employee",
  "builtInRole": true,
  "overrideCount": 2,
  "isActive": true,
  "deactivatedAt": null,
  "isYou": false,
  "createdAt": "2026-12-01T10:00:00.000Z"
}
```

- **`memberId`** — `dwuId` (dealer) or `awuId` (agent).
- **`isActive`** — `false` when an owner turned this login's access off; **`deactivatedAt`** — when (null while on).
- **`roleId` / `roleName`** — the member's role; for a member with no role, the built-in role. `null` for the owner.
- **`builtInRole`** — on the built-in role. **`overrideCount`** — number of one-off permissions (`0` for the owner). **`isYou`** — the caller's own row.

**Error codes:** `4250`, `4259`.

---

### GET /api/v1/access/members/:memberId

One member with their one-off permissions and what they can do (the owner's preview).

**Permission:** `team.view`.

**Response (200):** `data` = `{ member, overrides, effective }` — `member` as in the list; `overrides` = `[{ actionId, allowed }]` (`[]` for the owner); `effective` = the member's resolved rights, same shape as `GET /access/me`.

**Error codes:** `4257` (404) — team member not found (or another firm's); `4220` — invalid id; `4250`, `4259`.

---

### PUT /api/v1/access/members/:memberId/role

Gives a member a role. `null` (or the built-in role's id) puts them on the built-in role. When the role really changes, the member's one-off permissions are **cleared** (they were set against the old role).

**Permission:** `team.assign-roles`.

**Body:** `roleId` (uuid or `null`, required).

```json
{ "roleId": "uuid" }
```

**Response (200):** same as `GET /members/:memberId`.

**Error codes:** `4256` (400) — the owner always has full access; `4260` (403) — you cannot change your own role; `4254` (404) — role not found in your firm; `4262` (409) — the role is switched off; `4257` (404); `4220`; `4250`, `4259`.

---

### PUT /api/v1/access/members/:memberId/overrides

Changes a member's one-off permissions. Send only the changes (a diff), not the full set.

**Permission:** `team.assign-roles`.

**Body:**

```json
{
  "overrides": [
    { "actionId": "uuid", "allowed": true },
    { "actionId": "uuid", "allowed": false },
    { "actionId": "uuid", "allowed": null }
  ]
}
```

- `allowed`: `true` = always allow, `false` = always deny, `null` = remove the override (back to the role default). Up to 1000 items; for a repeated `actionId` the last one wins.
- Any switched-on action of the caller's app may be changed, including actions on pages the member's role does not grant. Allowing one opens that page for this member only.

**Response (200):** same as `GET /members/:memberId`.

**Error codes:** `4256` (400) — the owner always has full access; `4260` (403) — you cannot change your own permissions; `4255` (400) — unknown action; `4257` (404); `4220`; `4250`, `4259`.

---

### POST /api/v1/access/members/email-code

Step 1 of adding a member: emails a 6-digit code to the new member's address. The member reads it out to the person adding them. The mail names the firm (for the super admin: "a team").

**Permission:** `team.add-member` (also the super admin, for [`/access/admin/firms`](#post-apiv1accessadminfirmskindfirmidmembers)).

**Body:** `emailId` (valid email; stored lower case).

**Response (200):** `{ "emailId": "new@example.com", "expiresInMinutes": 15 }` (`OTP_EXPIRES_MINUTES`).

**Rules:** the code belongs to the caller (another person's code for the same email is a different code). A new code replaces the caller's previous one for that email. Wait 30 seconds between codes for the same email.

**Error codes:** `4091` (409) — a login with this email already exists; `4266` (429) — `Please wait a moment before asking for a new code.`; `4220`; `4250`, `4259`.

---

### POST /api/v1/access/members/email-code/verify

Step 2: checks the code. A right code is used up and returns an **`emailToken`**: proof (valid 30 minutes) that this caller confirmed this email. It is not a login token.

**Permission:** `team.add-member` (also the super admin).

**Body:** `emailId`, `code` (6 digits).

**Response (200):** `{ "emailId": "new@example.com", "emailToken": "…", "expiresInMinutes": 30 }`.

**Error codes:** `4006` (400) — wrong or expired code (`Invalid or expired verification code`); `4267` (400) — 5 wrong codes: the code is thrown away (`Too many wrong codes. Ask for a new code.`); `4220`; `4250`.

---

### POST /api/v1/access/members

Step 3: adds the member to the caller's firm — a new login (`emailVerified = true`) linked to the firm in one transaction.

**Permission:** `team.add-member`. Choosing a role other than the built-in one also needs `team.assign-roles`. Adding an owner needs the caller to be an owner.

**Body:**

```json
{
  "userName": "Asha Patel",
  "emailId": "asha@example.com",
  "mobileNo": "9876500000",
  "password": "at-least-8",
  "emailToken": "from step 2",
  "roleId": "uuid or null",
  "isOwner": false
}
```

- `mobileNo` — 10 digits, not used by another login (it is also a login name: the member can log in with the email **or** this number). `password` — 8 to 255 characters.
- `roleId` — optional; missing or `null` = the firm's built-in role (Employee / Staff). Must be a switched-on role of the caller's firm. Ignored when `isOwner` is `true`.
- `isOwner` — optional, default `false`. `true` adds a full-access owner.

**Response (201):** the new member, same shape as an item of `GET /access/members`.

**Error codes:** `4265` (400) — `Confirm the email with a code first. The check may have expired.` (missing, expired or someone else's `emailToken`, or a token for another email); `4091` (409) — email already used; `4096` (409) — `This mobile number is already used by another login`; `4263` (403) — `Only an owner can add or change owners`; `4250` (403) — a role chosen without `team.assign-roles`; `4254` (404), `4262` (409) — role; `4220`; `4259` — the super admin (use `/access/admin/firms`).

---

### PUT /api/v1/access/members/:memberId/owner

Makes a member an owner, or takes their owner access away. Either way the member's role and one-off permissions are cleared: an owner needs none, and a member who stops being an owner goes back to the built-in role. Runs with the firm locked, so two owners taking each other's access at the same moment cannot leave the firm without an owner. Only owners whose access is on count (an owner whose access is off can lose owner access).

**Permission:** `team.view`, and the caller must be an **owner** of the firm.

**Body:** `{ "isOwner": true }`

**Response (200):** the member, same shape as an item of `GET /access/members`.

**Error codes:** `4263` (403) — only an owner can add or change owners; `4260` (403) — `You cannot change your own owner access`; `4264` (409) — `A firm needs at least one owner whose access is on. Make someone else an owner first.`; `4257` (404); `4220`; `4250`, `4259`.

---

### PUT /api/v1/access/members/:memberId/active

Turns a login's access **off** or back **on**. Works for team members and for other owners.

- **Off:** the person cannot sign in (email or mobile, password or passkey) and every session of theirs ends on all devices: their next request, refresh or heartbeat gets **403 `4023`** (on this API instance at once; the web app's 10-second heartbeat signs an idle tab out within about 15 seconds). The user's session version goes up in the same transaction, so their old tokens stay invalid after access is turned back on. `deactivatedAt` is set.
- **On:** they can sign in again. `deactivatedAt` goes back to `null`.
- Their role, one-off permissions and owner flag are kept either way. Sending the current state again changes nothing (200).
- Runs with the firm locked and re-checks the caller inside it, so two owners turning each other off at the same moment cannot both win: one gets `4269` (or `4023`).

**Permission:** `team.view`, and the caller must be an **owner** of the firm whose access is on.

**Body:** `{ "isActive": false }`

**Response (200):** the member, same shape as an item of `GET /access/members` (message `Access turned off` / `Access turned on`).

**Error codes:** `4269` (403) — `Only an owner can turn access on or off`; `4260` (403) — `You cannot turn off your own access`; `4264` (409) — `A firm needs at least one owner whose access is on. Turn on or add another owner first.` (only possible for the super admin route: an owner caller is always an owner with access on); `4257` (404); `4220`; `4250`, `4259`.

---

### GET /api/v1/access/admin/catalog

**Super admin only.** The whole catalog of one app, switched-off rows included, with how many roles grant each page.

**Query:** `app` — `DEALER` (default) or `AGENT`.

**Response (200):** same shape as `GET /access/catalog`, plus `roleCount` on each page.

**Error codes:** `4038` — not a super admin; `4220` — invalid `app`.

---

### PATCH /api/v1/access/admin/catalog/:kind/:id

**Super admin only.** Renames a catalog row or switches it on or off. A switched-off row is hidden from everyone, owners included: switching off a module hides all its pages; switching off a page or action removes it from every role and member (their stored grants are kept for when it is switched on again). Changes apply at once on this API instance; other instances pick them up within 30 seconds.

**Path:** `kind` = `module` | `page` | `action`; `id` = its `moduleId` / `pageId` / `actionId`.

**Body** (at least one field): `label?` (string ≤ 255, or `null`; `null` or blank goes back to the label from the code), `isActive?` (boolean).

```json
{ "label": "Stock", "isActive": true }
```

**Response (200):** `{ "statusCode": 200, "message": "Catalog item updated", "data": null }`.

**Error codes:** `4261` (404) — catalog item not found (or no longer in the code catalog); `4038` — not a super admin; `4220` — invalid kind, id or body.

---

### GET /api/v1/access/admin/firms/:kind/:firmId/members

**Super admin only.** One firm's logins (owners first), for the "Logins and owners" screen on the Dealers and Agents pages.

**Path:** `kind` = `dealer` | `agent`; `firmId` = `dealerId` / `agentId`.

**Response (200):** same shape as `GET /access/members` (`isYou` is always `false`).

**Error codes:** `4043` / `4044` (404) — dealer / agent not found; `4268` (400) — `This dealer is kept by an agent and has no logins` (a placeholder dealer); `4038`; `4220`.

---

### POST /api/v1/access/admin/firms/:kind/:firmId/members

**Super admin only.** Adds a login to the firm: an owner (`isOwner: true`) or a member on the firm's built-in role. Confirm the email first with `POST /access/members/email-code` and `/verify` (as the super admin).

**Body:** as `POST /access/members` without `roleId`.

**Response (201):** the new member. **Error codes:** as `POST /access/members`, plus `4043` / `4044`, `4268`, `4038`.

---

### PUT /api/v1/access/admin/firms/:kind/:firmId/members/:memberId/owner

**Super admin only.** Makes a login an owner or takes owner access away (the firm keeps at least one owner).

**Body:** `{ "isOwner": false }`

**Response (200):** the member. **Error codes:** `4264` (409) — the last owner whose access is on; `4257` (404) — not a member of this firm; `4043` / `4044`, `4268`, `4038`; `4220`.

---

### PUT /api/v1/access/admin/firms/:kind/:firmId/members/:memberId/active

**Super admin only.** Turns a login's access off or on, as `PUT /access/members/:memberId/active` (the firm keeps at least one owner whose access is on).

**Body:** `{ "isActive": false }`

**Response (200):** the member. **Error codes:** `4264` (409) — the last owner whose access is on; `4257` (404) — not a member of this firm; `4043` / `4044`, `4268`, `4038`; `4220`.

---

## Dealers

CRUD for dealers. All fields are required. `emailId`, `mobileNo`, and `whatsappNo` are unique. `isSubscribe` defaults to `false` on create. `isActive` (the super-admin access switch) defaults to `true` and is **not** accepted by create/update — it changes only through `PATCH /dealers/:id/access`.

**Auth:** All dealer endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

**Access control (data isolation).** There is no separate ADMIN role (every token is `USER`); the privilege signal is the JWT **`isSuperAdmin`** claim (from `User.isSuperAdmin`):
- A **dealer** token (has `dealerId`, not admin) may only `GET`/`PATCH` **their own** dealer (`:id` must equal their `dealerId`, else **403 `4034`**), and **cannot** change `isSubscribe` (preserved server-side). `GET` list, `POST`, and `DELETE` are forbidden (**403 `4038`**).
- An **agent** or any other non-admin token is denied on all `/dealers` routes (**403 `4034`**/`4038`).
- A **super-admin** token (`isSuperAdmin: true`, no dealer/agent link) is unrestricted — used by the Super-Admin panel.

### Model

From Prisma `Dealer` model:

- `dealerId` (UUID, PK)
- `firmName`, `dealerName`, `address`, `city`, `state`, `pincode` (required)
- `mobileNo` (required, **unique**)
- `emailId` (required, **unique**)
- `displayName`, `whatsappNo` (required, **whatsappNo unique**)
- `isSubscribe` (boolean, required, default `false`)
- `isActive` (boolean, default `true`) — super-admin access switch; `false` = **paused** (the dealer's login users cannot sign in and live sessions get `403` / `4022`). Returned on every dealer row; read-only except via `PATCH /dealers/:id/access`.
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### POST /api/v1/dealers

Create a new dealer.

**Auth:** Bearer token required.

**Request body:** All fields required except `isSubscribe` (optional, default `false`).

| Field       | Type    | Required | Validation                    |
|------------|---------|----------|-------------------------------|
| firmName   | string  | Yes      | Min 1, max 255                 |
| dealerName | string  | Yes      | Min 1, max 255                 |
| address    | string  | Yes      | Min 1                          |
| city       | string  | Yes      | Min 1, max 100                 |
| state      | string  | Yes      | Min 1, max 100                 |
| pincode    | string  | Yes      | Min 1, max 10                  |
| mobileNo   | string  | Yes      | Min 1, max 20; must be unique  |
| emailId    | string  | Yes      | Valid email; must be unique   |
| displayName| string  | Yes      | Min 1, max 255                 |
| whatsappNo | string  | Yes      | Min 1, max 20; must be unique  |
| isSubscribe| boolean | No       | Default `false`                |

**Response (201):** `data` is the created dealer (includes `dealerId`, timestamps).

**Error codes:** `4094` — email already registered; `4095` — WhatsApp number already registered; `4096` — mobile number already registered.

---

### GET /api/v1/dealers

List dealers (paginated).

**Auth:** Bearer token required.

**Query params:** `page` (optional), `limit` (optional, default 10, max 100).

**Response (200):** `data.data` = array of dealers; `data.meta` = `{ total, page, limit, totalPages }`.

---

### GET /api/v1/dealers/:id

Get a single dealer by ID.

**Auth:** Bearer token required.

**Error codes:** `4043` — dealer not found.

---

### PATCH /api/v1/dealers/:id

**Who:** a **firm owner** of this dealer, or the super admin (`requireFirmOwner`). Employees get `403` / `4270` `Only a firm owner can change the firm details.` whatever their role allows — no role or override can open it. (Before 2027-01 this was the `settings.edit-profile` permission; that action no longer exists.) The web app shows the firm details only to owners, on Profile → Firm Details.

Update an existing dealer. All body fields required (including `isSubscribe`).

**Auth:** Bearer token required.

**Error codes:** `4270` (**403**) — not a firm owner; `4043` — dealer not found; `4094` — email already registered; `4095` — WhatsApp number already registered; `4096` — mobile number already registered.

---

### PATCH /api/v1/dealers/:id/agent-slots

**Super-admin only.** Set or raise a dealer's active-agent slot limit (`maxAgents`) — the manual "addon" grant today, and the single **reusable seam** a future self-serve addon purchase will call. Rejects a target below the dealer's current usage (`4232`).

**Auth:** Bearer token required; caller must be super-admin (`4038` otherwise).

**Path params:** `id` = `dealerId` (UUID).

**Request body:** exactly **one** of:

- `maxAgents` (int ≥ 0) — set the cap to an absolute value, or
- `deltaSlots` (int ≥ 1) — add this many slots to the current cap.

```json
{ "maxAgents": 3 }
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Agent slots updated",
  "data": { "dealerId": "uuid", "maxAgents": 3, "used": 2 }
}
```

**Error codes:** `4038` — not a super-admin; `4043` — dealer not found; `4232` — target below current active usage; `4220` — neither/both of `maxAgents`/`deltaSlots` provided.

---

### PATCH /api/v1/dealers/:id/subscription

**Super-admin only.** Toggle a dealer's subscription (`isSubscribe`). A subscribed dealer gets the dealer site and can be a **connect target** for agents.

**Auth:** Bearer token required; super-admin (`4038` otherwise). **Path params:** `id` = `dealerId`. **Request body:** `isSubscribe` (boolean, required).

```json
{ "isSubscribe": true }
```

**Response (200):** `data` is `{ id, isSubscribe }`. **Error codes:** `4038` — not a super-admin; `4043` — dealer not found.

---

### PATCH /api/v1/dealers/:id/access

**Super-admin only.** Pause or resume a dealer's access (`isActive`). `false` = **paused**: none of the dealer's login users can sign in, and every user already signed in is rejected with **403 `4022`** on their next request (see **Paused firms** under [Using the JWT](#using-the-jwt)). `true` = resumed (users sign in again). Separate from `isSubscribe` (capability) and `approvalStatus` (registration approval) — neither is touched. Does not cascade to agents holding a grant on this dealer; inert for placeholder dealers (no login).

**Auth:** Bearer token required; super-admin (`4038` otherwise). **Path params:** `id` = `dealerId`. **Request body:** `isActive` (boolean, required).

```json
{ "isActive": false }
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Dealer access updated",
  "data": { "id": "uuid", "isActive": false }
}
```

**Error codes:** `4038` — not a super-admin; `4043` — dealer not found; `4220` — invalid `id` / missing or non-boolean `isActive`.

---

### DELETE /api/v1/dealers/:id

Delete a dealer by ID.

**Auth:** Bearer token required.

**Error codes:** `4043` — dealer not found.

---

## Dealer Task Statuses

Per-dealer **task-board columns** (Jira-like task statuses). **statusName is unique per dealer** (not globally). **statusRank is per dealer** and is determined by the order of the `statusData` array in the sync API (1, 2, 3, …). Each column carries an `isDone` flag marking terminal columns (moving a task into a done column sets its `completedAt`).

**Auth:** All dealer task status endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

- `statusId` (UUID, PK)
- `dealerId` (UUID, **required**, FK to Dealer; cascade delete)
- `statusName` (string, **required**; **unique per dealer**)
- `colour` (string, **required**, max 50; not unique)
- `statusRank` (integer, **required**, per-dealer display order)
- `isDone` (boolean, default `false`; marks terminal/done columns)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### POST /api/v1/dealer-task-statuses

**Permission:** any of `task-statuses.create`, `task-statuses.update`, `task-statuses.delete` (dealer app only) to call it; then **each kind of change is checked on its own** against the saved list: a new row needs `create`, a renamed, recoloured, moved or newly-Done row needs `update`, and a missing (deleted) row needs `delete`. One missing permission refuses the whole save with `403` / `4250` and nothing changes. Adding or removing a row moves the others; that counts as part of the add or remove, not as an edit.

Sync all task statuses for a dealer in a single request. This endpoint **creates, updates, deletes, and reorders** task statuses for the specified dealer.

**Auth:** Bearer token required.

**Request body:** `statusData` (array) is required. **`dealerId` is optional** — from JWT for normal users; **`ADMIN` must send `dealerId`**.

```json
{
  "statusData": [
    {
      "statusId": "e49e3b84-2071-4358-8caf-949f19acd8c9",
      "statusName": "TO-DO",
      "colour": "blue",
      "isDone": false
    },
    {
      "statusName": "In Progress",
      "colour": "Yellow",
      "isDone": false
    },
    {
      "statusName": "Complete",
      "colour": "green",
      "isDone": true
    }
  ]
}
```

`colour` is optional on each row: a row sent without one keeps no colour (so a column saved without a colour is not counted as an edit when the list is saved again).

- If `statusId` is present and belongs to this dealer: update `statusName`, `colour`, `isDone`, and assign `statusRank` based on array order.
- If `statusId` is omitted: create a new task status for this dealer with the given `statusName`, `colour`, `isDone` (default `false`), and `statusRank`.
- Any existing task status for this dealer **not present** in `statusData` is **deleted**.
- The order of `statusData` defines `statusRank` (1, 2, 3, …).

**Response (200):** `data` is the final array of task statuses for that dealer, ordered by `statusRank`. Each item includes `statusId`, `dealerId`, `statusName`, `colour`, `statusRank`, `isDone`, `createdAt`, `updatedAt`.

**Error codes:** `4221` — no statuses provided; `4222` — duplicate statusName in payload; `4090` — duplicate statusName conflict at the database (P2002); `4032`–`4033`, `4226` — dealer scope.

---

### PUT /api/v1/dealer-task-statuses/order

**Permission:** `task-statuses.update` (dealer app only).

Update `statusRank` for multiple task statuses for a dealer in one request. This endpoint only changes the order (ranks); it does not create, delete, rename, or change `isDone`.

**Auth:** Bearer token required.

**Request body:** **`dealerId` optional** (JWT for normal users; **`ADMIN` required**). `items` required.

```json
{
  "items": [
    { "statusId": "uuid-1", "statusRank": 1 },
    { "statusId": "uuid-2", "statusRank": 2 }
  ]
}
```

- All `statusId`s must belong to the given dealer.
- Only the provided task statuses are reordered; other statuses for the dealer keep their existing `statusRank`.

**Response (200):** `data` is the full array of task statuses for that dealer, ordered by updated `statusRank`.

**Error codes:** `4221` — no statuses provided; `4223` — one or more statuses do not belong to this dealer; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-task-statuses

Get all task statuses for the **dealer in the JWT**, ordered by `statusRank`. No query parameters.

**Auth:** Bearer token required.

**Response (200):** `data` is an array of task statuses (each with `statusId`, `dealerId`, `statusName`, `colour`, `statusRank`, `isDone`, `createdAt`, `updatedAt`).

**Error codes:** `4033` / `4226` — missing dealer context for your role.

---

### GET /api/v1/dealer-task-statuses/:dealerId

Get all task statuses for a dealer, ordered by `statusRank`. For non-`ADMIN`, **`:dealerId` must match the JWT `dealerId`**.

**Auth:** Bearer token required.

**Error codes:** `4032` — path dealer does not match session; otherwise returns empty array if the dealer has no task statuses.

---

## Dealer Task Templates

Per-dealer **predefined job/task catalog** (e.g. "PUC", "Insurance", "Name transfer") picked when creating a task. `templateName` is **required** and must be **unique per dealer** (but not globally). Templates always belong to a dealer.

**Auth:** All dealer task template endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

From Prisma `DealerTaskTemplate` model:

- `templateId` (UUID, PK)
- `dealerId` (UUID, **required**, FK to Dealer; cascade delete)
- `templateName` (string, **required**, max 255; unique per dealer)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### POST /api/v1/dealer-task-templates

**Permission:** `job-templates.create` (dealer app only).

Create a new dealer task template.

**Auth:** Bearer token required.

**Request body:**

| Field        | Type   | Required | Validation                          |
|--------------|--------|----------|-------------------------------------|
| dealerId     | string | No       | From JWT for normal users; **required for `ADMIN`** |
| templateName | string | Yes      | Min 1, max 255; unique per dealer   |

**Response (201):** `data` is the created dealer task template (includes `templateId`, `dealerId`, `templateName`, `createdAt`, `updatedAt`).

**Error codes:** `4090` — template name already exists for this dealer; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-task-templates

List dealer task templates **for a specific dealer** (paginated), ordered by `templateName` ascending.

**Auth:** Bearer token required.

**Query params:**

| Param    | Type   | Required | Description                                 |
|----------|--------|----------|---------------------------------------------|
| page     | number | No       | 1-based page index (default 1)             |
| limit    | number | No       | Items per page (default 10, max 100)       |
| dealerId | string | No       | From JWT when omitted; **`ADMIN` must pass `dealerId`** |

**Response (200):** `data.data` = array of task templates for the given dealer; `data.meta` = `{ total, page, limit, totalPages }`.

**Error codes:** `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-task-templates/:id

Get a single dealer task template by ID.

**Auth:** Bearer token required.

**Error codes:** `4066` — dealer task template not found; `4034` — wrong dealer.

---

### PATCH /api/v1/dealer-task-templates/:id

**Permission:** `job-templates.update` (dealer app only).

Update an existing dealer task template. Only `templateName` can be updated.

**Auth:** Bearer token required.

**Request body:**

| Field        | Type   | Required | Validation                        |
|--------------|--------|----------|-----------------------------------|
| templateName | string | Yes      | Min 1, max 255; unique per dealer |

**Response (200):** `data` is the updated dealer task template.

**Error codes:** `4066` — dealer task template not found; `4090` — template name already exists for this dealer; `4034` — wrong dealer.

---

### DELETE /api/v1/dealer-task-templates/:id

**Permission:** `job-templates.delete` (dealer app only).

Delete a dealer task template by ID.

**Auth:** Bearer token required.

**Response (200):** `data` is `{}`.

**Error codes:** `4066` — dealer task template not found; `4034` — wrong dealer.

---

## Dealer Tags

Per-dealer **Finder-style tag master** (coloured labels). A `VehicleProcess` can carry **multiple** tags via the `ProcessTag` join. `tagName` is **required** and must be **unique per dealer** (`@@unique([dealerId, tagName])`). `colour` is an optional swatch.

**Auth:** All dealer tag endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`. Scope is **agent-aware** — dealers use their own token dealer; agents/super-admin pass an explicit `dealerId` (query on GET, body on POST) for a dealer they manage.

### Model

From Prisma `DealerTag` model:

- `tagId` (UUID, PK)
- `dealerId` (UUID, **required**, FK to Dealer; cascade delete)
- `tagName` (string, **required**, max 255; unique per dealer)
- `colour` (string, optional, max 50)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### GET /api/v1/dealer-tags

List the resolved dealer's tags, ordered by `tagName` ascending. Returns a plain array (not paginated).

**Auth:** Bearer token required.

**Query params:**

| Param    | Type   | Required | Description                                                        |
|----------|--------|----------|--------------------------------------------------------------------|
| dealerId | string | No       | From JWT for a dealer; **agents/super-admin pass a managed dealer** |

**Response (200):** `data` = array of tags (`tagId`, `dealerId`, `tagName`, `colour`, `createdAt`, `updatedAt`).

**Error codes:** `4032` — dealerId does not match your session; `4033` — account not linked to a dealer/agent; `4039` — agent does not manage this dealer; `4226` — dealerId required for this role.

---

### POST /api/v1/dealer-tags

**Permission:** `tags.create` (dealer) · `dealers.manage-tags` (agent).

Create a new tag for the resolved dealer.

**Auth:** Bearer token required.

**Request body:**

| Field    | Type   | Required | Validation                                              |
|----------|--------|----------|--------------------------------------------------------|
| dealerId | string | No       | From JWT for a dealer; **agents/super-admin must pass a managed dealer** |
| tagName  | string | Yes      | Trimmed, min 1, max 255; unique per dealer             |
| colour   | string | No       | Trimmed, max 50                                        |

**Response (201):** `data` is the created tag.

**Error codes:** `4090` — duplicate `tagName` for this dealer (Prisma P2002); `4032`/`4033`/`4039`/`4226` — dealer scope.

---

### PATCH /api/v1/dealer-tags/:id

**Permission:** `tags.update` (dealer) · `dealers.manage-tags` (agent).

Update a tag's `tagName` and/or `colour`. The tag is loaded first and its `dealerId` is checked against the caller's managed dealer.

**Auth:** Bearer token required.

**Request body:**

| Field   | Type   | Required | Validation                                  |
|---------|--------|----------|---------------------------------------------|
| tagName | string | No       | Trimmed, min 1, max 255; unique per dealer  |
| colour  | string | No       | Trimmed, max 50                             |

**Response (200):** `data` is the updated tag.

**Error codes:** `4069` — dealer tag not found; `4090` — duplicate `tagName` for this dealer; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### DELETE /api/v1/dealer-tags/:id

**Permission:** `tags.delete` (dealer) · `dealers.manage-tags` (agent).

Delete a tag by ID. Its `ProcessTag` join rows cascade automatically. The tag is loaded first and its `dealerId` is checked against the caller's managed dealer.

**Auth:** Bearer token required.

**Response (200):** `data` is `{}`.

**Error codes:** `4069` — dealer tag not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

## Dealer References

Dealer references store contact/reference information per dealer. `referenceName` and `referenceNumber` are **required** and must be **unique per dealer** (but not globally).

**Auth:** All dealer reference endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

From Prisma `DealerReference` model:

- `referenceId` (UUID, PK)
- `dealerId` (UUID, optional FK to Dealer; this API requires a dealerId)
- `referenceName` (string, **required**, max 255; unique per dealer)
- `referenceNumber` (string, **required**, max 20; unique per dealer)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### POST /api/v1/dealer-references

**Permission:** any of `references.create`, `vehicles.update` (the vehicle page adds a reference inline).

Create a new dealer reference.

**Auth:** Bearer token required.

**Request body:**

| Field          | Type   | Required | Validation                          |
|----------------|--------|----------|-------------------------------------|
| dealerId       | string | No       | From JWT for normal users; **required for `ADMIN`** |
| referenceName  | string | Yes      | Min 1, max 255; unique per dealer   |
| referenceNumber| string | Yes      | Min 1, max 20; unique per dealer    |

**Response (201):** `data` is the created dealer reference (includes `referenceId`, timestamps).

**Error codes:** `4098` — reference name already exists for this dealer; `4099` — reference number already exists for this dealer; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-references

List dealer references **for a specific dealer** (paginated).

**Auth:** Bearer token required.

**Query params:**

| Param    | Type   | Required | Description                                 |
|----------|--------|----------|---------------------------------------------|
| page     | number | No       | 1-based page index (default 1)             |
| limit    | number | No       | Items per page (default 10, max 100)       |
| dealerId | string | No       | From JWT when omitted; **`ADMIN` must pass `dealerId`** |

**Response (200):** `data.data` = array of references for the given dealer; `data.meta` = `{ total, page, limit, totalPages }`.

**Error codes:** `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-references/ddl

List all dealer references for a dealer **without pagination** (dropdown / select). Sorted by `referenceName` ascending.

**Auth:** Bearer token required.

**Query params:**

| Param    | Type   | Required | Description                                 |
|----------|--------|----------|---------------------------------------------|
| dealerId | string | No       | From JWT when omitted; **`ADMIN` must pass `dealerId`** |

**Response (200):** `data` is an array of:

```json
[
  {
    "referenceId": "uuid",
    "referenceName": "John Doe",
    "referenceNumber": "+911234567890"
  }
]
```

**Error codes:** `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-references/:id

Get a single dealer reference by ID.

**Auth:** Bearer token required.

**Error codes:** `4046` — dealer reference not found; `4034` — wrong dealer.

---

### PATCH /api/v1/dealer-references/:id

**Permission:** `references.update` (dealer app only).

Update an existing dealer reference. Only `referenceName` and `referenceNumber` can be updated.

**Auth:** Bearer token required.

**Error codes:** `4046` — dealer reference not found; `4098` — reference name already exists for this dealer; `4099` — reference number already exists for this dealer; `4034`.

---

### DELETE /api/v1/dealer-references/:id

**Permission:** `references.delete` (dealer app only).

Delete a dealer reference by ID.

**Auth:** Bearer token required.

**Error codes:** `4046` — dealer reference not found; `4034`.

---

## Vehicles

Vehicle master data. Each vehicle is uniquely identified by its `vehicleId`. **registrationNumber** is required and unique. **chassisNumber** and **engineNumber** are unique **when not null** (multiple vehicles may omit them). Other detail fields may be omitted (`null`).

**Auth:** All vehicle endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

From Prisma `Vehicle` model:

- `vehicleId` (UUID, PK)
- `registrationNumber` (string, **required**, max 50; **unique**)
- `chassisNumber` (string **or null**, max 100; **unique** when set)
- `engineNumber` (string **or null**, max 100; **unique** when set)
- `vehicleType` (string **or null**, max 50)
- `make` (string **or null**, max 100)
- `model` (string **or null**, max 100)
- `registrationDate` (date **or null**; stored as `Date` in DB)
- `manufactureMonth` (int **or null**, 1–12 when set)
- `manufactureYear` (int **or null** when set)
- `createdAt` / `updatedAt` (timestamps, managed by DB)

---

### POST /api/v1/vehicles

**Permission:** `vehicles.create`.

Create a new vehicle.

**Auth:** Bearer token required.

**Request body:**

| Field              | Type           | Required | Validation |
|--------------------|----------------|----------|------------|
| registrationNumber | string         | Yes      | Min 1, max 50; **must be unique** |
| chassisNumber      | string \| null | No       | Max 100; empty/`null` omitted; **must be unique** if set |
| engineNumber       | string \| null | No       | Max 100; empty/`null` omitted; **must be unique** if set |
| vehicleType        | string \| null | No       | Max 50; empty/`null` → `null` |
| make               | string \| null | No       | Max 100 |
| model              | string \| null | No       | Max 100 |
| registrationDate   | string \| null | No       | Date string (e.g. `2026-03-15`) or `null` |
| manufactureMonth   | number \| null | No       | Integer 1–12 or `null` |
| manufactureYear    | number \| null | No       | Integer 1900–3000 or `null` |

**Response (201):** `data` is the created vehicle (includes `vehicleId`, timestamps).

**Error codes:** `4100` — registration number already exists; `4101` — chassis number already exists; `4102` — engine number already exists.

---

### GET /api/v1/vehicles

List vehicles (paginated).

**Auth:** Bearer token required.

**Query params:**

| Param | Type   | Required | Description                      |
|-------|--------|----------|----------------------------------|
| page  | number | No       | 1-based page index (default 1)  |
| limit | number | No       | Items per page (default 10, max 100) |

**Response (200):** `data.data` = array of vehicles; `data.meta` = `{ total, page, limit, totalPages }`.

---

### GET /api/v1/vehicles/history

**Permission:** any of `vehicle-history.view`, `vehicles.view`.

Per-vehicle **buy/sell history** for the caller's own dealership, plus an anonymized cross-dealer "changed hands" signal. Resolves the vehicle by (normalized) registration number and requires the caller to have handled it (**≥1 own process**), else **404** — so this is **not** a cross-dealer existence oracle.

**Auth:** Bearer token required. **Dealer-scoped:** the dealer is taken from the JWT `dealerId`. Super-admin / agent tokens (no `dealerId`) get **403 `4033`**.

> Registered **before** `/:id` so `history` is not captured as a vehicle id.

**Query params:**

| Param              | Type   | Required | Description                                                                            |
|--------------------|--------|----------|----------------------------------------------------------------------------------------|
| registrationNumber | string | Yes      | Reg number (1–50 chars). Normalized server-side (uppercased, spaces/hyphens stripped). |

**Response (200):** `data` =
- `vehicle` — non-sensitive spec header: `vehicleId`, `registrationNumber`, `make`, `model`, `chassisNumber`, `engineNumber`, `manufactureYear`.
- `events[]` — the caller's **OWN** timeline (full detail), ordered by process date ascending (nulls last), then `BUY` before `SELL`. Each: `{ kind: 'BUY' | 'SELL', date, counterpartyName, counterpartyMobile, counterpartyAddress, amount, currency, processId, referenceName }`. A **BUY** is emitted when the process has a SELLER (amount = `purchasePrice`, or `null` = "not recorded"); a **SELL** when it has a BUYER (amount = `salePrice`, or `null`). Two events can share a `processId` (a process with both a seller and buyer). `referenceName` is the referrer for that side of the deal — a **BUY** carries the process's `SELL`-type reference, a **SELL** carries its `BUY`-type reference — and is `null` for a direct deal (shown as "Self" in the UI).
- `summary` — own data only: `{ processCount, grossMarginTotal, expenseTotal, netProfitTotal, currency }`. `grossMarginTotal` sums `salePrice − purchasePrice` over processes where **both** prices exist (Decimal math, no float drift), else `null`. `expenseTotal` sums all of the caller's `ProcessExpense` amounts for the vehicle (`0` if none). `netProfitTotal` = `grossMarginTotal − expenseTotal`, or `null` when there is no gross margin.
- **Money switches** (see [Money figures](#money-figures-field-switches)): without `vehicles.show-profit`, `grossMarginTotal`, `expenseTotal` **and** `netProfitTotal` are all `null` (so `expenseTotal` can be `null`). A BUY event's `amount` is `null` without `vehicles.show-purchase-price`, a SELL event's without `vehicles.show-sale-price`.
- `market` — **anonymized, across all dealers**: `{ changedHands, dealersInvolved }`. Coarse, non-attributable counts **only** — no price, no customer PII, no dealer identity, and **no transaction dates** (a cross-dealer year range was intentionally omitted, since `min/max processDate` over all dealers would leak a competitor's transaction timing to a caller who handled the vehicle).

**Visibility contract:** a dealer sees their **own** prices/customers/dates in full; the platform-wide signal is redacted to how many times the vehicle changed hands, how many dealerships were involved, and a year range.

```json
{
  "statusCode": 200,
  "message": "Vehicle history retrieved",
  "data": {
    "vehicle": { "vehicleId": "…", "registrationNumber": "GJ03BR9195", "make": "Maruti", "model": "Swift", "chassisNumber": null, "engineNumber": null, "manufactureYear": 2019 },
    "events": [
      { "kind": "BUY",  "date": "2026-06-28T15:07:00.413Z", "counterpartyName": "Old Owner", "counterpartyMobile": "9111111111", "counterpartyAddress": null, "amount": 50000, "currency": "INR", "processId": "…", "referenceName": "Ramesh Broker" },
      { "kind": "SELL", "date": "2026-06-28T15:07:00.413Z", "counterpartyName": "New Buyer", "counterpartyMobile": "9222222222", "counterpartyAddress": null, "amount": 65000, "currency": "INR", "processId": "…", "referenceName": null }
    ],
    "summary": { "processCount": 2, "grossMarginTotal": 15000, "expenseTotal": 5000.5, "netProfitTotal": 9999.5, "currency": "INR" },
    "market": { "changedHands": 2, "dealersInvolved": 1 }
  }
}
```

**Error codes:** `4047` — vehicle not found, or not handled by your dealership; `4033` — your account is not linked to a dealer.

---

### GET /api/v1/vehicles/:id

Get a single vehicle by ID.

**Auth:** Bearer token required.

**Error codes:** `4047` — vehicle not found.

---

### PATCH /api/v1/vehicles/:id

**Permission:** `vehicles.update`.

Update an existing vehicle. Same body fields as create (nullable fields may be `null`). Uniqueness rules for `registrationNumber` and non-null `chassisNumber` / `engineNumber` are enforced as in create.

**Auth:** Bearer token required.

**Error codes:** `4047` — vehicle not found; `4100` — registration number already exists; `4101` — chassis number already exists; `4102` — engine number already exists.

---

### DELETE /api/v1/vehicles/:id

**Permission:** `vehicles.delete`.

Delete a vehicle by ID.

**Auth:** Bearer token required.

**Error codes:** `4047` — vehicle not found.

---

## States

Master data for Indian states (or any state list). `stateName` is **unique**.

**Auth:** All state endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

- `stateId` (UUID, PK)
- `stateName` (string, **required**, max 255; **unique**)
- `creationDate` / `modificationDate` (timestamps, managed by DB)

---

### POST /api/v1/states

Create a state.

**Auth:** Bearer token required.

**Request body:** `{ "stateName": "Maharashtra" }`

**Response (201):** created state.

**Error codes:** `4103` — state name already exists.

---

### GET /api/v1/states

List states (paginated).

**Auth:** Bearer token required.

**Query params:** `page`, `limit` (optional).

---

### GET /api/v1/states/ddl

List all states for dropdown (no pagination). Sorted by `stateName` ascending.

**Auth:** Bearer token required.

**Response (200):** `data` is an array of:

```json
[
  { "stateId": "uuid", "stateName": "Maharashtra" }
]
```

---

### GET /api/v1/states/:id

Get a state by ID.

**Auth:** Bearer token required.

**Error codes:** `4048` — state not found.

---

### PATCH /api/v1/states/:id

Update a state.

**Auth:** Bearer token required.

**Error codes:** `4048` — state not found; `4103` — state name already exists.

---

### DELETE /api/v1/states/:id

Delete a state by ID. (Deletes its cities due to cascade.)

**Auth:** Bearer token required.

**Error codes:** `4048` — state not found.

---

## Cities

Master data for cities. `cityName` is **unique per state** (not global).

**Auth:** All city endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Model

- `cityId` (UUID, PK)
- `stateId` (UUID, **required**, FK to State; cascade delete)
- `cityName` (string, **required**, max 255; **unique per state**)
- `creationDate` / `modificationDate` (timestamps, managed by DB)

---

### POST /api/v1/cities

Create a city for a state.

**Auth:** Bearer token required.

**Request body:** `{ "stateId": "<uuid>", "cityName": "Mumbai" }`

**Error codes:** `4048` — state not found; `4104` — city name already exists for this state.

---

### GET /api/v1/cities

List cities (paginated). Optionally filter by state.

**Auth:** Bearer token required.

**Query params:** `page`, `limit` (optional), `stateId` (optional UUID).

---

### GET /api/v1/cities/ddl/:stateId

List all cities for dropdown for a specific state (no pagination). Sorted by `cityName` ascending.

**Auth:** Bearer token required.

**Path params:** `stateId` (UUID).

**Response (200):** `data` is an array of:

```json
[
  { "cityId": "uuid", "stateId": "uuid", "cityName": "Mumbai" }
]
```

**Error codes:** `4048` — state not found.

---

### GET /api/v1/cities/:id

Get a city by ID.

**Auth:** Bearer token required.

**Error codes:** `4049` — city not found.

---

## Vehicle Processes

Vehicle processes store a process record (vehicle + dealer + date) and its associated persons (buyer/seller) in one workflow.

**Auth:** All vehicle process endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

**Managed-dealer scope (dealer *or* agent):** these endpoints (and the process children — `/persons`, `/process-tasks`, `/process-expenses`, `/process-upload-photos`) resolve the target dealer via the unified **managed-dealer** scope:
- **Dealer** caller → their own token `dealerId` (an explicit `dealerId` must match, else `4032`).
- **Agent** caller → must pass an explicit `dealerId` (body on writes, `?dealerId=` on reads) they **manage**: a placeholder they own, or a real dealer with an ACTIVE `DealerAgent` grant. Not managed → `4039`. Creating/starting a process for an **owned placeholder** additionally requires the agent's **own subscription** (`Agent.isSubscribe`), else `4020` (402); a **granted real dealer** is covered by the dealer's subscription (no agent-subscription needed).
- **Super-admin** → optional `?dealerId=` to narrow; sees all otherwise.

**Money in responses:** every process returned by these endpoints goes through the caller's money switches (see [Money figures](#money-figures-field-switches)). Without `vehicles.show-purchase-price`, `purchasePrice` and `purchasePendingNote` are `null`; without `vehicles.show-sale-price`, `salePrice`, `financeLoanAmount`, `salePaymentMode`, `saleDueDate`, `financeBankId` and every person's `cancelledSalePrice` are `null`. An agent never sees a real dealer's money (only its own placeholder dealers follow its switches). On writes, a price the caller may not see is ignored: create/start do not store it, and `PATCH /:id` keeps the stored value.

### Model (simplified)

- `processId` (UUID, PK)
- `vehicleId` (UUID, required by API)
- `dealerId` (UUID, required by API)
- `processDate` (timestamp, required by API)
- `persons[]` (array of persons created for this process)

Person rules:

- `address` can be `null`
- All other person fields are required: `personName`, `mobileNumber`, `personType`

---

### POST /api/v1/vehicle-processes/start

**Permission:** `vehicles.create`.

Starts a workflow: **upserts** a **Vehicle** by `registrationNumber`, then creates a **VehicleProcess** for the dealer in the JWT.

**Vehicle upsert**

- If no row exists for `registrationNumber`, a new vehicle is created (same uniqueness rules as `POST /vehicles` for chassis/engine when provided).
- If a row exists and any compared field differs (`chassisNumber`, `engineNumber`, `vehicleType`, `make`, `model`, `registrationDate`, `manufactureMonth`, `manufactureYear`), the vehicle is updated (same rules as `PATCH /vehicles/:id`).
- If a row exists and all compared fields match, the vehicle row is left unchanged.

**Process**

- `dealerId` is taken from the access token. Optional **`dealerId` in the JSON body** is required for **`ADMIN`** (same pattern as other dealer-scoped routes); non-admin users must not send a conflicting `dealerId`.
- **`persons`** (optional): omit the field, send `[]`, or omit entries to create **no** `Person` rows. If you send one or more person objects (same shape as **`POST /api/v1/vehicle-processes`** — `personName`, `mobileNumber`, `personType` `SELLER` | `BUYER`, optional `address`), they are created with the process in one transaction. **At most one SELLER and one BUYER** per process.
- **Prices** (optional): `purchasePrice` (what the dealer paid the SELLER) and `salePrice` (what the BUYER paid) — non-negative, ≤2 decimals, stored `Decimal(14,2)`; plus `priceCurrency` (default `INR`). Prices are **independent** of the persons — either may be recorded whether or not a seller/buyer person is present. They live on the dealer-scoped process (private per dealer) and feed **`GET /vehicles/history`**.
- **`uploadPhotos`** (optional): omit or `[]` to skip. Each item: `{ category, imageName }` (same fields as **`POST /api/v1/process-upload-photos`**, without `processId` — assigned automatically).
- **`processReferences`** (optional): omit or `[]` to skip. Each item: `{ referenceId, referenceType }` where `referenceType` is `BUY` (buyer reference) or `SELL` (seller reference). `referenceId` must exist in **`dealer_references`** and belong to the dealer when scoped. At most one row per `referenceType` per request.
- **`status`** (optional): the process's initial fixed lifecycle status — one of `SOLD` / `COMPLETE` / `SCRAP`, or omit/`null` for **OPEN** (default). When a terminal status is chosen at creation, the "at most one open process per vehicle per dealer" invariant does **not** apply, so `4113` is never raised for a non-OPEN create.
- **`dealNumber`** (optional): a human-facing deal/reference number (free-text, trimmed, ≤100 chars). Omit, `null`, or blank to leave it unset.
- **`purchaseDate`** (optional): the day the dealer bought the vehicle, `YYYY-MM-DD` (stored as a `DATE`). Not the created date — `processDate` / `createdAt` stay automatic.
- **`saleDate`** (optional): the day the vehicle was sold, `YYYY-MM-DD`. It is saved as the process's **`soldDate`**, so it needs `status` `SOLD` or `COMPLETE` (else `422`/`4220` on `saleDate`). Without it, a `SOLD` create stamps `soldDate` with `processDate` as before.
- `processDate` defaults to **now** if omitted; otherwise send an ISO-8601 string.

**Auth:** Bearer token required.

**Request body:** Same fields as **`POST /api/v1/vehicles`** (`registrationNumber` required; other vehicle fields optional/nullable), plus optional `processDate` (ISO string), plus optional **`dealerId`** (required for **`ADMIN`**), plus optional **`persons`**, **`uploadPhotos`**, **`processReferences`** (arrays, may be empty), plus optional **`status`** (`SOLD` | `COMPLETE` | `SCRAP` | `null`, default `null` = OPEN), **`dealNumber`** (string, ≤100), **`purchaseDate`** and **`saleDate`** (`YYYY-MM-DD`).

**Example:**

```json
{
  "registrationNumber": "MH12AB1234",
  "vehicleType": "Car",
  "make": "Maruti",
  "model": "Swift",
  "processDate": "2026-04-05T12:00:00.000Z",
  "status": "SOLD",
  "dealNumber": "DEAL-2026-0042",
  "purchaseDate": "2026-04-01",
  "saleDate": "2026-04-05",
  "persons": [
    {
      "personName": "John Seller",
      "mobileNumber": "+919999999999",
      "personType": "SELLER"
    },
    {
      "personName": "Jane Buyer",
      "mobileNumber": "+918888888888",
      "personType": "BUYER"
    }
  ],
  "uploadPhotos": [
    { "category": "RC Front", "imageName": "rc-front.png" },
    { "category": "RC Back", "imageName": "rc-back.png" }
  ],
  "processReferences": [
    { "referenceId": "uuid-seller-ref", "referenceType": "SELL" },
    { "referenceId": "uuid-buyer-ref", "referenceType": "BUY" }
  ]
}
```

**Response (201):** `data` = `{ vehicle, process, vehicleCreated, vehicleUpdated, uploadPhotos, processReferences }` where `process` includes `persons`, `processUploadPhotos`, and `processReferences` (and carries the `status` and `dealNumber` set on it); top-level `uploadPhotos` / `processReferences` mirror the nested arrays for convenience. The new process is created with the **chosen status** (default **OPEN**, `status: null`) and the optional `dealNumber`.

**Error codes:** `4043` — dealer not found; `4057` — dealer reference not found; `4035` — reference not in dealer scope; `4100`–`4102` — vehicle uniqueness conflicts on create/update; `4032`–`4033`, `4226` — dealer scope; `4227` — invalid `processDate`; `4228` — duplicate `referenceType` in `processReferences`; **`4113`** — an **OPEN** (status-less) process already exists for this vehicle under this dealer (set its status first — at most one open process per vehicle per dealer). This fires **only for an OPEN create** (`status` omitted/`null`); a `SOLD`/`COMPLETE`/`SCRAP` create is never blocked by an existing open process. **`4114`** — a `SOLD` create must include a buyer (a `persons` entry with `personType: "BUYER"`). When created `SOLD`, `soldDate` is stamped to the chosen `processDate`.

---

### POST /api/v1/vehicle-processes

**Permission:** `vehicles.create`.

Create a vehicle process and its persons in **one request**.

**Auth:** Bearer token required.

**Request body:** `vehicleId`, `processDate`, `persons` required. **`dealerId` optional** — from JWT for normal users; **`ADMIN` must send `dealerId`**.

```json
{
  "vehicleId": "uuid",
  "processDate": "2026-03-15T10:30:00.000Z",
  "persons": [
    {
      "personName": "John Seller",
      "address": null,
      "mobileNumber": "+919999999999",
      "personType": "SELLER"
    },
    {
      "personName": "Jane Buyer",
      "address": "Somewhere, City",
      "mobileNumber": "+918888888888",
      "personType": "BUYER"
    }
  ]
}
```

**Response (201):** created process including `persons[]`. The process is created **OPEN** (`status: null`).

**Error codes:** `4047` — vehicle not found; `4043` — dealer not found; `4032`–`4033`, `4226` — dealer scope; **`4113`** — an **OPEN** (status-less) process already exists for this vehicle under this dealer (set its status first — at most one open process per vehicle per dealer).

---

### GET /api/v1/vehicle-processes

**Permission:** any of `vehicles.list`, `dashboard.view` (the dashboard reads this list too).

List vehicle processes (paginated). Each item includes `persons[]`, `vehicle`, `tags[]` (`[{ tagId, tagName, colour }]`, ordered by `tagName`), the process **`status`** (`"SOLD"` | `"COMPLETE"` | `"SCRAP"` | `null`, where `null` = OPEN), and **`starredPhotoUrl`** — the resolved public URL of the process's starred (primary/profile) vehicle photo, or `null` when none. **Soft-deleted (binned) processes are excluded** — see `GET /vehicle-processes/bin`.

**Auth:** Bearer token required.

**Query params:** `page`, `limit` (optional). Optional **`search`** — free-text filter over the vehicle's registration number (matched space/punctuation-insensitively, since numbers are stored normalized) and any linked person's name (case-insensitive). Optional **`tagId`** (uuid) — narrows the list to processes carrying that tag (server-side, so pagination totals stay correct). Optional **`status`** — one of `SOLD` | `COMPLETE` | `SCRAP` | `OPEN`; `OPEN` matches status-less (open) processes, a terminal value matches that status exactly. Optional **`dateFrom`** / **`dateTo`** (ISO 8601 datetimes) — inclusive `processDate` range (used by the dashboard date-range picker); either bound may be given alone. `search`, `tagId`, `status`, and the date range are AND-ed. Agents pass `dealerId` (a dealer they manage) to scope the list.

---

### GET /api/v1/vehicle-processes/agent-board

**Permission:** any of `agent-board.view`, `vehicles.list`, `assignments.list`.

The **caller agent's own** (agent-created) processes for the agent board — every process on a placeholder dealer the agent owns, each carrying its **agent-kanban status**, vehicle registration, source dealer summary, and tags. Non-agent callers receive an empty list. Pairs with `GET /process-assignments/agent` (dealer-assigned work) to build the unified agent board.

**Auth:** Bearer token required (agent).

**Response (200):** `data` is an array of:

```json
{
  "processId": "uuid",
  "agentStatusId": "uuid | null",
  "agentStatus": { "statusId": "uuid", "statusName": "To-Do", "colour": "#2563EB" },
  "vehicle": { "registrationNumber": "MH12AB1234" },
  "dealer": { "dealerId": "uuid", "firmName": "Placeholder Motors" },
  "tags": [{ "tagId": "uuid", "tagName": "Urgent", "colour": "#EF4444" }],
  "createdAt": "2026-07-26T12:00:00.000Z"
}
```

- **`agentStatus`** is `null` until a status is set; new agent-created processes default to the agent's lowest-ranked status.
- **`tags`** — the process's `DealerTag`s via the `ProcessTag` join, `[{ tagId, tagName, colour }]` ordered by `tagName` (`[]` when none).

---

### GET /api/v1/vehicle-processes/export

**Permission:** `export.export` (dealer app only); agents are refused with `4250`.

Export the caller's vehicle processes over a `processDate` range as an **Excel workbook** or **PDF**, including only the selected sections. **Streams a binary file** (an `attachment` with `Content-Disposition`) — this endpoint does **not** use the JSON `sendSuccess` envelope. Scope is resolved exactly like `GET /vehicle-processes`: a **dealer** exports their own processes; an **agent** passes `dealerId` (a dealer they manage); a **super-admin** passes `dealerId` (required) or omits it for all.

**Auth:** Bearer token required.

**Query params:**

| Param | Type | Notes |
|-------|------|-------|
| `format` | `"excel"` \| `"pdf"` | **Required.** |
| `dateFrom` | ISO datetime | Inclusive lower bound on the date field. Optional. |
| `dateTo` | ISO datetime | Inclusive upper bound on the date field. Optional. |
| `dateField` | `"processDate"` \| `"soldDate"` | Which date column the range filters on (default `processDate`). `soldDate` naturally excludes never-sold processes. |
| `statuses` | string | Comma-separated lifecycle statuses to include: `OPEN,SOLD,COMPLETE,SCRAP` (`OPEN` = status-less). Unknown tokens ignored; **empty/absent or all four = every status**. Multi-select is OR-ed. |
| `sections` | string | Comma-separated subset of `vehicle,persons,deal,amount,documents,vehicleImages`. Unknown tokens are ignored; **empty/absent = all sections**. |
| `dealerId` | uuid | Managed-dealer passthrough (agent/super-admin); ignored for a dealer caller. |

- **Default range:** when **both** `dateFrom` and `dateTo` are omitted, the **current month** is exported.
- **Firm letterhead:** the caller dealer's firm name, address (`Address, City, State - Pincode`) and mobile appear at the TOP of both the PDF and each Excel sheet; the PDF additionally repeats `firm · mobile` (left) + `Page N` (right) in the footer of every page (Excel carries the same as a print footer). All firm fields are blank for a super-admin all-dealers export.
- **Sections → content:** `vehicle` (reg no, make/model, mfg, reg date, chassis, engine, type); `persons` (active seller & buyer name + mobile); `deal` (deal number, status, process/sold dates, seller/buyer references); `amount` (purchase, sale, Σ expenses, computed profit); `documents` (DOCUMENT-kind images, embedded); `vehicleImages` (VEHICLE-kind photos, embedded). A leading **Reg No** column is always present.
- **Money switches:** in the `amount` section each figure needs its switch — Purchase `vehicles.show-purchase-price`, Sale `vehicles.show-sale-price`, Expenses `vehicle-expenses.view`, Profit `vehicles.show-profit`. A hidden figure is left out: its Excel column is dropped and its PDF field is empty (not drawn). Hidden sale terms are removed from the record too.
- **Excel:** a SINGLE `Vehicle Processes` sheet, **one row per process** — all selected scalar details as columns (incl. seller/buyer addresses), plus `Documents` / `Vehicle Photos` column groups with each image embedded in its own column (side by side) in that row. Firm letterhead on top, frozen header, zebra rows.
- **PDF:** portrait A4. Firm letterhead on page 1, then one card per process: header (registration, make | model, status), the selected detail groups, and its documents and photos together. A process is kept in one piece — if it does not fit in what is left of a page it starts on a new page. Only a process taller than a whole page runs over; its overflow page is labelled `<registration> — continued`. Photo captions are a single line (cut with an ellipsis).
- Stored images are WebP and are transcoded to JPEG (via `sharp`) for embedding; PDFs and unreadable files are skipped. At most **500** processes are exported; response headers `X-Export-Count` and `X-Export-Truncated` report the count and whether the range exceeded the cap.

**Response (200):** the file bytes. Headers: `Content-Type` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` or `application/pdf`), `Content-Disposition: attachment; filename="vehicle-processes_YYYYMMDD.{xlsx|pdf}"`, `Content-Length`, `X-Export-Count`, `X-Export-Truncated`.

**Error codes:** `4220` — invalid query (e.g. missing/invalid `format`); `4032`/`4033`/`4039`/`4226` — dealer-scope resolution failures (same as the list endpoint).

---

### GET /api/v1/vehicle-processes/:id

**Permission:** `vehicles.view`.

Get a vehicle process by ID (includes `persons[]`).

**Auth:** Bearer token required.

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer.

---

### GET /api/v1/vehicle-processes/:id/details

**Permission:** `vehicles.view`.

Returns **vehicle**, **owner** (seller), **buyer**, **references**, and **photos with URLs** in one response for a given `processId`.

**Auth:** Bearer token required.

**Path:** `id` = `processId`.

**Response (200):** `data` shape:

```json
{
  "processId": "uuid",
  "vehicleId": "uuid",
  "dealerId": "uuid",
  "agentStatusId": "uuid | null",
  "status": "SOLD | COMPLETE | SCRAP | null",
  "dealNumber": "DEAL-2026-0042 | null",
  "soldDate": "2026-10-04T12:00:00.000Z | null",
  "purchaseDate": "2026-10-01 | null",
  "buyerChangedAt": "2026-10-04T12:00:00.000Z | null",
  "trackingNumber": "IND123456789 | null",
  "receipt": {
    "imageName": "MH12AB1234_<processId>/<uuid>.pdf",
    "photoUrl": "http://localhost:4002/uploads/MH12AB1234_<processId>/<uuid>.pdf",
    "uploadedAt": "2026-07-28T12:00:00.000Z"
  },
  "processDate": "2026-04-05T12:00:00.000Z",
  "vehicle": {
    "vehicleId": "uuid",
    "registrationNumber": "MH12AB1234",
    "chassisNumber": null,
    "engineNumber": null,
    "vehicleType": "Car",
    "make": "Maruti",
    "model": "Swift",
    "registrationDate": "2020-01-15T00:00:00.000Z",
    "manufactureMonth": 6,
    "manufactureYear": 2019
  },
  "owner": {
    "personId": "uuid",
    "personName": "John Seller",
    "address": null,
    "mobileNumber": "+919999999999",
    "alternateMobile": "9888888888 | null"
  },
  "buyer": {
    "personId": "uuid",
    "personName": "Jane Buyer",
    "address": "City",
    "mobileNumber": "+918888888888"
  },
  "references": {
    "seller": {
      "processReferenceId": "uuid",
      "referenceId": "uuid",
      "referenceName": "Agent A",
      "referenceNumber": "+911111111111",
      "referenceType": "SELL"
    },
    "buyer": {
      "processReferenceId": "uuid",
      "referenceId": "uuid",
      "referenceName": "Agent B",
      "referenceNumber": "+912222222222",
      "referenceType": "BUY"
    }
  },
  "photos": [
    {
      "processUploadPhotoId": "uuid",
      "processUploadImageId": null,
      "category": "RC Front",
      "imageName": "abc-uuid.png",
      "photoUrl": "http://localhost:4002/uploads/abc-uuid.png",
      "kind": "DOCUMENT",
      "isStarred": false
    }
  ],
  "vehiclePhotos": [
    {
      "processUploadPhotoId": "uuid",
      "processUploadImageId": null,
      "category": "Vehicle Photo",
      "imageName": "MH12AB1234_<processId>/veh-uuid.jpg",
      "photoUrl": "http://localhost:4002/uploads/MH12AB1234_<processId>/veh-uuid.jpg",
      "kind": "VEHICLE",
      "isStarred": true
    }
  ],
  "tags": [
    { "tagId": "uuid", "tagName": "Urgent", "colour": "#EF4444" }
  ]
}
```

- **`status`** — the process's fixed lifecycle status: `SOLD` / `COMPLETE` / `SCRAP`, or `null` (OPEN, unset).
- **`dealNumber`** — the optional human-facing deal/reference number captured at creation, or `null`.
- **`soldDate`** — timestamp the process was first marked `SOLD` (preserved through a later `COMPLETE`), or `null` until sold. The dealer UI shows it as the **sale date**; it can be chosen at creation (`saleDate`) or in `PUT /process-payments/deal`.
- **`purchaseDate`** — the day the dealer bought the vehicle (`YYYY-MM-DD`), or `null` when not recorded. (`GET /vehicle-processes/:id` returns it too, as a `DATE` at UTC midnight, e.g. `2026-10-01T00:00:00.000Z`.)
- **`buyerChangedAt`** — timestamp the active buyer was last replaced via change-buyer, or `null` if never changed.
- **`purchasePrice`** / **`salePrice`** / **`priceCurrency`** — the agreed prices (not shown in the example). `purchasePrice` is `null` without `vehicles.show-purchase-price`, `salePrice` without `vehicles.show-sale-price` (see [Money figures](#money-figures-field-switches)).
- **`createdAt`** — when the process row was created (used by the client to detect creation-time seller/buyer for the party-date display). The persons list (`GET /persons`) likewise now returns each person's `createdAt`.
- **`owner`** — first `SELLER` person on the process, or `null`.
- **`buyer`** — first `BUYER` person, or `null`.
- **`references.seller` / `references.buyer`** — linked `dealer_references` by `referenceType` `SELL` / `BUY`, or `null`.
- **`photos`** — document photos: `DOCUMENT`-kind rows from `process_upload_photo` (cancelled-buyer IDs excluded) **plus** all legacy `process_upload_image` rows (always `kind: "DOCUMENT"`). `photoUrl` is built from stored file keys using the request host (same rules as upload `publicUrl`); full URLs stored in DB are returned unchanged. Fields are backward-compatible with older clients; `kind` is additive.
- **`vehiclePhotos`** — `VEHICLE`-kind rows from `process_upload_photo` only, oldest first, capped at 5 per process (see `POST /process-upload-photos`). Same item shape as `photos`. Each carries **`isStarred`** — exactly one is `true` when the process has any vehicle photo (the primary/profile photo). Document rows in `photos` are always `isStarred: false`.
- **`tags`** — the process's `DealerTag`s via the `ProcessTag` join, ordered by `tagName` (`[]` when none).

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer.

---

### PATCH /api/v1/vehicle-processes/:id

**Permission:** `vehicles.update`.

Update a vehicle process in **one request**. **`dealerId` in body** follows the same JWT / `ADMIN` rules as POST.

> **`persons` is optional.** Person management (add/edit/delete, and change-buyer) lives in the [`/persons`](#persons) endpoints. **Omit `persons`** for a price-only update and the process's persons are left untouched — including any `CANCELLED` buyers kept for history. When `persons` **is** provided it is a full replace (must be non-empty; the same single-seller/single-buyer invariant as `start` applies — **422 `4220`**). ⚠️ Do **not** re-send `persons` just to change other fields: a `CANCELLED` buyer re-sent alongside the active one trips the one-buyer rule.

> **Prices are carried forward, not persons.** Any omitted `purchasePrice` / `salePrice` is still set to `null`, so a price-only update must re-send the prices to preserve them (prices are independent of persons).

**Auth:** Bearer token required.

**Error codes:** `4050` — vehicle process not found; `4047` — vehicle not found; `4043` — dealer not found; `4034`; `4032`–`4033`, `4226`; `4220` — price/person invariant violation.

---

### PATCH /api/v1/vehicle-processes/:id/agent-status

**Permission:** any of `vehicles.change-status`, `agent-board.move`.

Move an **agent-created** process into one of the owning agent's kanban columns on the agent board. Updates `agentStatusId` only. Authorized via managed-dealer scope (the process must be on a placeholder the caller manages) and the target status must belong to that placeholder's owner agent.

**Auth:** Bearer token required (agent / super-admin).

**Path:** `id` = `processId`.

**Body:**

```json
{ "agentStatusId": "uuid" }
```

**Response (200):** the updated process (`persons[]` included).

**Error codes:** `4050` — process not found; `4034`/`4039`/`4033` — not authorized for the dealer; `4226` — process not linked to a dealer; `4234` — process has no agent board, or the status is not the agent's; `4220` — invalid body.

---

### PATCH /api/v1/vehicle-processes/:id/receipt

**Permission:** `rto-receipt.update` (agent app only).

The **agent working the process** uploads (or replaces) the **RTO receipt** — a PDF or image the RTO issues for the process. **Agent-only** (the assigned/managing agent, or super-admin); the **dealer can only download** it (it appears as `receipt` in the process details). The file is first uploaded flat via `POST /upload/generate` + `PUT`, then attached here (the server moves it into the process's folder).

**Auth:** Bearer (agent working the process, or super-admin).

**Body:** `{ "imageName": "<flat upload fileKey>" }`

**Response (200):** the updated process.

**Error codes:** `4050` — process not found; `4063` — not the agent working this process; `4220` — invalid body.

---

### DELETE /api/v1/vehicle-processes/:id/receipt

**Permission:** `rto-receipt.update` (agent app only).

Removes the RTO receipt (the stored file is left on disk). Agent-only (+ super-admin).

**Error codes:** `4050`; `4063`.

---

### PATCH /api/v1/vehicle-processes/:id/tracking

**Permission:** `rto-receipt.update` (agent app only).

The agent sets (or clears) the **RC-book post/courier tracking number** after dispatch — a single optional text field. Agent-only (+ super-admin); the dealer reads it (as `trackingNumber` in the details) to track the RC book. A blank value clears it.

**Auth:** Bearer (agent working the process, or super-admin).

**Body:** `{ "trackingNumber": "IND123456789" }` (blank/empty clears it)

**Response (200):** the updated process.

**Error codes:** `4050` — process not found; `4063` — not the agent working this process; `4220` — invalid body.

---

### PATCH /api/v1/vehicle-processes/:id/status

**Permission:** `vehicles.change-status`.

Set or clear a process's **fixed lifecycle status** (`SOLD` / `COMPLETE` / `SCRAP`, or `null` = OPEN). The caller must manage the process's dealer (agent-aware scope). Setting a terminal value is always allowed **except `SOLD`, which requires an active `BUYER` person** on the process (else `4114`). The first time a process becomes `SOLD`, its **`soldDate`** is stamped (preserved through a later `COMPLETE`, but **cleared** when reopened to OPEN or set to `SCRAP`). Sending `null` **reopens** the process and is rejected when **another** OPEN process already exists for the same vehicle under the same dealer (the "at most one open process per vehicle per dealer" invariant). It is also rejected with **`4117`** while the process has an **active buyer** — revoke the buyer with `POST /persons/revoke-buyer`, which reopens the process.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Request body:**

| Field    | Type              | Required | Validation                                                       |
|----------|-------------------|----------|------------------------------------------------------------------|
| dealerId | string            | No       | Optional for agents/super-admin; must match the process's dealer |
| status   | string \| null    | Yes      | One of `SOLD` / `COMPLETE` / `SCRAP`, or `null` to reopen (OPEN) |

```json
{ "status": "SOLD" }
```

**Response (200):** the updated process (`persons[]` included), reflecting the new `status`.

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer; `4033` — account not linked to a dealer/agent; **`4113`** — cannot reopen: another OPEN process already exists for this vehicle under this dealer; **`4114`** — cannot mark `SOLD`: the process has no active buyer (add one first); `4220` — invalid body.

---

### PATCH /api/v1/vehicle-processes/:id/sold-date

**Permission:** `vehicles.update`.

Edit the recorded **sold date** of a process that has already been marked `SOLD`. The caller must manage the process's dealer (agent-aware scope).

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Request body:**

| Field    | Type           | Required | Validation                                                        |
|----------|----------------|----------|-------------------------------------------------------------------|
| dealerId | string         | No       | Optional for agents/super-admin; must match the process's dealer  |
| soldDate | string (date)  | Yes      | ISO date or datetime string (coerced to a timestamp)              |

```json
{ "soldDate": "2026-10-01" }
```

**Response (200):** the updated process (`persons[]` included), reflecting the new `soldDate`.

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer; `4033` — account not linked to a dealer/agent; **`4115`** — the process has not been marked `SOLD` yet (nothing to edit); `4220` — invalid body.

---

### PUT /api/v1/vehicle-processes/:id/tags

**Permission:** `vehicles.manage-tags`.

Full-replace the process's tags (Finder-style labels). The caller must manage the process's dealer; **every** `tagId` must belong to that same dealer. An **empty** `tagIds` clears all tags. The set is applied atomically (delete-all then insert). Duplicate ids in the request are de-duplicated.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Request body:**

| Field    | Type     | Required | Validation                                             |
|----------|----------|----------|--------------------------------------------------------|
| dealerId | string   | No       | Optional for agents/super-admin; must match the process's dealer |
| tagIds   | string[] | Yes      | Array of tag UUIDs; may be empty to clear all tags     |

**Response (200):** `data` = the process's resulting tags, `[{ tagId, tagName, colour }]` ordered by `tagName`.

**Error codes:** `4050` — vehicle process not found; `4235` — one or more tags do not belong to this dealer; `4034` — wrong dealer; `4039` — agent does not manage this dealer; `4226` — process not linked to a dealer; `4220` — invalid body.

---


### PUT /api/v1/vehicle-processes/:id/references

**Permission:** `vehicles.update`.

Set or remove who referred the **seller** (`SELL` reference) and the **buyer** (`BUY` reference) after the process was created. Each id must be one of the process dealer's references (`/dealer-references`). Applied atomically.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Body:** `sellerReferenceId?` (UUID or `null`), `buyerReferenceId?` (UUID or `null`) — omit = keep, `null` = remove; optional `dealerId` (agent).

**Response:** `{ seller, buyer }`, each `{ processReferenceId, referenceId, referenceName, referenceNumber, referenceType }` or `null` (same shape as `references` in `GET /vehicle-processes/:id/details`).

**Error codes:** `4057` — reference not found; `4035` — another dealer's reference; `4050`, `4034`/`4039`/`4032`–`4033`, `4226` — scope; `4220` — invalid body.

### DELETE /api/v1/vehicle-processes/:id

**Permission:** `vehicles.delete`.

**Soft delete** — moves the vehicle process to the **recycle bin** (sets `deletedAt`) instead of removing it. The whole process is immediately hidden from every active read (lists, dashboard counts, per-vehicle history, agent board, task board/history, agent assignment lists, detail/`GET :id`), but **all its children (persons, documents, photos, tasks, expenses, tags, references, comments, assignments) stay in the DB and return intact on restore**. A binned process is **permanently purged (hard cascade delete) 7 days after deletion** — automatically (daily server sweep + a lazy purge whenever the bin is viewed); the purge also best-effort deletes each purged process's `uploads/{registration}_{processId}/` folder so no images are left orphaned on disk. A process already in the bin returns `4050`.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Response (200):** `{ "message": "Vehicle process moved to recycle bin", "data": {} }`.

**Error codes:** `4050` — vehicle process not found (or already binned); `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### GET /api/v1/vehicle-processes/bin

**Permission:** `bin.list`.

List the **recycle bin** — soft-deleted (binned) processes for the caller's scope, paginated, newest deletion first. Viewing the bin first **lazily purges** any processes binned more than 7 days ago. Scope is resolved exactly like `GET /vehicle-processes`: a **dealer** sees their own bin; an **agent** passes `dealerId` (a dealer they manage); a **super-admin** sees all (or one dealer via `?dealerId`).

**Auth:** Bearer token required.

**Query params:** `page`, `limit` (optional); `dealerId` (uuid, optional — agent/super-admin scope passthrough).

**Response (200):** paginated; `data.data` is an array of:

```json
{
  "processId": "uuid",
  "registrationNumber": "MH12AB1234 | null",
  "ownerName": "Ramesh Kumar | null",
  "deletedAt": "2026-09-26T12:00:00.000Z",
  "purgeAt": "2026-10-03T12:00:00.000Z",
  "daysLeft": 7
}
```

- **`ownerName`** — the process's ACTIVE seller (falls back to the first person), or `null`.
- **`purgeAt`** = `deletedAt` + 7 days; **`daysLeft`** = whole days until purge, clamped at `0`.

**Error codes:** `4039` — agent does not manage this dealer; `4226` — agent/super-admin missing `dealerId`; `4220` — invalid query.

---

### GET /api/v1/vehicle-processes/agent-bin

**Permission:** `bin.list`.

The **caller agent's own recycle bin** — soft-deleted (binned) processes across **all** placeholder dealers the agent owns (`dealer.isPlaceholder && dealer.ownerAgentId === agent`), paginated, newest deletion first. The agent-global counterpart of `GET /vehicle-processes/bin` (mirrors `GET /vehicle-processes/agent-board`). Viewing first **lazily purges** any processes binned more than 7 days ago. **Non-agent callers receive an empty paginated result.**

**Auth:** Bearer token required (agent).

**Query params:** `page`, `limit` (optional).

**Response (200):** paginated; `data.data` is an array of the **same item shape as `GET /vehicle-processes/bin`**:

```json
{
  "processId": "uuid",
  "registrationNumber": "MH12AB1234 | null",
  "ownerName": "Ramesh Kumar | null",
  "deletedAt": "2026-09-26T12:00:00.000Z",
  "purgeAt": "2026-10-03T12:00:00.000Z",
  "daysLeft": 7
}
```

- **`ownerName`** — the process's ACTIVE seller (falls back to the first person), or `null`.
- **`purgeAt`** = `deletedAt` + 7 days; **`daysLeft`** = whole days until purge, clamped at `0`.
- Restore / permanent-delete a binned process via `POST /vehicle-processes/:id/restore` and `DELETE /vehicle-processes/:id/permanent` (they already work by `processId` for an agent's owned placeholder dealer).

**Error codes:** `4220` — invalid query.

---

### POST /api/v1/vehicle-processes/:id/restore

**Permission:** `bin.restore`.

**Restore** a soft-deleted process from the recycle bin (clears `deletedAt`). Its untouched children reappear whole across every active read. No-op if the process is already active.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Response (200):** `data` = the restored process (with `persons[]`).

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### DELETE /api/v1/vehicle-processes/:id/permanent

**Permission:** `bin.delete-forever`.

**Permanently** hard-delete a process and cascade-delete **all** its children immediately — whether the process is active or already binned. Irreversible. After the DB delete, the process's whole per-process upload folder (`uploads/{registration}_{processId}/`) and every image under it are **best-effort recursively deleted** so nothing is left orphaned on disk (a missing/undeletable folder never fails the delete). The 7-day auto-purge does the same folder cleanup for each purged process.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Path:** `id` = `processId`.

**Response (200):** `{ "message": "Vehicle process permanently deleted", "data": {} }`.

**Error codes:** `4050` — vehicle process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### POST /api/v1/vehicle-processes/bin/restore

**Permission:** `bin.restore`.

**Bulk-restore** soft-deleted processes from the recycle bin (multi-select). Two-pass for safety: every id is authorized first (fail-fast — if any is missing or not the caller's dealer, nothing is changed), then each is restored.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Body:** `{ "processIds": string[] }` — 1–100 process UUIDs.

**Response (200):** `{ "message": "Vehicle processes restored", "data": { "count": 3 } }`.

**Error codes:** `4220` — invalid body (empty / >100 / non-UUID); `4050` — a process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### POST /api/v1/vehicle-processes/bin/permanent-delete

**Permission:** `bin.delete-forever`.

**Bulk permanently** hard-delete processes (multi-select) — cascade-deletes all children and best-effort deletes each process's upload folder (as `DELETE :id/permanent` does). Two-pass for safety: every id is authorized first (fail-fast — if any is missing or unauthorized, nothing is deleted), then each is permanently deleted.

**Auth:** Bearer token required (dealer owner, managing agent, or super-admin — agent-aware scope).

**Body:** `{ "processIds": string[] }` — 1–100 process UUIDs.

**Response (200):** `{ "message": "Vehicle processes permanently deleted", "data": { "count": 3 } }`.

**Error codes:** `4220` — invalid body (empty / >100 / non-UUID); `4050` — a process not found; `4034` — wrong dealer; `4039` — agent does not manage this dealer.

---

### GET /api/v1/vehicle-processes/:id/comments

**Permission:** `vehicle-comments.view`.

The **shared comment thread** for a process (oldest first). Both the dealer owner and the agent (assigned or managing) read the same thread, so agent comments appear on the dealer's assigned process and vice-versa.

**Auth:** Bearer token required. Authorized for the dealer owner, the managing/assigned agent, or super-admin (see `assertCanAccessProcess`).

**Path:** `id` = `processId`.

**Response (200):** `data` is an array of:

```json
{
  "commentId": "uuid",
  "processId": "uuid",
  "authorUserId": "uuid | null",
  "authorName": "Asha Dealer",
  "authorRole": "DEALER | AGENT | ADMIN",
  "body": "Please upload the RC scan.",
  "createdAt": "2026-07-26T12:00:00.000Z",
  "updatedAt": "2026-07-26T12:00:00.000Z"
}
```

**Error codes:** `4050` — process not found; `4034`/`4039`/`4033` — not authorized for this process.

---

### POST /api/v1/vehicle-processes/:id/comments

**Permission:** `vehicle-comments.create`.

Post a comment to a process's shared thread. `authorUserId` and `authorRole` are derived from the token (not the body).

**Auth:** Bearer token required (same access rule as the GET above).

**Path:** `id` = `processId`.

**Body:**

```json
{ "body": "Uploaded — please review." }
```

**Response (201):** the created comment (same shape as the GET items).

**Error codes:** `4050` — process not found; `4034`/`4039`/`4033` — not authorized; `4220` — empty/too-long body.

---

### PATCH /api/v1/vehicle-processes/:id/comments/:commentId

**Permission:** `vehicle-comments.create`.

Edit a comment's body. **Author-only** — you may edit only your own comment (editing another's content would misrepresent authorship). `updatedAt` advances; clients show "(edited)" when it is meaningfully later than `createdAt`.

**Auth:** Bearer token required (same process access rule as the thread GET).

**Body:** `{ "body": "Updated text." }`

**Response (200):** the updated comment.

**Error codes:** `4050` — process not found; `4040` — comment not found (or not on this process); `4034`/`4039`/`4033` — no process access; `4062` — not the author; `4220` — empty/too-long body.

---

### DELETE /api/v1/vehicle-processes/:id/comments/:commentId

**Permission:** `vehicle-comments.create`.

Delete a comment. The **author** may delete their own; a **super-admin** may delete any (moderation).

**Auth:** Bearer token required (same process access rule as the thread GET).

**Response (200):** `data: {}`.

**Error codes:** `4050` — process not found; `4040` — comment not found (or not on this process); `4034`/`4039`/`4033` — no process access; `4062` — not the author and not super-admin.

---

## Persons

Buyer/seller rows linked to a **vehicle process** (`processId`). All routes are **dealer-scoped**: the parent `vehicle_process.dealer_id` must match the JWT dealer (or the explicit `dealerId` for **`ADMIN`**).

**Auth:** Bearer JWT required.

### Model (Prisma `Person`, table `persons`)

- `personId` (UUID, PK)
- `processId` (UUID, FK → `vehicle_process`, cascade delete)
- `personName`, `mobileNumber` (required strings)
- `alternateMobile` (optional "other number", exactly 10 digits, or `null`)
- `address` (optional text)
- `personType` — `SELLER` | `BUYER`
- `status` — `ACTIVE` | `CANCELLED`
- Buyer history (set when a buyer stops being the buyer): `cancelledAt`, `cancelKind` (`CHANGED` = replaced via change-buyer, `REVOKED` = revoked so the vehicle reopened; `null` on rows cancelled before this field existed), `cancelReason` (revoke only), `cancelledSalePrice` (revoke only: the sale price at that moment)
- `createdAt`, `updatedAt`

---

> **One active buyer.** A process may have only ONE `ACTIVE` buyer. Adding a second buyer returns `4064` — replace the buyer via `POST /persons/change-buyer` instead, which CANCELs the current buyer (kept for history) and adds the new one. Dealers and managing agents can both do this.
>
> **No going back to Open with a buyer.** `PATCH /vehicle-processes/:id/status` with `status: null` is refused (`4117`) while the process has an active buyer. Use `POST /persons/revoke-buyer`, which keeps the buyer in the history and reopens the process.

**`alternateMobile`** (all person writes below, and each `persons[]` item of `POST /vehicle-processes/start`): optional; exactly 10 digits; `''` or `null` = none. On `PATCH /persons/:id`, omitting it keeps the stored value and `null` removes it.

**Money:** `cancelledSalePrice` is `null` in every person response when the caller may not see the sale price (`vehicles.show-sale-price`; an agent never sees it on a real dealer's process).

### POST /api/v1/persons

**Permission:** `vehicle-persons.create`.

**Body:** `processId` (UUID), `personName`, `mobileNumber`, `personType`, optional `alternateMobile`, optional `address` (string or `null`), optional **`idImageName`** (the flat upload `fileKey` of the person's ID photo). Optional **`dealerId`** in body (agent passes a managed dealer; **`ADMIN`** any).

When `idImageName` is provided it is relocated into the process folder and stored as a `ProcessUploadPhoto` linked to the new person (category `'Buyer ID'` / `'Seller ID'`), so it appears in the process's Documents while the person is active.

**Error codes:** `4050` — vehicle process not found; `4034` — process not in your dealer; `4064` — an active buyer already exists (use change-buyer); `4008` — invalid file key; `4032`–`4033`, `4226`/`4039` — dealer/agent scope.

---

### POST /api/v1/persons/change-buyer

**Permission:** `vehicle-persons.change-buyer`.

Replaces the process's active buyer: the current `ACTIVE` buyer is set to `CANCELLED` (kept for history, with their ID photo linked to them), and a new `ACTIVE` buyer is created. Optionally attaches the new buyer's ID photo (uploaded flat first, then relocated into the process folder and linked to the new buyer). Atomic.

**Body:** `processId` (UUID), `personName`, `mobileNumber`, optional `alternateMobile`, optional `address`, optional `buyerIdImageName` (the flat upload `fileKey`). Optional **`dealerId`** (agent managed / ADMIN).

**Response (201):** the new buyer. The replaced buyer gets `cancelKind: 'CHANGED'` and `cancelledAt`.

**Error codes:** `4050` — process not found; `4034`/`4039`/`4032`–`4033`/`4226` — scope; `4220` — invalid body.

---

### POST /api/v1/persons/revoke-buyer

**Permission:** `vehicle-persons.revoke-buyer`.

Revokes the process's active buyer and **reopens** the process — the only way back to OPEN once a vehicle has a buyer. In one transaction (under the same row lock that payments use):

- the buyer becomes `CANCELLED` with `cancelKind: 'REVOKED'`, `cancelledAt`, the optional `cancelReason` and `cancelledSalePrice` (the sale price at that moment); their ID docs stay linked to them (history);
- the process goes to `status: null` (OPEN) with `soldDate: null`, and the **sale is cleared**: `salePrice`, `salePaymentMode`, `saleDueDate`, `financeBankId`, `financeLoanAmount` → `null`. The purchase side and references are untouched.

Refused while money received from the buyer or the finance bank is still recorded — void those payments first.

**Body:** `processId` (UUID), optional `reason` (≤ 255), optional **`dealerId`** (agent managed / ADMIN).

**Response (200):** the reopened process (same shape as `GET /vehicle-processes/:id`).

**Error codes:** `4116` — money from the buyer or bank is recorded (void it first); `4118` — the process has no active buyer; `4113` — another OPEN process exists for this vehicle; `4050`, `4034`/`4039`/`4032`–`4033`/`4226` — scope; `4220` — invalid body.

---

### GET /api/v1/persons?processId=

**Permission:** `vehicle-persons.view`.

**Query:** `processId` (UUID, required). Optional **`dealerId`** for agent/ADMIN.

**Response:** `data` is an array of persons ordered by `createdAt`, each `{ personId, personName, address, mobileNumber, alternateMobile, personType, status ('ACTIVE'|'CANCELLED'), createdAt, cancelledAt, cancelKind ('CHANGED'|'REVOKED'|null), cancelReason, cancelledSalePrice, idPhotos: [{ processUploadPhotoId, category, imageName, photoUrl }] }`. `idPhotos` are the ID-proof docs linked to that person (used to show a cancelled buyer's ID under them).

**Error codes:** `4050`, `4034`, `4032`–`4033`, `4226`.

---

### GET /api/v1/persons/:id

**Permission:** `vehicle-persons.view`.

**Path:** `id` = `personId`. Optional query **`dealerId`** for **`ADMIN`**.

**Error codes:** `4055` — person not found; `4034`; `4032`–`4033`, `4226`.

---

### PATCH /api/v1/persons/:id

**Permission:** `vehicle-persons.update`.

**Body:** `personName`, `mobileNumber`, `personType`, optional `alternateMobile` (omit = keep, `null` = remove), optional `address`, optional **`idImageName`** (the flat upload `fileKey` of a new ID photo). Optional query **`dealerId`** for **`ADMIN`**.

When `idImageName` is provided it **replaces** the person's linked ID photo(s) (relocated into the process folder, stored as a `ProcessUploadPhoto` linked to the person).

**Error codes:** `4055`, `4034`, `4008` — invalid file key; `4032`–`4033`, `4226`.

---

### DELETE /api/v1/persons/:id

**Permission:** `vehicle-persons.update`.

Optional query **`dealerId`** for **`ADMIN`**.

**Error codes:** `4055`, `4034`, `4032`–`4033`, `4226`.

---

## Process Expenses

Dealer-scoped costs booked against a vehicle process (RTO fee, repair, commission, …). They feed **net profit** = `salePrice − purchasePrice − Σ(amount)`, surfaced per-process on the detail page and aggregated in `GET /vehicles/history` (`summary.expenseTotal` / `summary.netProfitTotal`). Private per dealer (they live on the process, never on the global `Vehicle`). Cascade-deleted with the process.

**Auth:** All endpoints require a valid JWT. Every operation is scoped to the caller's dealer via the parent process — a caller may only touch expenses on a process their dealer owns.

**An agent never sees or changes a real dealer's money.** An agent working on a real dealer (one that granted the agent) gets the expense rows with `amount: null` (label, category and dates stay), and its create, update and delete are refused with `403`/`4250`. On the agent's own placeholder dealers the agent's own `vehicle-expenses` permissions apply as usual.

### Model

- `expenseId` (UUID, PK)
- `processId` (UUID, FK to `VehicleProcess`; cascade delete)
- `label` (string, **required**, max 255) — e.g. "RTO name-transfer fee"
- `amount` (number, **required**, positive, ≤2 decimals, stored `Decimal(14,2)`)
- `category` (string, optional, max 50; `null` when blank) — e.g. "Registration"
- `createdAt`, `updatedAt`

### GET /api/v1/process-expenses?processId=

**Permission:** `vehicle-expenses.view`.

Lists a process's expenses, oldest first. **Query:** `processId` (UUID, required), `dealerId` (optional; **`ADMIN`** only). `amount` is `null` for an agent reading a real dealer's process.

**Error codes:** `4050` — process not found; `4034` — process not owned by your dealer; `4033`/`4226` — dealer scope.

### POST /api/v1/process-expenses

**Permission:** `vehicle-expenses.create`.

Books an expense. **Body:** `processId` (UUID), `label`, `amount`, `category?`; optional `dealerId` (**`ADMIN`** only). **Response (201):** the created expense.

**Error codes:** `4050`, `4034`, `4033`/`4226`; `4220` — validation (label/amount rules); `4250` — an agent on a real dealer.

### GET /api/v1/process-expenses/:id

**Permission:** `vehicle-expenses.view`.

A single expense the caller owns (`amount` is `null` for an agent on a real dealer). **Error codes:** `4060` — expense not found; `4050`/`4034` — parent process not found / not owned.

### PATCH /api/v1/process-expenses/:id

**Permission:** `vehicle-expenses.update`.

Updates `label` / `amount` / `category`. **Error codes:** `4060`, `4050`, `4034`, `4033`/`4226`, `4220`; `4250` — an agent on a real dealer.

### DELETE /api/v1/process-expenses/:id

**Permission:** `vehicle-expenses.delete`.

Deletes an expense. **Error codes:** `4060`, `4050`, `4034`; `4250` — an agent on a real dealer.

---

## Process Payments

What was actually **paid to the seller** and **received from the buyer or the finance bank** for each vehicle process, and what is still **pending**. The agreed amounts stay on the process: `purchasePrice` and `salePrice` are the FULL prices (profit keeps using them); payments are recorded against them, and every pending amount is derived, never stored:

- **Purchase:** agreed = `purchasePrice`; paid = Σ SELLER payments; pending = agreed − paid. A reason for holding money back (e.g. missing documents) goes in `purchasePendingNote`.
- **Sale:** `salePaymentMode` = `FULL` (buyer pays everything), `PARTIAL` (part now, the rest by `saleDueDate`) or `FINANCE` (buyer pays the down payment, a bank pays `financeLoanAmount`). The buyer owes `salePrice − loan` (the whole price when not financed); the bank owes the loan. Example: sale 60,000 = down payment 15,000 + loan 45,000.
- **Overdue:** `saleDueDate` is before today (server business date, IST in production) and the buyer still owes money.

Payments are **never edited or deleted**: a mistake is **voided** — the row stays in the history (`voided: true`) and drops out of every total. A payment can never exceed what is pending, and a price, loan or mode can never be changed below money already recorded (`4304`, `4308`); concurrent payments on one vehicle are serialized with a row lock.

**Auth:** JWT + a permission on the dealer-only **`payments`** page: `payments.view` (reads), `payments.record`, `payments.void` and `payments.edit-deal` (writes; see each endpoint). The owner has all of them; employees need a role that grants them (see [Access (roles & permissions)](#access-roles--permissions)). Agents are always refused → `403`/`4250`. The dealer comes from the session; a super-admin passes `dealerId`. The amounts here are not hidden by the `vehicles.show-*` money switches: whoever may open Payments sees them.

### Summary object (`summary`)

```json
{
  "purchase": { "agreed": 45000, "paid": 40000, "pending": 5000, "note": "RC book not handed over yet" },
  "sale": {
    "price": 60000, "mode": "FINANCE", "dueDate": "2026-12-05", "overdue": false,
    "buyerDue": 15000, "buyerReceived": 15000, "buyerPending": 0,
    "finance": { "bankId": "uuid", "bankName": "HDFC Bank", "loanAmount": 45000, "received": 0, "pending": 45000 },
    "received": 15000, "pending": 45000
  },
  "totals": { "toPay": 5000, "toReceive": 45000 },
  "status": "PENDING"
}
```

`agreed`/`pending`/`price`/`buyerDue`/`buyerPending`/`sale.pending` are `null` while that price is not set; `finance` is `null` unless `mode` is `FINANCE`. `status`: `NONE` (no prices), `OVERDUE`, `PENDING` (something to pay or receive), `SETTLED`.

### Payment object

`paymentId`, `party` (`SELLER` | `BUYER` | `BANK`), `amount`, `paidOn` (`YYYY-MM-DD`), `method` (`CASH` | `UPI` | `BANK_TRANSFER` | `CHEQUE` | `OTHER` | `null`), `note`, `createdAt`, `createdBy` (`{ userId, name }` — the user who recorded it, `name` = their user name or `null`; `null` for none), `voided`, `voidedAt`, `voidReason`, `settlement` (BANK only: `{ settlementId, reference, bankId, bankName, vehicleCount }`, else `null`).

### GET /api/v1/process-payments?processId=

**Permission:** `payments.view` (dealer app only).

A vehicle's money position and full payment history (newest first, voided included). **Response:** `{ processId, summary, payments: Payment[] }`. **Errors:** `4050` (not found / in the bin), `4034` (another dealer's), `4250`.

### POST /api/v1/process-payments

**Permission:** `payments.record` (dealer app only).

Records one payment. **Body:** `processId`, `party` (`SELLER` = paid to the seller, `BUYER` = received from the buyer, `BANK` = received from the finance bank), `amount` (> 0, ≤ 2 decimals), `paidOn` (`YYYY-MM-DD`), `method?`, `note?` (≤ 500). A `BANK` payment is stored as a one-vehicle bank payment (it also appears on the bank's page). **Response (201):** same as GET. **Errors:** `4303` (that price / finance is not set yet), `4304` (more than pending), `4305` (no finance bank), `4050`, `4034`, `4220`, `4250`.

### POST /api/v1/process-payments/:id/void

**Permission:** `payments.void` (dealer app only).

Voids a payment. **Body:** `reason` (required, ≤ 255). **Response:** same as GET. **Errors:** `4300` (not found), `4306` (already voided), `4307` (a bank payment covering several vehicles — void it on the bank's page), `4250`.

### PUT /api/v1/process-payments/deal

**Permission:** `payments.edit-deal` (dealer app only).

Saves a whole deal at once — prices, payment terms and what was paid / received **right now** — in one transaction: all of it is stored or none of it. Used by the create wizard (right after the process is created) and the "Edit deal" form. Send only what changes. **Body:** `processId`, `purchasePrice?` / `salePrice?` (≥ 0, ≤ 2 decimals, `null` clears), `purchaseDate?` (`YYYY-MM-DD`, `null` clears), `saleDate?` (`YYYY-MM-DD` — saved as the process's `soldDate`, so only once the process is marked Sold; else `409`/`4115`), any field of `PATCH …/terms` (`purchasePendingNote`, `salePaymentMode`, `saleDueDate`, `financeBankId`, `financeLoanAmount`), `sellerPayment?` and `buyerPayment?` (`{ amount, paidOn, method?, note? }` — paid to the seller / received from the buyer now; checked against what the NEW terms leave pending). A purchase price needs an active seller and a sale price an active buyer. **Response:** same as GET. **Errors:** `4315` (seller / buyer missing), `4115` (sale date on a process not marked Sold), `4308`, `4309`, `4301`, `4312`, `4303`, `4304`, `4050`, `4034`, `4220`, `4250`.

### PATCH /api/v1/process-payments/terms

**Permission:** `payments.edit-deal` (dealer app only).

Sets payment terms; send only what changes. **Body:** `processId`, `purchasePendingNote?` (≤ 255, `null` clears), `salePaymentMode?` (`FULL` | `PARTIAL` | `FINANCE` | `null`), `saleDueDate?` (`YYYY-MM-DD` | `null`), `financeBankId?`, `financeLoanAmount?`. A mode other than `FINANCE` clears the bank and loan. `FINANCE` needs the sale price, an active bank of this dealer and a loan ≤ the sale price. **Response:** same as GET. **Errors:** `4309` (invalid finance terms), `4301` (bank not found), `4312` (bank deactivated), `4308` (conflicts with recorded payments: bank money already received, loan below it, or buyer share below what the buyer paid), `4250`.

### GET /api/v1/process-payments/pending?party=

**Permission:** `payments.view` (dealer app only).

One pending list of the dealer: `party=SELLER` (I have to pay), `BUYER` (buyers have to pay), `BANK` (banks have to pay). **Query:** `search?` (registration, seller/buyer name or mobile), `bankId?` (BANK only), `overdueOnly?` (`true`), `page?`, `limit?` (≤ 100). Sorted overdue first, then earliest due date, then oldest deal. **Response:** `{ data: Row[], meta, totals: { count, amount, overdueCount, overdueAmount } }` (totals cover the whole filtered list). **Row:** `processId`, `registrationNumber`, `vehicle` ("Make Model"), `processDate`, `status`, `party`, `personName`, `mobileNumber` (seller for SELLER, buyer otherwise), `bank` (`{ bankId, name }` for BANK), `agreed` (purchase price / buyer's share / loan), `paid`, `pending`, `dueDate` (BUYER), `overdue`, `note` (SELLER hold-back reason).

### GET /api/v1/process-payments/overview

**Permission:** `payments.view` (dealer app only).

Dealer-wide totals for the dashboard. **Response:** `{ toPay: { count, amount }, fromBuyers: { count, amount, overdueCount, overdueAmount }, fromBanks: { count, amount } }`.

### On `GET /api/v1/vehicle-processes`

For a dealer user allowed `payments.view`, every row also carries `paymentStatus` (`NONE` | `SETTLED` | `PENDING` | `OVERDUE`); for everyone else the field is absent. Changing `purchasePrice`/`salePrice` through `PATCH /api/v1/vehicle-processes/:id` is refused with `4308` when the new price is below money already recorded against it (or would be cleared while payments or finance depend on it).

---

## Dealer Banks

A dealer's banks and finance companies for financed sales, each with its loans (the FINANCE processes) and the payments received from it. One bank payment (**settlement**) can cover **several vehicles**, paying the whole remaining loan of each or **part** of it. **Auth:** JWT + a permission on the dealer-only **`banks`** page (`banks.list`, `banks.view`, `banks.create`, `banks.update`, `banks.delete`, `banks.settle`, `banks.void`; see each endpoint). Agents are always refused (`4250`).

**Bank object:** `bankId`, `name` (unique per dealer, ignoring case), `branch`, `contactName`, `contactNumber`, `note`, `isActive`, `createdAt`, `stats: { loanCount, pendingCount, loanAmount, received, pending }`.

### GET /api/v1/dealer-banks

**Permission:** `banks.list` (dealer app only).

The banks with their totals, by name. **Query:** `includeInactive?` (`true`). **Response:** `Bank[]`.

### GET /api/v1/dealer-banks/ddl

**Permission:** any of `banks.list`, `payments.view` (dealer app only; payment forms use this picker).

Active banks for pickers: `[{ bankId, name }]`.

### GET /api/v1/dealer-banks/:id

**Permission:** `banks.view` (dealer app only).

A bank's page. **Response:** Bank + `loans` (unsettled first: `processId`, `registrationNumber`, `vehicle`, `buyerName`, `processDate`, `soldDate` (sale day, or `null` if never marked Sold), `salePrice`, `loanAmount`, `received`, `pending`, `state` = `PENDING` | `PART_PAID` | `SETTLED`) + `settlements` (newest first: `settlementId`, `paidOn`, `method`, `reference`, `note`, `total`, `createdAt`, `voided`, `voidedAt`, `voidReason`, `lines: [{ paymentId, processId, registrationNumber, amount }]`). **Errors:** `4301`.

### POST /api/v1/dealer-banks

**Permission:** `banks.create` (dealer app only).

**Body:** `name` (required, ≤ 150), `branch?`, `contactName?`, `contactNumber?` (≤ 20), `note?` (≤ 500). **Response (201):** Bank. **Errors:** `4310` (name already used).

### PATCH /api/v1/dealer-banks/:id

**Permission:** `banks.update` (dealer app only).

Edits fields, or `isActive: false` to deactivate (it keeps its loans and payments but can't be chosen for a new financed sale). **Response:** the bank's page object. **Errors:** `4301`, `4310`.

### DELETE /api/v1/dealer-banks/:id

**Permission:** `banks.delete` (dealer app only).

Only for a bank that was never used. **Errors:** `4301`, `4311` (has loans or payments — deactivate instead).

### POST /api/v1/dealer-banks/:id/settlements

**Permission:** `banks.settle` (dealer app only).

Records one payment from the bank. **Body:** `paidOn`, `method?`, `reference?` (UTR / cheque no., ≤ 100), `note?`, `lines: [{ processId, amount }]` (1–100 vehicles, each financed by this bank; amount ≤ its pending loan). **Response (201):** the bank's page object. **Errors:** `4305` (vehicle not financed by this bank), `4304` (more than pending), `4313` (vehicle listed twice), `4050`, `4301`.

### POST /api/v1/dealer-banks/settlements/:settlementId/void

**Permission:** `banks.void` (dealer app only).

Voids a bank payment and all its vehicle lines. **Body:** `reason`. **Response:** the bank's page object. **Errors:** `4302` (not found), `4314` (already voided).

---

## Process upload photos

Stores **category** and **image name** per vehicle process (no file URL in this table — use your storage flow separately if needed). Same **dealer scope** as persons: the parent `vehicle_process` must belong to the JWT dealer (or explicit `dealerId` for **`ADMIN`**).

**Auth:** Bearer JWT required.

### Model (Prisma `ProcessUploadPhoto`, table `process_upload_photo`)

| Column (DB) | API field |
|-------------|-----------|
| `process_upload_photo_id` | `processUploadPhotoId` |
| `process_id` | `processId` |
| `category` | `category` |
| `image_name` | `imageName` |
| `kind` | `kind` (`DOCUMENT` \| `VEHICLE`, default `DOCUMENT`) |
| `created_at` / `updated_at` | `createdAt` / `updatedAt` |

All columns are **required** (non-null). `kind` distinguishes document scans (`DOCUMENT`) from free-form "Vehicle Photos" (`VEHICLE`, capped at 5 per process).

---

### POST /api/v1/process-upload-photos

**Permission:** `vehicle-photos.upload` when `kind` is `VEHICLE`, else `vehicle-documents.upload`.

**Body:** `processId`, `category`, `imageName` (strings, max 255), and optional **`kind`** (`DOCUMENT` | `VEHICLE`, default `DOCUMENT`). Optional **`dealerId`** for **`ADMIN`**.

The freshly-uploaded flat `imageName` key is **relocated into the process folder** `"{registrationNumber}_{processId}/<uuid>.<ext>"` and the stored key is that folder-scoped value. When **`kind: "VEHICLE"`**, the process may hold **at most 5** vehicle photos — creating a 6th returns **409 `4114`**. The **first** vehicle photo on a process is **auto-starred** (becomes the primary/profile photo, `isStarred: true`); a process holds **at most one** starred vehicle photo.

**Error codes:** `4050`, `4034`, `4032`–`4033`, `4226`; `4114` — vehicle photo cap (max 5) reached.

---

### POST /api/v1/process-upload-photos/bulk

**Permission:** `vehicle-documents.upload` (bulk rows are always documents).

**Body:** `items` — non-empty array of `{ processId, category, imageName }`. Each `processId` is checked against the same dealer scope. Optional **`dealerId`** for **`ADMIN`**. Bulk items are always `kind: "DOCUMENT"` (use the single create for vehicle photos).

**Response (201):** `data` = `{ items: [ ...created rows ] }`.

**Error codes:** same as single create if any item’s process is invalid or forbidden.

---

### GET /api/v1/process-upload-photos?processId=

**Permission:** any of `vehicle-documents.view`, `vehicle-photos.view`.

**Query:** `processId` (required). Optional **`dealerId`** for **`ADMIN`**.

**Response:** `data` is an array (each row includes `kind` and `isStarred`) ordered by `createdAt` ascending.

---

### GET /api/v1/process-upload-photos/:id

**Permission:** any of `vehicle-documents.view`, `vehicle-photos.view`.

**Path:** `id` = `processUploadPhotoId`. Optional **`dealerId`** query for **`ADMIN`**.

**Error codes:** `4056` — not found; `4034`; `4032`–`4033`, `4226`.

---

### PATCH /api/v1/process-upload-photos/:id

**Permission:** by the stored row's kind: a document needs `vehicle-documents.replace`, a vehicle photo `vehicle-photos.upload`.

**Body:** `category`, `imageName` (both required). Optional **`dealerId`** query for **`ADMIN`**.

Replaces the photo. When `imageName` is a **new** flat upload key (different from the stored one), the new file is relocated into the process folder and, after the row is updated, the **old file's bytes are removed** (best-effort). When `imageName` equals the stored key, this is a **category-only** update. **`kind` is immutable** and cannot be changed here.

**Error codes:** `4056`, `4034`, `4032`–`4033`, `4226`.

---

### PATCH /api/v1/process-upload-photos/:id/star

**Permission:** `vehicle-photos.set-profile`.

**Path:** `id` = `processUploadPhotoId`. No body. Optional **`dealerId`** query for **`ADMIN`**.

Marks a **`VEHICLE`-kind** photo as the process's **starred** (primary/profile) photo. Atomically clears the star on every other vehicle photo of the same process, so a process always holds **at most one** starred photo. Only vehicle photos can be starred — starring a `DOCUMENT` row returns **409 `4115`**.

**Response:** `data` = the updated photo row (`isStarred: true`).

**Error codes:** `4056` — not found; `4115` — only vehicle photos can be starred; `4034`, `4032`–`4033`, `4226`.

---

### DELETE /api/v1/process-upload-photos/:id

**Permission:** by the stored row's kind: a document needs `vehicle-documents.delete`, a vehicle photo `vehicle-photos.delete`.

**Moves the photo to the process's Bin** (document or vehicle photo). It leaves the Documents / Vehicle Photos lists, but its **file is kept**, and it can be restored for **7 days** (see **Photo Bin** below); after that it is deleted for good together with its file. Optional **`dealerId`** query (agents managing a dealer; **`ADMIN`**). If it was the **starred** vehicle photo, the **oldest remaining** vehicle photo on the process is **auto-promoted** to starred (so a process with any vehicle photos always keeps exactly one primary).

**Response (200):** `{ "message": "Process upload photo moved to the Bin", "data": {} }`.

**Error codes:** `4056`, `4034`, `4032`–`4033`, `4226`.

---

### Photo Bin (deleted documents and vehicle photos)

Each process has its own Bin, shown as the **Bin** tab on the vehicle details page. A photo stays there for **7 days** after `DELETE /process-upload-photos/:id`, then it is **purged with its file** — lazily on every `GET …/bin` and by the API's daily sweep. Same managed-dealer scope as the other `/process-upload-photos` endpoints (optional **`dealerId`** query for agents and **`ADMIN`**). A binned photo still owns its file: replacing or deleting another photo that shares the same file key never removes it.

Stored in **`process_upload_photo_bin`** (Prisma `ProcessUploadPhotoBin`): the same `processUploadPhotoId`, `processId`, `category`, `imageName`, `kind`, `personId`, plus `originalCreatedAt` and `deletedAt`.

#### GET /api/v1/process-upload-photos/bin?processId=

**Permission:** `photo-bin.view`.

**Query:** `processId` (required, UUID), optional `dealerId`.

**Response (200):** `data` = array, newest deletion first:

```json
[
  {
    "processUploadPhotoId": "…",
    "processId": "…",
    "category": "RC Book",
    "imageName": "GJ01AB1234_<processId>/<uuid>.webp",
    "photoUrl": "https://…/uploads/GJ01AB1234_<processId>/<uuid>.webp",
    "kind": "DOCUMENT",
    "deletedAt": "2026-12-30T10:00:00.000Z",
    "purgeAt": "2027-01-06T10:00:00.000Z",
    "daysLeft": 7
  }
]
```

`daysLeft` = whole days until it is deleted for good (`purgeAt` = `deletedAt` + 7 days).

**Error codes:** `4050` — process not found (or in the process Bin); `4034`; `4032`–`4033`, `4226`.

#### POST /api/v1/process-upload-photos/bin/:id/restore

**Permission:** `photo-bin.restore`.

**Path:** `id` = `processUploadPhotoId`. **Body (optional):** `{ "category": "RC Book (2)" }` — a new name to restore it under (trimmed, 1–255 characters). Send `{}` to keep the old name.

Puts the photo back into Documents / Vehicle Photos with the **same id** and its **original `createdAt`** (so it returns to its old place). A restored vehicle photo is not starred; if the process has no starred vehicle photo it becomes the starred one.

- **Name already used (409 `4119`).** A **document** is refused when a document with the same name (case- and space-insensitive) is already shown on the process (document photos, except a cancelled buyer's ID photos, plus legacy images). Ask the user for a new name and call again with `category`.
- **Vehicle photos full (409 `4114`).** A **vehicle photo** is refused while the process already has 5.

**Response (200):** `data` = the restored `process_upload_photo` row.

**Error codes:** `4119` — document name already used; `4114` — 5 vehicle photos already; `4120` (**404**) — no longer in the Bin (restored, deleted or purged); `4050`; `4034`; `4220` — invalid `category`; `4032`–`4033`, `4226`.

#### DELETE /api/v1/process-upload-photos/bin/:id

**Permission:** `photo-bin.delete-forever`.

Deletes a binned photo **for good**, and its file when no other live or binned photo uses the same file key.

**Response (200):** `{ "message": "Photo deleted for good", "data": {} }`.

**Error codes:** `4120` (**404**) — no longer in the Bin; `4050`; `4034`; `4032`–`4033`, `4226`.

---

## Process tasks

Tasks tied to a **vehicle process**. **Dealer scope** matches other process resources (JWT dealer, or explicit `dealerId` for **`ADMIN`**). **`assignUserId`** is optional (`null` or omitted = unassigned); when set, it must be an existing `users.user_id`.

**Auth:** Bearer JWT required.

### Model (Prisma `ProcessTask`, table `process_task`)

| Column (DB) | API field |
|-------------|-----------|
| `process_task_id` | `processTaskId` |
| `process_id` | `processId` |
| `task_name` | `taskName` (required) |
| `task_date` | `taskDate` (ISO timestamp) |
| `assign_user_id` | `assignUserId` (nullable UUID) |
| `status` | `status` (string, max 50; defaults to `To-Do`) |
| `completed_at` | `completedAt` (nullable ISO timestamp) — server-managed |
| `created_at` / `updated_at` | `createdAt` / `updatedAt` |

**`completedAt` (server-managed):** On every **create** and **update**, after the new `status` is resolved, the server checks whether that status is a **done** column for the task's dealer (a `DealerTaskStatus` with matching `statusName` and `isDone: true`). If it **is** a done status, `completedAt` is stamped `now()` the first time the task enters done and preserved on later edits while it stays done; if it is **not** a done status, `completedAt` is cleared to `null`. A dealer with no done column configured (e.g. a managed placeholder dealer) never stamps `completedAt`.

---

### POST /api/v1/process-tasks

**Permission:** `task-board.create` (dealer) · `vehicle-tasks.create` (agent).

**Body:** `processId`, `taskName`, `taskDate` (ISO string), optional `assignUserId` (UUID or `null`), optional `status` (string, max 50; defaults to `To-Do` — e.g. `To-Do` / `In Progress` / `Done`). Optional **`dealerId`** for **`ADMIN`**.

`completedAt` is set automatically when the initial `status` is a done column for the dealer (see above).

**Error codes:** `4050`, `4034`, `4045` — assignee user not found; `4032`–`4033`, `4226`; `4229` — invalid `taskDate`.

---

### GET /api/v1/process-tasks?processId=

**Permission:** `task-board.view` (dealer) · `vehicle-tasks.view` (agent).

**Query:** `processId` (required). Optional **`dealerId`** for **`ADMIN`**.

**Response:** `data` is an array ordered by `taskDate`, then `createdAt`.

---

### GET /api/v1/process-tasks/board

**Permission:** `task-board.view` (dealer) · `vehicle-tasks.view` (agent).

Dealer-wide **task board** (Jira-like) across all of the dealer's vehicle processes. Returns open tasks plus tasks completed within the **last 15 days** (tasks whose `completedAt` is older than 15 days are excluded).

**Query (all optional):**
- `dealerId` — target dealer for **`ADMIN`** / a managing **agent** (managed-dealer scope).
- `assignUserId` (UUID) — filter to one assignee.
- `mine` (boolean, `true`/`false`) — when `true`, filter to the caller (`assignUserId` = the caller's user id); overrides `assignUserId`.
- `status` (string) — filter to one task-board column.

**Employee scoping:** a dealer member without `task-board.view-all` is forced to `mine=true` (only their own tasks), whatever the client sends. The owner and the super admin have it; agent callers are not affected.

**Response:** `data` is an array ordered by `createdAt` **descending** (last-created task first); each item:

| Field | Notes |
|-------|-------|
| `processTaskId` | task UUID |
| `taskName` | |
| `taskDate` | ISO timestamp |
| `status` | task-board column |
| `completedAt` | ISO timestamp or `null` |
| `assignUserId` | UUID or `null` |
| `assignUserName` | assignee's name or `null` |
| `processId` | parent vehicle process UUID |
| `vehicleRegistrationNumber` | registration of the process's vehicle or `null` |
| `tags` | the process's tags, `[{ tagId, tagName, colour }]` ordered by `tagName` (`[]` when none) |

**Error codes:** `4032`–`4033`, `4226`, `4039`.

---

### GET /api/v1/process-tasks/history

**Permission:** `task-board.view` (dealer) · `vehicle-tasks.view` (agent).

Dealer-wide **completed-task history** across all of the dealer's vehicle processes — **all-time** (not the 15-day board window), **paginated**, newest completion first. Only tasks with a non-null `completedAt` are returned.

**Query (all optional):**
- `dealerId` — target dealer for **`ADMIN`** / a managing **agent** (managed-dealer scope).
- `assignUserId` (UUID) — filter to one assignee.
- `mine` (boolean, `true`/`false`) — when `true`, filter to the caller (`assignUserId` = the caller's user id); overrides `assignUserId`.
- `page`, `limit` — pagination (`page` ≥ 1, `limit` 1–100, default 10).

**Employee scoping:** a dealer member without `task-board.view-all` ("View everyone's tasks") is forced to `mine=true` (sees only their own completed tasks), regardless of the client-sent `mine`. The owner and the super admin have it; agent callers are not affected.

**Response (200, paginated):** `data.data` is an array ordered by `completedAt` DESC, with `data.meta` = `{ total, page, limit, totalPages }`. Each item uses the board card shape:

| Field | Notes |
|-------|-------|
| `processTaskId` | task UUID |
| `taskName` | |
| `taskDate` | ISO timestamp |
| `status` | task-board column |
| `completedAt` | ISO timestamp (never `null` here) |
| `assignUserId` | UUID or `null` |
| `assignUserName` | assignee's name or `null` |
| `processId` | parent vehicle process UUID |
| `vehicleRegistrationNumber` | registration of the process's vehicle or `null` |
| `tags` | the process's tags, `[{ tagId, tagName, colour }]` ordered by `tagName` (`[]` when none) |

**Error codes:** `4032`–`4033`, `4226`, `4039`.

---

### GET /api/v1/process-tasks/:id

**Permission:** `task-board.view` (dealer) · `vehicle-tasks.view` (agent).

**Path:** `id` = `processTaskId`. Optional **`dealerId`** query for **`ADMIN`**.

**Error codes:** `4057` — not found; `4034`; `4032`–`4033`, `4226`.

---

### PATCH /api/v1/process-tasks/:id

**Permission:** `task-board.update` (dealer) · `vehicle-tasks.update` (agent).

**Body:** `taskName`, `taskDate`, optional `assignUserId` (UUID or `null` to clear), optional `status` (string, max 50). Optional **`dealerId`** query for **`ADMIN`**.

`completedAt` is recomputed from the new `status`: stamped (kept if already set) when moving into a done column, cleared to `null` otherwise (see above).

**Error codes:** `4057`, `4034`, `4045`, `4229`, `4032`–`4033`, `4226`.

---

### DELETE /api/v1/process-tasks/:id

**Permission:** `task-board.delete` (dealer) · `vehicle-tasks.delete` (agent).

Optional **`dealerId`** query for **`ADMIN`**.

**Error codes:** `4057`, `4034`, `4032`–`4033`, `4226`.

---

### GET /api/v1/process-tasks/:id/comments

**Permission:** `task-board.view` (dealer) · `vehicle-tasks.view` (agent).

The **shared comment thread** for a task (oldest first) — the per-task equivalent of the process comment thread. The dealer's team (owner + employees) and the managing agent read and post to the same thread.

**Auth:** Bearer token required. Access is resolved via the **managed-dealer** scope on the task's process: the task's `process.dealerId` must match the resolved dealer (`getProcessTaskById`).

**Path:** `id` = `processTaskId`.

**Query:** optional **`dealerId`** — target dealer for **`ADMIN`** / a managing **agent** (managed-dealer scope).

**Response (200):** `data` is an array of:

```json
{
  "commentId": "uuid",
  "processTaskId": "uuid",
  "authorUserId": "uuid | null",
  "authorName": "Asha Dealer",
  "authorRole": "DEALER | AGENT | ADMIN",
  "body": "Waiting on the RC scan.",
  "createdAt": "2026-07-26T12:00:00.000Z",
  "updatedAt": "2026-07-26T12:00:00.000Z"
}
```

**Error codes:** `4057` — task not found; `4034`/`4039`/`4033`/`4032` — not authorized for this task; `4226` — missing `dealerId` (agent / super-admin).

---

### POST /api/v1/process-tasks/:id/comments

**Permission:** `task-board.comment` (dealer) · `vehicle-tasks.update` (agent).

Post a comment to a task's shared thread. `authorUserId` and `authorRole` are derived from the token (not the body).

**Auth:** Bearer token required (same access rule as the GET above).

**Path:** `id` = `processTaskId`. **Query:** optional **`dealerId`**.

**Body:**

```json
{ "body": "Uploaded — please review." }
```

**Response (201):** the created comment (same shape as the GET items).

**Error codes:** `4057` — task not found; `4034`/`4039`/`4033`/`4032` — not authorized; `4226`; `4220` — empty/too-long body.

---

### PATCH /api/v1/process-tasks/:id/comments/:commentId

**Permission:** `task-board.comment` (dealer) · `vehicle-tasks.update` (agent).

Edit a comment's body. **Author-only** — you may edit only your own comment. `updatedAt` advances; clients show "(edited)" when it is meaningfully later than `createdAt`.

**Auth:** Bearer token required (same task access rule as the thread GET).

**Path:** `id` = `processTaskId`, `commentId` = comment UUID. **Query:** optional **`dealerId`**.

**Body:** `{ "body": "Updated text." }`

**Response (200):** the updated comment.

**Error codes:** `4057` — task not found; `4040` — comment not found (or not on this task); `4034`/`4039`/`4033`/`4032` — no task access; `4062` — not the author; `4226`; `4220` — empty/too-long body.

---

### DELETE /api/v1/process-tasks/:id/comments/:commentId

**Permission:** `task-board.comment` (dealer) · `vehicle-tasks.update` (agent).

Delete a comment. The **author** may delete their own; a **super-admin** may delete any (moderation).

**Auth:** Bearer token required (same task access rule as the thread GET).

**Path:** `id` = `processTaskId`, `commentId` = comment UUID. **Query:** optional **`dealerId`**.

**Response (200):** `data: {}`.

**Error codes:** `4057` — task not found; `4040` — comment not found (or not on this task); `4034`/`4039`/`4033`/`4032` — no task access; `4062` — not the author and not super-admin; `4226`.

---

### PATCH /api/v1/cities/:id

Update a city name.

**Auth:** Bearer token required.

**Error codes:** `4049` — city not found; `4104` — city name already exists for this state.

---

### DELETE /api/v1/cities/:id

Delete a city by ID.

**Auth:** Bearer token required.

**Error codes:** `4049` — city not found.

---

## Agent platform (Phase 4)

The agent platform mirrors the dealer side: **agents** are first-class tenants (`Agent`), users are linked to an agent via `agent_wise_user`, agents have their own kanban statuses, dealers grant agents access to their work, dealers assign a vehicle process + RTO service to a granted agent, and agents can keep name-only **placeholder dealers** that may later be connected to a real subscribed dealer.

### Agent scope (`agentId`) — how it resolves

Several agent-facing endpoints resolve the active agent from the JWT, the same way dealer-scoped routes resolve `dealerId`. Resolution rules (from `src/utils/agent-scope.ts`):

- **Non-`ADMIN`** callers use the **`agentId`** claim on the access token. You may omit `agentId` from the path/query/body; if you send it, it **must** match the token.
- **`ADMIN`** callers have no token `agentId` and **must** pass `agentId` explicitly where the route accepts it.

Agent-scope error codes:

- **`4035`** — your account is not linked to an agent (`agentId` is null in the token).
- **`4036`** — the explicit `agentId` does not match your session.
- **`4037`** — no access to this resource (it belongs to a different agent).
- **`4226`** — `ADMIN` must supply an explicit `agentId` for this route.

**Dealer-facing vs agent-facing:** `/agents*` and `/dealer-agents` are **dealer/admin-facing** (dealer scope via `dealerId`); `/agent-statuses`, `/agent-wise-users`, `/process-assignments/agent*`, and `/placeholder-dealers` are **agent-scoped** (resolve the agent from the token). `/process-assignments` (POST, GET `?processId=`, DELETE `/:id`) is dealer-scoped.

---

## Agents

CRUD for agents. `firmName`, `agentName`, and `displayName` are **required**; contact/address fields are optional. `emailId`, `mobileNo`, and `whatsappNo` are **unique when provided** (multiple agents may omit them). `isSubscribe` defaults to `false` on create. `isActive` (the super-admin access switch) defaults to `true` and is **not** accepted by create/update/`me` — it changes only through `PATCH /agents/:id/access`.

**Auth:** Bearer JWT required on all endpoints. These are **dealer/admin-facing** (not agent-scoped).

### Model (Prisma `Agent`, table `agents`)

- `agentId` (UUID, PK)
- `firmName`, `agentName`, `displayName` (required strings, max 255)
- `address` (text, nullable), `city` / `state` (nullable, max 100), `pincode` (nullable, max 10)
- `mobileNo` (nullable, max 20; **unique** when set)
- `emailId` (nullable, valid email, max 255; **unique** when set)
- `whatsappNo` (nullable, max 20; **unique** when set)
- `isSubscribe` (boolean, default `false`)
- `isActive` (boolean, default `true`) — super-admin access switch; `false` = **paused** (the agent's login users cannot sign in and live sessions get `403` / `4022`). Returned on every agent row; read-only except via `PATCH /agents/:id/access`.
- `createdAt` / `updatedAt` (timestamps)

---

> **Super-admin only.** Agent **management** routes — `POST /agents`, `POST /agents/with-user`, `PATCH /agents/:id`, `DELETE /agents/:id` — require a super-admin token (`4038` otherwise). An **agent edits their own profile via `/agents/me`** (above); a **dealer** manages agent relationships via `/dealer-agents/*`.

### POST /api/v1/agents

Create a new agent. **Super-admin only** (`4038`).

**Auth:** Bearer token required (super-admin).

**Request body:**

| Field       | Type           | Required | Validation |
|-------------|----------------|----------|------------|
| firmName    | string         | Yes      | Min 1, max 255 |
| agentName   | string         | Yes      | Min 1, max 255 |
| displayName | string         | Yes      | Min 1, max 255 |
| address     | string \| null | No       | — |
| city        | string \| null | No       | Max 100 |
| state       | string \| null | No       | Max 100 |
| pincode     | string \| null | No       | Max 10 |
| mobileNo    | string \| null | No       | Max 20; **unique** when set |
| emailId     | string \| null | No       | Valid email, max 255; **unique** when set |
| whatsappNo  | string \| null | No       | Max 20; **unique** when set |
| isSubscribe | boolean        | No       | Default `false` |

**Example:**

```json
{
  "firmName": "Speedy RTO Services",
  "agentName": "Ramesh Agent",
  "displayName": "Speedy RTO",
  "city": "Pune",
  "state": "Maharashtra",
  "mobileNo": "9876500000",
  "emailId": "agent@example.com",
  "whatsappNo": "9876500000"
}
```

**Response (201):** `data` is the created agent (includes `agentId`, timestamps).

**Error codes:** `4094` — email already registered for another agent; `4095` — WhatsApp number already registered; `4096` — mobile number already registered.

---

### POST /api/v1/agents/with-user

Create a **brand-new verified user** and link them to an agent in one call (super-admin onboarding of an agent owner). The user is created with `emailVerified = true` and a bcrypt-hashed password. The link becomes the agent's **owner** (`isOwner: true`) when the agent has no owner yet; otherwise it is created as staff. **Unscoped** like `POST /agents` — `agentId` comes from the body.

**Auth:** Bearer token required.

**Request body:**

| Field    | Type   | Required | Validation |
|----------|--------|----------|------------|
| agentId  | string | Yes      | UUID (existing agent) |
| userName | string | Yes      | Min 1 (trimmed) |
| emailId  | string | Yes      | Valid email (trimmed, lowercased) |
| mobileNo | string | Yes      | Min 1 (trimmed) |
| password | string | Yes      | Min 8 characters |

**Response (201):** `data` is the created assignment row with nested safe `user` (`userId`, `userName`, `emailId`, `mobileNo`).

**Error codes:** `4044` — agent not found; `4091` — an account with this email already exists; `4106` — user already linked to an agent.

---

### GET /api/v1/agents

List agents (paginated).

**Auth:** Bearer token required.

**Query params:** `page` (optional), `limit` (optional, default 10, max 100).

**Response (200):** `data.data` = array of agents; `data.meta` = `{ total, page, limit, totalPages }`.

---

### GET /api/v1/agents/me

Returns the **caller agent's own** profile, resolved from the token (no path id). Used by the Profile page (the firm name for every login, and the Firm Details tab for owners).

**Auth:** Bearer token required (must be an agent).

**Error codes:** `4035` — the token is not linked to an agent; `4044` — agent not found.

---

### PATCH /api/v1/agents/me

**Who:** a **firm owner** of this agent firm (`requireFirmOwner`). Staff get `403` / `4270` `Only a firm owner can change the firm details.` whatever their role allows. (Before 2027-01 this was the `settings.edit-profile` permission.) The web app shows it only to owners, on Profile → Firm Details.

The agent edits **their own** profile. Same body fields as create **except `isSubscribe`**, which is never accepted here and is preserved server-side (only a super-admin may change it via the subscription route). Uniqueness for `emailId` / `mobileNo` / `whatsappNo` is enforced against other agents.

**Auth:** Bearer token required (must be an agent).

**Body:** `{ firmName, agentName, displayName, address?, city?, state?, pincode?, mobileNo?, emailId?, whatsappNo? }`

**Error codes:** `4035` — not linked to an agent; `4044` — agent not found; `4094`/`4095`/`4096` — email / WhatsApp / mobile already registered to another agent; `4220` — invalid body.

---

### GET /api/v1/agents/:id

Get a single agent by ID.

**Auth:** Bearer token required.

**Path params:** `id` = `agentId` (UUID).

**Error codes:** `4044` — agent not found.

---

### PATCH /api/v1/agents/:id

Update an existing agent. **Super-admin only** (`4038`) — an agent edits their own via `PATCH /agents/me`. Same body fields as create, but **`isSubscribe` is required**. Uniqueness for `emailId` / `mobileNo` / `whatsappNo` is enforced against other agents.

**Auth:** Bearer token required (super-admin).

**Error codes:** `4038` — not a super-admin; `4044` — agent not found; `4094` — email already registered; `4095` — WhatsApp number already registered; `4096` — mobile number already registered.

---

### PATCH /api/v1/agents/:id/subscription

**Super-admin only.** Toggle an agent's subscription (`isSubscribe`). A subscribed agent can independently manage their own placeholder dealers' vehicle/RTO data + ledger (see the managed-dealer scope under **Vehicle Processes**).

**Auth:** Bearer token required; super-admin (`4038` otherwise). **Path params:** `id` = `agentId`. **Request body:** `isSubscribe` (boolean, required).

```json
{ "isSubscribe": true }
```

**Response (200):** `data` is `{ id, isSubscribe }`. **Error codes:** `4038` — not a super-admin; `4044` — agent not found.

---

### PATCH /api/v1/agents/:id/access

**Super-admin only.** Pause or resume an agent's access (`isActive`). `false` = **paused**: none of the agent's login users can sign in, and every user already signed in is rejected with **403 `4022`** on their next request (see **Paused firms** under [Using the JWT](#using-the-jwt)). `true` = resumed (users sign in again). Separate from `isSubscribe` (capability) and `approvalStatus` (registration approval) — neither is touched. Does not affect the dealers this agent works for.

**Auth:** Bearer token required; super-admin (`4038` otherwise). **Path params:** `id` = `agentId`. **Request body:** `isActive` (boolean, required).

```json
{ "isActive": false }
```

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Agent access updated",
  "data": { "id": "uuid", "isActive": false }
}
```

**Error codes:** `4038` — not a super-admin; `4044` — agent not found; `4220` — invalid `id` / missing or non-boolean `isActive`.

---

### DELETE /api/v1/agents/:id

Delete an agent by ID. **Super-admin only** (`4038`).

**Auth:** Bearer token required (super-admin).

**Response (200):** `data` is `{}`.

**Error codes:** `4038` — not a super-admin; `4044` — agent not found.

---

## Agent users

Links a **user** to **exactly one agent** across the system: **`userId` is globally unique** in `agent_wise_user`. This row is the agent firm's **team member** (owner or staff). **Agent-scoped** — the agent is resolved from the JWT (or explicit `agentId` for `ADMIN`). The member's role and one-off permissions are managed with [`/access/members`](#access-roles--permissions).

**Auth:** Bearer JWT required.

### Model (Prisma `AgentWiseUser`, table `agent_wise_user`)

- `awuId` (UUID, PK; column `awu_id`) — the `memberId` in `/access/members`
- `userId` (FK to `User`, **globally unique** in this table), `agentId` (FK to `Agent`)
- `isOwner` (bool, default `false`) — the agent firm's own login (full access to every switched-on page and action, manages the team and roles). Set for the login that self-registers the agent, the invited agent's first login (`POST /agent-invitations/accept/:token`), and `POST /agents/with-user` when the agent has no owner yet. A firm can have **several owners**: an owner (or the super admin) adds one with `POST /access/members` (`isOwner: true`) or turns a member into one with `PUT /access/members/:memberId/owner`.
- `accessRoleId` (FK to `Role`, nullable, `onDelete: Restrict`) — the member's access role. `null` = the agent's built-in **Staff** role.
- `createdAt`, `updatedAt`

**Response shape:** rows include `isOwner` and nested `user` (`userId`, `userName`, `emailId`, `mobileNo` only; no password).

**Team guards:** an owner's link cannot be deleted (**403 `4256`** `An owner cannot be removed. Take away their owner access first.`); a member cannot delete their own link (**403 `4260`** `You cannot remove yourself`).

**Adding a member** is [`POST /access/members`](#post-apiv1accessmembers) (email confirmed with a code first, then a role or owner). The old `POST /agent-wise-users`, `POST /agent-wise-users/with-user` and `PATCH /agent-wise-users/:id` were **removed** (2026-12) and now answer 404.

---

### GET /api/v1/agent-wise-users

**Query:** `agentId` (UUID, optional for non-admin; **required** for `ADMIN`). Array of assignments, ordered by `createdAt` ascending, no pagination.

**Error codes:** `4044` — agent not found; `4035`–`4036`, `4226` — agent scope.

---

### GET /api/v1/agent-wise-users/:id

**Path:** `id` = `awuId`. The row's `agentId` must match the caller's agent (admins bypass).

**Error codes:** `4053` — assignment not found; `4037` — assignment belongs to another agent; `4035` — not linked to an agent.

---

### DELETE /api/v1/agent-wise-users/:id

**Permission:** `team.remove-member`.

**Path:** `id` = `awuId`.

**Response (200):** `data` is `{}`.

**Error codes:** `4053` — assignment not found; `4037`, `4035`; `4256` (403) — an owner cannot be removed (take away their owner access first); `4260` (403) — you cannot remove yourself.

---

## Agent Statuses

Per-agent kanban statuses for RTO work (mirror **Dealer Task Statuses**). **`statusName` is unique per agent.** **`statusRank` is per agent** and is determined by the order of the `statusData` array in the sync API (1, 2, 3, …). **Agent-scoped** — the agent is resolved from the JWT (or explicit `agentId` for `ADMIN`).

**Auth:** Bearer JWT required.

### Model (Prisma `AgentStatus`, table `agent_status`)

- `statusId` (UUID, PK)
- `agentId` (UUID, FK to Agent; cascade delete)
- `statusName` (string, max 255, **required**; **unique per agent**)
- `colour` (string, max 50, nullable)
- `statusRank` (integer, per-agent display order)
- `createdAt` / `updatedAt`

---

### POST /api/v1/agent-statuses

**Permission:** any of `work-statuses.create`, `work-statuses.update`, `work-statuses.delete` (agent app only) to call it; then each kind of change is checked on its own, as for `POST /dealer-task-statuses`: a new row needs `create`, a renamed, recoloured or moved row needs `update`, a missing row needs `delete` (else `403` / `4250`, nothing saved).

Sync all statuses for an agent in a single request. This endpoint **creates, updates, deletes, and reorders** statuses for the agent (same semantics as dealer task status sync).

**Auth:** Bearer token required.

**Request body:** `statusData` (array, min 1) is required. **`agentId` optional** — from JWT for non-admin; **`ADMIN` must send `agentId`**.

Each `statusData` item: `statusId` (UUID, optional — present → update, absent → create), `statusName` (string, min 1, max 255, required), `colour` (string, min 1, max 50, optional — a row sent without one keeps no colour).

```json
{
  "statusData": [
    { "statusId": "uuid-1", "statusName": "To-Do", "colour": "blue" },
    { "statusName": "In Progress", "colour": "yellow" },
    { "statusName": "Done", "colour": "green" }
  ]
}
```

- Items with a `statusId` belonging to this agent are updated; items without `statusId` are created.
- Any existing status for this agent **not present** in `statusData` is **deleted**.
- The array order defines `statusRank` (1, 2, 3, …).

**Response (200):** `data` is the final array of statuses for that agent, ordered by `statusRank`.

**Error codes:** `4221` — empty `statusData`; `4222` — duplicate `statusName` in payload; `4035`–`4036`, `4226` — agent scope.

---

### PUT /api/v1/agent-statuses/order

**Permission:** `work-statuses.update` (agent app only).

Update `statusRank` for multiple statuses for an agent in one request. Only reorders; does not create, delete, or rename.

**Auth:** Bearer token required.

**Request body:** `items` (array, min 1) required; each item `{ statusId (UUID), statusRank (non-negative integer) }`. Duplicate `statusId` is not allowed. **`agentId` optional** (JWT for non-admin; **`ADMIN` required**).

```json
{
  "items": [
    { "statusId": "uuid-1", "statusRank": 1 },
    { "statusId": "uuid-2", "statusRank": 2 }
  ]
}
```

**Response (200):** `data` is the full array of statuses for that agent, ordered by updated `statusRank`.

**Error codes:** `4221` — empty `items`; `4223` — one or more statuses do not belong to this agent; `4035`–`4036`, `4226` — agent scope.

---

### GET /api/v1/agent-statuses

Get all statuses for the **agent in the JWT**, ordered by `statusRank`. No query parameters (non-admin).

**Auth:** Bearer token required.

**Error codes:** `4035` / `4226` — missing agent context for your role.

---

### GET /api/v1/agent-statuses/:agentId

Get all statuses for an agent, ordered by `statusRank`. For non-`ADMIN`, **`:agentId` must match the JWT `agentId`**.

**Auth:** Bearer token required.

**Path params:** `agentId` (UUID).

**Error codes:** `4036` — path agent does not match session; `4035` — not linked to an agent; `4226` — `ADMIN` must pass `agentId`. Returns an empty array if the agent has no statuses.

---

## Agent-wise upload categories

The **agent** equivalent of **Dealer-wise upload categories**: an agent's own selection of which document categories their create-process wizard collects (mirrors `dealer-wise-upload-categories`, agent-scoped). Links a global `UploadCategory` to the agent with per-link flags + order. **Process photos still store the category NAME string** (`ProcessUploadPhoto.category`) — these links only drive the wizard checklist and optional `processApi` extraction.

**Model (`AgentWiseUploadCategory`, table `agent_wise_upload_category`):** `awucId` (PK), `agentId`, `uploadCategoryId`, `processApi?`, `orderRank`, `isRequired`, `isProcess`, `isViewInStep`, timestamps; `@@unique([agentId, uploadCategoryId])`.

**Auth:** Bearer JWT required. **Agent-scoped** — the agent is resolved from the JWT (or explicit `agentId` for `ADMIN`).

**Permission:** `wizard-documents.create` for `POST /`, `wizard-documents.update` for `PATCH /:id` and `PUT /order`, `wizard-documents.delete` for `DELETE /:id`. The GET routes have no gate.

Endpoints (identical shapes to the dealer-wise slice, with `awucId`/`agentId` in place of `dwucId`/`dealerId`; `/order` and `/view-in-step` are declared before `/:id`):

| Method / path | Purpose |
|---|---|
| `POST /api/v1/agent-wise-upload-categories` | Link a global category to the agent. Body `{ agentId?, uploadCategoryId, processApi?, isRequired, isProcess, isViewInStep }`; `orderRank` auto = max+1. Duplicate `(agentId, uploadCategoryId)` → `4098`. |
| `GET /api/v1/agent-wise-upload-categories?agentId=` | Full list → `{ agentId, uploadCategory: [{ awucId, categoryId, categoryName, orderRank, isRequired, processApi, isProcess, isViewInStep }] }`. |
| `GET /api/v1/agent-wise-upload-categories/view-in-step?agentId=` | Only `isViewInStep=true` (wizard checklist); entries also include master `bothSide`. |
| `PUT /api/v1/agent-wise-upload-categories/order` | Body `{ agentId?, items: [{ awucId, orderRank }] }`; every `awucId` must belong to the agent (`4225`). |
| `GET /api/v1/agent-wise-upload-categories/:id` · `PATCH /:id` · `DELETE /:id` | Get / full-replace update / delete by `awucId`. |

**Error codes:** `4044` — agent not found; `4052` — link not found; `4098` — category already linked to this agent; `4225` — a link in `/order` doesn't belong to the agent; `4035`–`4037`, `4226` — agent scope.

---

## Dealer–Agent Grants

A **dealer** granting agent-site access to an **agent** (`dealer_agent`, unique per `(dealerId, agentId)`). **Dealer-scoped** — the dealer is resolved from the JWT (or explicit `dealerId` for `ADMIN`). Grants carry a `status` (`ACTIVE` / `REVOKED`) and a `source` (`DEALER_GRANT` / `CONNECT`). Only **ACTIVE `DEALER_GRANT`** rows count against the dealer's `maxAgents` cap; `CONNECT` grants (created by placeholder→real connection) are excluded.

The cap is **enforced**: any action that newly consumes a slot (a fresh grant, an invitation acceptance, a switch's replacement grant) fails with **`4231`** when `used >= maxAgents`. `capInfo` carries `hasFreeSlot` (`used < maxAgents`) to drive the UI. A super-admin raises a dealer's cap via [`PATCH /api/v1/dealers/:id/agent-slots`](#patch-apiv1dealersidagent-slots) (the reusable "raise slots" seam a future self-serve addon reuses).

**Auth:** Bearer JWT required.

### Model (Prisma `DealerAgent`, table `dealer_agent`)

- `dealerAgentId` (UUID, PK; column `dealer_agent_id`)
- `dealerId`, `agentId` (FKs; **unique together**)
- `status` — `ACTIVE` | `REVOKED` (default `ACTIVE`)
- `source` — `DEALER_GRANT` | `CONNECT` (default `DEALER_GRANT`)
- `createdAt`, `updatedAt`

---

### POST /api/v1/dealer-agents

**Permission:** `agents.add` (dealer app only).

Grant agent-site access to an agent for the calling dealer. Upserts an **ACTIVE `DEALER_GRANT`** (re-activating a previously revoked row). The cap is **enforced** (`4231`) when the grant would newly consume a slot; re-granting an agent that is already an ACTIVE `DEALER_GRANT` is idempotent and never blocked.

**Auth:** Bearer token required.

**Request body:** `agentId` (UUID, required). Dealer is resolved from the JWT (`ADMIN` resolves via token rules in dealer-scope).

```json
{ "agentId": "uuid-agent" }
```

**Response (201):** `data` is `{ grant, capInfo }`:

```json
{
  "statusCode": 201,
  "message": "Agent access granted",
  "data": {
    "grant": {
      "dealerAgentId": "uuid",
      "dealerId": "uuid",
      "agentId": "uuid",
      "status": "ACTIVE",
      "source": "DEALER_GRANT",
      "createdAt": "2026-06-28T10:00:00.000Z",
      "updatedAt": "2026-06-28T10:00:00.000Z"
    },
    "capInfo": { "maxAgents": 2, "used": 1, "overCap": false, "hasFreeSlot": true }
  }
}
```

**Error codes:** `4044` — agent not found; `4231` — agent cap reached (no free slot); `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-agents/search

**Permission:** `agents.add` (dealer app only).

Search agents the calling dealer could grant (partial, case-insensitive match on email / mobile / whatsapp / agentName / firmName / displayName), **excluding** agents already an ACTIVE grant of the caller. Backs the dealer's "Add agent" search box.

**Auth:** Bearer token required.

**Query params:** `q` (string, **min 2 chars**, required).

**Response (200):** `data` is an array of compact agent summaries (`agentId`, `firmName`, `agentName`, `displayName`, `mobileNo`, `emailId`), capped at 10, newest first.

```json
{
  "statusCode": 200,
  "message": "Agent search results",
  "data": [
    { "agentId": "uuid", "firmName": "Speedy RTO Services", "agentName": "Ramesh Agent", "displayName": "Speedy RTO", "mobileNo": "9876500000", "emailId": "agent@example.com" }
  ]
}
```

**Error codes:** `4220` — `q` shorter than 2 chars; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-agents/switch-preview

**Permission:** `agents.switch` (dealer app only).

Preview what a switch off an agent would touch: the agent's **OPEN** assignments (which will be auto-completed) and the current khata **balance** (which can be settled or kept). See [`POST /switch`](#post-apiv1dealer-agentsswitch).

**Auth:** Bearer token required.

**Query params:** `oldAgentId` (UUID, required) — must be a current ACTIVE grant of the caller.

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Switch preview",
  "data": {
    "agentId": "uuid-old-agent",
    "openAssignmentCount": 1,
    "openAssignments": [
      {
        "assignmentId": "uuid",
        "status": "OPEN",
        "service": { "serviceId": "uuid", "serviceName": "Name Transfer", "shortName": "NT" },
        "process": { "processId": "uuid", "vehicle": { "registrationNumber": "MH12AB1234" } }
      }
    ],
    "balance": "5900",
    "hasBalance": true
  }
}
```

`balance` is a dealer-perspective Decimal string (positive = dealer owes the agent).

**Error codes:** `4040` — the agent is not an active grant of the dealer; `4032`–`4033`, `4226` — dealer scope.

---

### POST /api/v1/dealer-agents/switch

**Permission:** `agents.switch` (dealer app only).

Atomically switch the dealer **off** an agent (optionally **onto** a replacement) in one transaction: **(1)** if `settleDecision = SETTLE` and the balance ≠ 0, post a balancing `"Settlement on agent switch"` ledger entry (history preserved — nothing deleted); **(2)** mark every OPEN assignment for the pair `COMPLETED`; **(3)** revoke the old grant; **(4)** if `newAgentId` is given, grant it — after the revoke, so the freed slot counts against the cap. The plain `DELETE /:id` remains for a raw revoke; this is the guided flow.

**Auth:** Bearer token required.

**Request body:**

- `oldAgentId` (UUID, required) — the current ACTIVE-granted agent.
- `newAgentId` (UUID, optional) — replacement agent; omit to just deactivate. Must differ from `oldAgentId`.
- `settleDecision` — `SETTLE` | `KEEP` (required). `KEEP` leaves the balance on the ledger.
- `settleAmount` (number > 0, optional) — caps a **partial** settlement; blank settles the full balance.

```json
{ "oldAgentId": "uuid-old", "newAgentId": "uuid-new", "settleDecision": "SETTLE" }
```

**Response (200):** `data` is `{ oldGrant, newGrant, completedCount, settledEntry }` — `oldGrant` (now `REVOKED`), `newGrant` (the new ACTIVE grant or `null`), `completedCount` (assignments completed), and `settledEntry` (a flattened `{ ledgerEntryId, direction, amount, balanceAfter, description }` or `null`).

```json
{
  "statusCode": 200,
  "message": "Agent switched",
  "data": {
    "oldGrant": { "dealerAgentId": "uuid", "status": "REVOKED", "source": "DEALER_GRANT" },
    "newGrant": { "dealerAgentId": "uuid", "status": "ACTIVE", "source": "DEALER_GRANT" },
    "completedCount": 1,
    "settledEntry": { "ledgerEntryId": "uuid", "direction": "DEBIT", "amount": 5900, "balanceAfter": 0, "description": "Settlement on agent switch" }
  }
}
```

**Error codes:** `4000` — replacement equals the old agent; `4040` — old grant not ACTIVE; `4044` — replacement agent not found; `4233` — replacement is already an ACTIVE grant; `4231` — cap reached after the switch; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/dealer-agents

List the calling dealer's **ACTIVE** grants (newest first), each with a compact agent summary, plus the dealer's cap usage.

**Auth:** Bearer token required.

**Response (200):** `data` is `{ items, capInfo }` where each `items[]` element is a grant with nested `agent` (`agentId`, `firmName`, `agentName`, `displayName`, `mobileNo`, `emailId`):

```json
{
  "statusCode": 200,
  "message": "Dealer agent grants retrieved",
  "data": {
    "items": [
      {
        "dealerAgentId": "uuid",
        "dealerId": "uuid",
        "agentId": "uuid",
        "status": "ACTIVE",
        "source": "DEALER_GRANT",
        "createdAt": "2026-06-28T10:00:00.000Z",
        "updatedAt": "2026-06-28T10:00:00.000Z",
        "agent": {
          "agentId": "uuid",
          "firmName": "Speedy RTO Services",
          "agentName": "Ramesh Agent",
          "displayName": "Speedy RTO",
          "mobileNo": "9876500000",
          "emailId": "agent@example.com"
        }
      }
    ],
    "capInfo": { "maxAgents": 2, "used": 1, "overCap": false, "hasFreeSlot": true }
  }
}
```

**Error codes:** `4032`–`4033`, `4226` — dealer scope.

---

### DELETE /api/v1/dealer-agents/:id

**Permission:** `agents.remove` (dealer app only).

Revoke a grant (sets `status = REVOKED`). The grant must belong to the calling dealer.

**Auth:** Bearer token required.

**Path params:** `id` = `dealerAgentId` (UUID).

**Response (200):** `data` is the updated (revoked) grant row.

**Error codes:** `4040` — grant not found; `4034` — grant belongs to another dealer; `4032`–`4033`, `4226` — dealer scope.

---

## Agent Invitations

A **dealer** invites a **brand-new agent** by email. A single-use onboarding link is emailed (its random token stored **hashed**, like `EmailOtp`); the agent opens the link, fills out their profile, and — on submit — an agent account + verified login is created and (cap permitting) auto-granted to the inviting dealer, logging the new agent straight in. The `AgentInvitation` row is retained (listable / resendable / cancellable) and its `status` tracks the lifecycle.

The **management** endpoints (create/list/resend/cancel) require a dealer JWT; the **accept** endpoints under `/accept/:token` are **public** (no auth) and back the onboarding page.

### Model (Prisma `AgentInvitation`, table `agent_invitation`)

- `invitationId` (UUID, PK; column `invitation_id`)
- `dealerId` (FK) · `agentName` · `emailId` · `mobileNo?`
- `tokenHash` (sha256 hex of the link token — the raw token is never stored/returned except the dev `inviteLink`)
- `status` — `PENDING` | `ACCEPTED` | `EXPIRED` | `CANCELLED` (default `PENDING`)
- `expiresAt` (7 days from issue) · `acceptedAt?` · `createdByUserId?`
- `createdAt`, `updatedAt`

---

### POST /api/v1/agent-invitations

**Permission:** `agents.add` (dealer app only).

Invite a new agent by email. Enforces the dealer's agent cap (`4231`); rejects an email/mobile that already belongs to an agent (`4112` — steer to search + grant) or another account (`4091`). Creates a PENDING row and emails the onboarding link `${FRONTEND_URL}/agent-onboarding/<token>`.

**Auth:** Bearer token required (dealer scope).

**Request body:** `agentName` (string, required), `emailId` (email, required), `mobileNo` (string, optional).

**Response (201):** `data` is the created invitation (without `tokenHash`). In **non-production** the response also includes `inviteLink` (the full onboarding URL) to ease testing.

```json
{
  "statusCode": 201,
  "message": "Invitation sent",
  "data": {
    "invitationId": "uuid",
    "dealerId": "uuid",
    "agentName": "Ramesh Kumar",
    "emailId": "ramesh@example.com",
    "mobileNo": "9876500000",
    "status": "PENDING",
    "expiresAt": "2026-07-25T10:00:00.000Z",
    "acceptedAt": null,
    "createdByUserId": "uuid",
    "createdAt": "2026-07-18T10:00:00.000Z",
    "updatedAt": "2026-07-18T10:00:00.000Z",
    "inviteLink": "http://localhost:5173/agent-onboarding/<token>"
  }
}
```

**Error codes:** `4231` — agent cap reached; `4112` — email/mobile already an agent (grant instead); `4091` — email already an account; `4043` — dealer not found; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/agent-invitations

**Permission:** `agents.list` (dealer app only).

List the calling dealer's **PENDING** invitations (newest first). `data` is an array of invitations (without `tokenHash`).

**Auth:** Bearer token required (dealer scope).

---

### POST /api/v1/agent-invitations/:id/resend

**Permission:** `agents.add` (dealer app only).

Regenerate the token + expiry of a PENDING invitation and re-send the email. `data` is the updated invitation (with the dev `inviteLink` in non-production).

**Auth:** Bearer token required (dealer scope).

**Error codes:** `4061` — invitation not found; `4034` — belongs to another dealer; `4110` — no longer pending; `4043` — dealer not found.

---

### DELETE /api/v1/agent-invitations/:id

**Permission:** `agents.add` (dealer app only).

Cancel a PENDING invitation (soft — the row is retained as `CANCELLED`). `data` is the updated invitation.

**Auth:** Bearer token required (dealer scope).

**Error codes:** `4061` — invitation not found; `4034` — belongs to another dealer; `4110` — no longer pending.

---

### GET /api/v1/agent-invitations/accept/:token  (public)

Validate an invitation token and return the onboarding **prefill**. An expired-but-still-pending invitation is auto-marked `EXPIRED`. **No auth.**

**Response (200):**

```json
{
  "statusCode": 200,
  "message": "Invitation valid",
  "data": { "agentName": "Ramesh Kumar", "emailId": "ramesh@example.com", "mobileNo": "9876500000", "dealerName": "Demo Motors" }
}
```

**Error codes:** `4061` — unknown token; `4110` — already used/cancelled; `4111` — expired.

---

### POST /api/v1/agent-invitations/accept/:token  (public)

Complete onboarding: atomically create the agent (+ seeded kanban statuses), a **verified** login user, and the agent↔user link; grant the agent to the inviting dealer **if a cap slot is free** (else the account is created but ungranted — `granted: false`, dealer activates later); mark the invitation `ACCEPTED`; and return a login bundle so the new agent is signed straight in. The invited **email is taken from the invitation** server-side (never from the body). **No auth.**

**Request body:** `firmName`, `agentName`, `displayName`, `mobileNo`, `password` (min 8) — all required; `address`, `city`, `state`, `pincode`, `whatsappNo` optional.

**Response (201):** `data` is `{ token, refreshToken, granted, user }` (`user` carries `agentId`, `dealerId: null`, `isSuperAdmin: false` → resolves to the `agent` role).

```json
{
  "statusCode": 201,
  "message": "Welcome aboard",
  "data": {
    "token": "jwt-access",
    "refreshToken": "jwt-refresh",
    "granted": true,
    "user": { "userId": "uuid", "emailId": "ramesh@example.com", "userName": "Ramesh Kumar", "emailVerified": true, "dealerId": null, "agentId": "uuid", "isSuperAdmin": false }
  }
}
```

**Error codes:** `4061` — unknown token; `4110` — already used/cancelled; `4111` — expired; `4091` — email already an account (race with another signup); `4096` (409) — `This mobile number is already used by another login` (the mobile number is also a login name).

---

## Process Assignments

A **dealer** assigns a **vehicle process + chosen RTO service** to a granted **agent**; the agent works it through their own kanban statuses. The dealer-facing endpoints are **dealer-scoped**; the `/agent*` endpoints and `PATCH /:id/agent-status` are **agent-scoped** (the assignment must belong to the caller agent).

**Auth:** Bearer JWT required.

### Model (Prisma `ProcessAssignment`, table `process_assignment`)

- `assignmentId` (UUID, PK)
- `processId`, `dealerId`, `agentId`, `serviceId` (FKs)
- `agentStatusId` (nullable; the agent's kanban column)
- `status` — `OPEN` | `COMPLETED` | `CANCELLED` (default `OPEN`)
- `note` (text, nullable), `assignedByUserId` (nullable)
- `createdAt`, `updatedAt`
- **Unique** per `(processId, agentId, serviceId)` — a duplicate surfaces as `4090`.

---

### POST /api/v1/process-assignments

**Permission:** `rto-work.assign` (dealer app only); setting a cost also needs `rto-work.edit-cost`.

Assign a vehicle process + **one or more** RTO services to a granted agent — **one assignment row is created per service**, all in one transaction. **Dealer-scoped.** The process must belong to the dealer, the dealer must hold a live (`ACTIVE`) grant for the agent, and every requested service must exist. Each new assignment's kanban column defaults to the agent's lowest-ranked status (or `null`). `assignedByUserId` is taken from the authenticated user.

**Auth:** Bearer token required.

**Request body:**

| Field      | Type     | Required | Validation |
|------------|----------|----------|------------|
| processId  | string   | Yes      | UUID (vehicle process owned by the dealer) |
| agentId    | string   | Yes      | UUID (a granted agent) |
| serviceIds | string[] | Yes      | 1–50 unique UUIDs (RTO services) |
| note       | string   | No       | Max 2000 (instructions for the agent) |
| cost       | number   | No       | Positive, ≤2 decimals, ≤ `Decimal(14,2)` — money owed to the agent, applied **per service** |
| costDate   | string   | No       | ISO date — the ledger entry's book date (defaults to now) |
| costNote   | string   | No       | Max 2000 — the ledger entry's description (defaults to `"Agent cost"`) |

When `cost > 0`, a khata `CREDIT` ledger entry (dealer owes the agent) is posted **atomically per created service**, linked to each new assignment via `assignmentId`. Without `rto-work.edit-cost` the caller's `cost`, `costDate` and `costNote` are ignored (the assignment is still created, with no cost).

The `(processId, agentId, serviceId)` triple is unique. Services **already actively assigned** to that agent for the process are **skipped** (returned in `skippedServiceIds`); a triple whose assignment was previously **CANCELLED** is transparently **reactivated** (same `assignmentId`; its `createdAt` becomes the time of the re-assignment and any cost left from its earlier life is reversed). If **every** requested service is already live, `4230` is returned.

```json
{
  "processId": "uuid-process",
  "agentId": "uuid-agent",
  "serviceIds": ["uuid-service-1", "uuid-service-2"],
  "note": "Please complete name transfer + insurance.",
  "cost": 5000,
  "costDate": "2026-07-10T00:00:00.000Z",
  "costNote": "RTO job fee"
}
```

**Response (201):** `data` is `{ "created": [...], "skippedServiceIds": [...] }`, where each `created` item is an assignment with nested `agent` (`agentId`, `firmName`, `agentName`, `displayName`), `service` (`serviceId`, `serviceName`, `shortName`), and `agentStatus` (`statusId`, `statusName`, `colour`) or `null`. `skippedServiceIds` lists services that were already assigned.

**Error codes:** `4040` — vehicle process or an RTO service not found; `4034` — process belongs to another dealer; `4228` — grant the agent access before assigning; `4230` — all requested services are already assigned to this agent (edit those assignments instead); `4220` — invalid body (`serviceIds` empty / invalid `cost`); `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/process-assignments?processId=

**Permission:** `rto-work.view` (dealer app only).

List the **non-cancelled** assignments for a vehicle process (oldest first). **Dealer-scoped** — the process must belong to the calling dealer.

**Auth:** Bearer token required.

**Query params:** `processId` (UUID, required).

**Response (200):** `data` is an array of assignments (same nested shape as create, **including `cost`** — the current live ledger cost per assignment, or `null`; also `null` when the caller has neither `rto-work.show-cost` nor `rto-work.edit-cost`). The cost is the latest live `CREDIT` linked to the assignment that the **dealer side posted in the assignment's own dealer↔agent book**; an entry in any other book, or a credit the agent posted against the job, is never shown here (it stays an ordinary ledger entry).

**Error codes:** `4040` — process not found; `4034` — process belongs to another dealer; `4032`–`4033`, `4226` — dealer scope.

---

### PATCH /api/v1/process-assignments/:id/cost

**Permission:** `rto-work.edit-cost` (dealer app only).

Set / change / remove the **agent cost** recorded in the ledger for an assignment. **Dealer-scoped** — the assignment must belong to the calling dealer. Because the ledger is append-only, editing behaves as follows:

- Changing the **amount** posts a ledger **reversal + a new entry** (history preserved; every row's `balanceAfter` stays consistent).
- Editing **only the date/description** updates the entry **in place** (no balance impact).
- `cost: null` **removes** the cost (reverses the current entry); no active grant is required, so historical costs remain editable after a revoke/switch.

**Auth:** Bearer token required.

**Path params:** `id` = `assignmentId` (UUID).

**Request body:**

| Field    | Type          | Required | Meaning |
|----------|---------------|----------|---------|
| cost     | number \| null | No       | Positive to set the amount · `null` to remove · omitted to keep the amount (edit only date/note) |
| costDate | string        | No       | ISO date — set the entry's book date |
| costNote | string        | No       | Max 2000 — set the entry's description |

```json
{ "cost": 4000, "costDate": "2026-07-10T00:00:00.000Z" }
```

**Response (200):** `data` is the resulting live cost `{ ledgerEntryId, amount, entryDate, description }`, or `null` when the cost was removed / none exists.

**Error codes:** `4040` — assignment not found; `4034` — assignment belongs to another dealer; `4220` — invalid `cost`; `4032`–`4033`, `4226` — dealer scope.

---

### DELETE /api/v1/process-assignments/:id

**Permission:** `rto-work.cancel` (dealer app only).

Cancel a single assignment (sets `status = CANCELLED`). **Dealer-scoped** — the assignment must belong to the calling dealer.

**Auth:** Bearer token required.

**Path params:** `id` = `assignmentId` (UUID).

**Response (200):** `data` is the updated (cancelled) assignment row.

**Error codes:** `4040` — assignment not found; `4034` — assignment belongs to another dealer; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/process-assignments/by-agent/:agentId

**Permission:** `agents.view` (dealer app only).

List the work the **calling dealer** has assigned to **one agent**, paginated, newest first — one row per assignment (a process + one RTO service). Each row carries the RTO service, the **agent's own kanban status**, the live ledger **cost**, and a summary of the source vehicle process. **Dealer-scoped** — dealer resolved from the JWT. `CANCELLED` assignments and assignments whose process is in the recycle bin are left out. The dealer must have (or have had) a grant with the agent; it still works after the grant is revoked, so past work stays visible.

**Auth:** Bearer token required.

**Path params:** `agentId` (UUID).

**Query params:**

| Param | Type | Notes |
|---|---|---|
| `page`, `limit` | whole number ≥ 1, optional | Default `1` / `10`. A `limit` above `100` is accepted and capped at `100`; `page` may not exceed `1000000`. Fractions, `0` and negatives are rejected (`4220`). |
| `search` | string, optional (≤100) | Matches the vehicle **registration number** (spaces/punctuation ignored), **make**, **model**, or the **service** name / short name. Case-insensitive. With several words, a row also matches when **every word** matches one of those fields (`maruti swift` = make + model); only the first **6 distinct words** are used for this rule. `%` and `_` are searched literally. |
| `agentStatusId` | UUID or `none`, optional | Only assignments in that agent status; `none` = assignments the agent has not put in any status yet. |

**Response (200):** paginated; `data.data` is an array of:

```json
{
  "assignmentId": "uuid",
  "processId": "uuid",
  "dealerId": "uuid",
  "agentId": "uuid",
  "serviceId": "uuid",
  "agentStatusId": "uuid | null",
  "status": "OPEN | COMPLETED",
  "note": "string | null",
  "assignedByUserId": "uuid | null",
  "createdAt": "2026-10-13T09:00:00.000Z",
  "updatedAt": "2026-10-13T09:00:00.000Z",
  "service": { "serviceId": "uuid", "serviceName": "Name transfer", "shortName": "TO" },
  "agentStatus": { "statusId": "uuid", "statusName": "In RTO", "colour": "#F59E0B" },
  "cost": { "ledgerEntryId": "uuid", "amount": 1500, "entryDate": "2026-10-13T09:00:00.000Z", "description": "Agent cost" },
  "process": {
    "processId": "uuid",
    "status": "SOLD | COMPLETE | SCRAP | null",
    "dealNumber": "D-101 | null",
    "processDate": "2026-10-01T00:00:00.000Z | null",
    "trackingNumber": "EK123456789IN | null",
    "hasReceipt": true,
    "vehicle": { "registrationNumber": "GJ05AB1234", "make": "Maruti", "model": "Swift", "manufactureYear": 2019 },
    "tags": [{ "tagId": "uuid", "tagName": "Priority", "colour": "#ef4444" }]
  }
}
```

- **`agentStatus`** — the agent's own status for this job, or `null` when the agent has not set one.
- **`cost`** — the current live ledger cost of the assignment (same rule as `GET /process-assignments?processId=`), or `null`. Only a **dealer-posted** entry in the assignment's **own** dealer↔agent book counts. `null` too when the caller may not see agent costs (`rto-work.show-cost` / `rto-work.edit-cost`).
- **`process.status`** — the dealer's lifecycle status; `null` = open.
- **`process.trackingNumber`** / **`process.hasReceipt`** — the RC-book tracking number the agent entered and whether the agent has uploaded an RTO receipt. The receipt file itself comes from `GET /vehicle-processes/:id/details`.
- **`process.tags`** — ordered by `tagName`, `[]` when none. `process.vehicle` is `null` when the process has no vehicle.
- Rows are ordered by `createdAt` descending, then `assignmentId`, so pages never overlap. `createdAt` is the date the work was assigned; a job that was cancelled and assigned again carries the date of the **re-assignment**.

**Error codes:** `4044` — the dealer has never granted that agent (also an unknown agent id); `4220` — invalid `agentId`, `agentStatusId`, `page`, `limit` or `search` (over 100 characters, or containing a NUL byte); `4032`–`4033`, `4226` — dealer scope (an agent or dealer-less token is refused).

---

### GET /api/v1/process-assignments/by-agent/:agentId/summary

**Permission:** `agents.view` (dealer app only).

Totals for **all** the work the calling dealer has assigned to one agent — the same rows as the list above, but independent of its `search` / `agentStatusId` / page. **Dealer-scoped.**

**Auth:** Bearer token required.

**Path params:** `agentId` (UUID).

**Response (200):**

```json
{
  "agent": { "agentId": "uuid", "firmName": "Fast RTO Services", "agentName": "Ramesh Patel", "displayName": "Fast RTO", "mobileNo": "9876543210", "emailId": "fast@rto.dev" },
  "grantStatus": "ACTIVE | REVOKED",
  "totals": { "assignments": 23, "processes": 12, "costedAssignments": 16, "totalCost": 34500.5 },
  "byStatus": [
    { "statusId": "uuid", "statusName": "Docs received", "colour": "#2563EB", "count": 6 },
    { "statusId": "uuid", "statusName": "In RTO", "colour": "#F59E0B", "count": 6 },
    { "statusId": null, "statusName": "No status", "colour": null, "count": 5 }
  ]
}
```

- **`totals.assignments`** — live assignments; **`processes`** — distinct vehicle processes among them; **`costedAssignments`** — how many carry a live cost; **`totalCost`** — the sum of those costs (always equals the sum of the list rows' `cost.amount`), or **`null`** when the caller may not see agent costs (`rto-work.show-cost` / `rto-work.edit-cost`).
- **`byStatus`** — every one of the agent's statuses in the agent's board order (**zero counts included**), followed by a `statusId: null` "No status" entry **only when** some assignment has no status. Its counts add up to `totals.assignments`.
- **`grantStatus`** — whether the dealer's grant to the agent is still live.

**Error codes:** `4044` — the dealer has never granted that agent; `4220` — invalid `agentId`; `4032`–`4033`, `4226` — dealer scope.

---

### GET /api/v1/process-assignments/agent

**Permission:** any of `assignments.list`, `dashboard.view`, `agent-board.view`, `ledger.view`.

List the **caller agent's** non-cancelled assignments (newest first), optionally filtered to one source dealer. **Agent-scoped** — agent resolved from the JWT.

**Auth:** Bearer token required.

**Query params:** `dealerId` (UUID, optional — narrow to one source dealer).

**Response (200):** `data` is an array; each item carries `service`, `agentStatus` (or `null`), and `process` (`processId`, `vehicle.registrationNumber`, `dealer` summary `{ dealerId, firmName, dealerName, isPlaceholder }`, and `tags` — `[{ tagId, tagName, colour }]` ordered by `tagName`, `[]` when none).

**Error codes:** `4035`–`4036`, `4226` — agent scope.

---

### GET /api/v1/process-assignments/:id/details

**Permission:** `assignments.view` (agent app only).

Return the assignment, the **full vehicle-process detail** (same shape as `GET /vehicle-processes/:id/details` — vehicle, owner, buyer, references, photos with URLs), and the source dealer summary. **Agent-scoped** — the assignment must belong to the caller agent.

**Auth:** Bearer token required.

**Path params:** `id` = `assignmentId` (UUID).

**Response (200):** `data` is `{ assignment, process, dealer }` where `assignment` carries `service` + `agentStatus`, `process` is the full process-detail DTO, and `dealer` is the source dealer summary (or `null`). The vehicle is the dealer's, so **`process` never carries the dealer's money** for an agent: `process.purchasePrice` and `process.salePrice` are always `null` (the super admin sees them).

**Error codes:** `4040` — assignment not found; `4037` — assignment belongs to another agent; `4035` — not linked to an agent.

---

### PATCH /api/v1/process-assignments/:id/agent-status

**Permission:** any of `assignments.change-status`, `agent-board.move`.

Move the caller agent's assignment into one of the agent's own kanban statuses. **Agent-scoped** — the assignment must belong to the caller agent, and the target status must belong to the same agent. Does not change the coarse `status`.

**Auth:** Bearer token required.

**Path params:** `id` = `assignmentId` (UUID).

**Request body:** `agentStatusId` (UUID, required).

```json
{ "agentStatusId": "uuid-status" }
```

**Response (200):** `data` is the updated assignment with nested `service` + `agentStatus`.

**Error codes:** `4040` — assignment not found; `4037` — assignment belongs to another agent; `4229` — invalid status for this agent (status not owned by the agent); `4035`–`4036`, `4226` — agent scope.

---

## Placeholder Dealers

Name-only **placeholder dealers** owned by an agent (`Dealer` rows with `isPlaceholder = true`, no contact/address, no login). An agent uses them to track work for a dealer that has not yet subscribed, and can later **connect** a placeholder to a real subscribed dealer (which grants the agent a `CONNECT` grant on that dealer). **Agent-scoped** — the agent is resolved from the JWT (or explicit `agentId` for `ADMIN`); every row must be owned by the calling agent.

**Auth:** Bearer JWT required.

### Model (Prisma `Dealer`, placeholder rows)

- `dealerId` (UUID, PK)
- `firmName`, `dealerName`, `displayName` (`dealerName` / `displayName` default to `firmName` when omitted on create)
- `isPlaceholder` = `true`, `ownerAgentId` = the calling agent
- `connectedDealerId` (nullable; the real dealer this placeholder is connected to)
- contact/address fields are `null`
- `createdAt`, `updatedAt`

**Response shape:** rows include nested `connectedDealer` (`dealerId`, `firmName`, `dealerName`) or `null`.

---

### POST /api/v1/placeholder-dealers

**Permission:** `dealers.create` (agent app only).

Create a name-only placeholder dealer owned by the calling agent.

**Auth:** Bearer token required.

**Request body:**

| Field       | Type   | Required | Validation |
|-------------|--------|----------|------------|
| firmName    | string | Yes      | Min 1, max 255 |
| dealerName  | string | No       | Min 1, max 255 (defaults to `firmName`) |
| displayName | string | No       | Min 1, max 255 (defaults to `firmName`) |

```json
{ "firmName": "Walk-in Dealer A" }
```

**Response (201):** `data` is the created placeholder dealer row.

**Error codes:** `4035`–`4036`, `4226` — agent scope.

---

### GET /api/v1/placeholder-dealers

**Permission:** any of `dealers.list`, `vehicles.list` (the vehicles screens pick a dealer from this list).

List all placeholder dealers owned by the calling agent (newest first), each with its `connectedDealer` summary (or `null`). No pagination.

**Auth:** Bearer token required.

**Response (200):** `data` is an array of placeholder dealers (with nested `connectedDealer`).

**Error codes:** `4035`–`4036`, `4226` — agent scope.

---

### PATCH /api/v1/placeholder-dealers/:id

**Permission:** `dealers.update` (agent app only).

Update the name fields of a placeholder dealer owned by the calling agent. All body fields optional.

**Auth:** Bearer token required.

**Path params:** `id` = placeholder `dealerId` (UUID).

**Request body:** `firmName`, `dealerName`, `displayName` (each optional, min 1, max 255).

**Response (200):** `data` is the updated placeholder dealer (with `connectedDealer`).

**Error codes:** `4040` — placeholder not found; `4037` — not an owned placeholder; `4035` — not linked to an agent.

---

### DELETE /api/v1/placeholder-dealers/:id

**Permission:** `dealers.delete` (agent app only).

Delete a placeholder dealer owned by the calling agent. **Blocked** when the placeholder has any vehicle processes attached.

**Auth:** Bearer token required.

**Path params:** `id` = placeholder `dealerId` (UUID).

**Response (200):** `data` is the deleted dealer row.

**Error codes:** `4040` — placeholder not found; `4037` — not an owned placeholder; `4093` — cannot delete a placeholder with processes; `4035` — not linked to an agent.

---

### POST /api/v1/placeholder-dealers/:id/connect

**Permission:** `dealers.connect` (agent app only).

Connect a placeholder to a **real subscribed dealer** AND **migrate** everything the agent managed under the placeholder onto that real dealer — atomically. In one transaction it re-points the placeholder's `VehicleProcess`, `ProcessAssignment`, `ProcessReference`, and `DealerReference` rows to the real dealer (process children ride along via `processId`), **merges the placeholder's khata** into the real dealer's account (moves the `LedgerEntry` rows tagged with `sourceDealerId = placeholderId`, recomputes the account's running balance/totals, drops the emptied placeholder account), then creates/reactivates the `CONNECT` grant and sets `connectedDealerId`. Both the real dealer (on their own login) and the agent (via the CONNECT grant) then see the same data on the dealer's name.

**Auth:** Bearer token required (agent; must own the placeholder).

**Path params:** `id` = placeholder `dealerId` (UUID). **Request body:** `realDealerId` (UUID, required).

```json
{ "realDealerId": "uuid-real-dealer" }
```

**Response (200):** `data` is `{ placeholder (with connectedDealer), migratedProcesses, migratedAssignments, ledgerEntriesMerged }`.

**Error codes:** `4040` — placeholder or target not found; `4037` — not an owned placeholder; `4098` — target is not a subscribed real dealer; `4035` — not linked to an agent.

---

### POST /api/v1/placeholder-dealers/:id/connect-admin

**Super-admin only.** Same connect + migration as above, but for **any** agent's placeholder (uses the placeholder's owner as the agent). Body/response identical to `/connect`.

**Error codes:** `4038` — not a super-admin; `4040` — placeholder/target not found; `4226` — the row is not an agent placeholder; `4098` — target is not a subscribed real dealer.

---

### POST /api/v1/placeholder-dealers/:id/disconnect

**Permission:** `dealers.connect` (agent app only).

Disconnect a placeholder dealer from its real dealer. Clears `connectedDealerId` and revokes the `CONNECT` grant when one was present. **Migrated data stays with the real dealer** (disconnect does not un-migrate — the placeholder is left empty).

**Auth:** Bearer token required.

**Path params:** `id` = placeholder `dealerId` (UUID).

**Response (200):** `data` is the updated placeholder dealer (`connectedDealer` now `null`).

**Error codes:** `4040` — placeholder not found; `4037` — not an owned placeholder; `4035` — not linked to an agent.

---

## Khata / Ledger (Phase 5)

A shared double-party ledger ("khata book") between a **dealer** and an **agent** that tracks money owed between them. Each dealer↔agent pair has at most one **khata account** (running balance + totals) and an append-only stream of **ledger entries**.

**Auth:** All khata endpoints require a valid JWT. Send it in the header: `Authorization: Bearer <token>`.

### Dual-persona (read the caller from the token)

This slice is **dual-persona**: the controller derives the caller's side from the access token — an **agent token** ⇒ the agent side, a **dealer token** ⇒ the dealer side. You never pass your own id. **`counterpartyId` is the other party's id:** for a **dealer** caller it is the **agent's** id; for an **agent** caller it is the **dealer's** id. A token that is neither a dealer nor an agent account is rejected with **`4059`**.

### Sign convention (the key contract)

`balance` and every entry's `balanceAfter`/`amount` are returned as **numbers** (not strings), in a **single signed, dealer-perspective** number that **both** sides see (the agent UI shows the same number, relabeled):

- **`balance > 0` ⇒ the dealer owes the agent** that amount.
- **`balance < 0` ⇒ the agent owes the dealer** that amount.
- **`balance === 0` ⇒ the pair is settled** (nothing outstanding).

Direction semantics, dealer-perspective:

- **`CREDIT`** raises what the dealer owes the agent (`balance += amount`).
- **`DEBIT`** lowers what the dealer owes the agent (`balance -= amount`).

Other invariants:

- **Settlement** is a normal balancing entry that drives `balance` toward `0` (a positive balance settles via a `DEBIT`, a negative balance via a `CREDIT`); the entry's `description` is `"Settlement"`.
- **Reversal** never hard-deletes the original — it posts an **opposite-direction counter-entry** (`reversesEntryId` set, `description` = `"Reversal of entry <id>"`) and stamps the original `isReversed: true`.
- Per-write rule: an **`ACTIVE` dealer↔agent grant is required to post** (entry, reversal, or settle) — otherwise **`4054`**. **Reads (accounts list, statement) do not require a grant.**
- For an **agent** posting against a **placeholder dealer**, the placeholder must first be connected to a real dealer (else **`4057`**); the entry is recorded against the connected real dealer with the placeholder id kept as `sourceDealerId` provenance.
- Amounts are positive, `> 0`, at most **2 decimal places**, within `Decimal(14,2)` (max `999999999999.99`).

### Model (simplified)

`KhataAccount` (per dealer↔agent pair):

- `khataAccountId` (UUID, PK)
- `dealerId`, `agentId` (UUIDs)
- `balance`, `totalCredit`, `totalDebit` (numbers; signed `balance`, dealer-perspective)
- `createdAt` / `updatedAt`

`LedgerEntry` (one per posting):

- `ledgerEntryId` (UUID, PK)
- `dealerId`, `agentId` (UUIDs)
- `direction` (`CREDIT` | `DEBIT`)
- `amount` (number `> 0`), `balanceAfter` (signed number — the account balance snapshot after this entry)
- `description` (string or `null`)
- `entryDate` (timestamp), `seq` (number — monotonic per pair; statement is ordered newest-first)
- `postedByRole` (`DEALER` | `AGENT`), `postedByUserId` (UUID or `null`)
- `assignmentId` (UUID or `null`), `sourceDealerId` (UUID or `null` — placeholder provenance)
- `reversesEntryId` (UUID or `null` — set on a reversal entry), `isReversed` (boolean — set on the original once reversed)
- `createdAt`

---

### GET /api/v1/khata/accounts

**Permission:** `ledger.view`.

List the **caller's** khata accounts (a dealer caller → one per agent; an agent caller → one per dealer), newest-updated first (paginated). Each account carries a `counterparty` summary of the other party.

**Auth:** Bearer token required. Persona from the token (see **Dual-persona**).

**Query params:**

| Param | Type   | Required | Description                          |
|-------|--------|----------|--------------------------------------|
| page  | number | No       | 1-based page index (default 1)       |
| limit | number | No       | Items per page (default 10, max 100) |

**Response (200):** `data.data` = array of accounts; `data.meta` = `{ total, page, limit, totalPages }`. For a **dealer** caller, `counterparty` is the agent (`agentId`, `firmName`, `agentName`, `displayName`); for an **agent** caller, it is the dealer (`dealerId`, `firmName`, `dealerName`, `displayName`).

```json
{
  "statusCode": 200,
  "message": "Khata accounts retrieved",
  "data": {
    "data": [
      {
        "khataAccountId": "uuid",
        "dealerId": "uuid-dealer",
        "agentId": "uuid-agent",
        "balance": 1500,
        "totalCredit": 4500,
        "totalDebit": 3000,
        "counterparty": {
          "agentId": "uuid-agent",
          "firmName": "Speedy RTO Services",
          "agentName": "Ramesh Agent",
          "displayName": "Speedy RTO"
        },
        "createdAt": "2026-06-01T10:00:00.000Z",
        "updatedAt": "2026-06-20T09:30:00.000Z"
      }
    ],
    "meta": { "total": 1, "page": 1, "limit": 10, "totalPages": 1 }
  }
}
```

**Error codes:** `4059` — token is not a dealer or agent account.

---

### GET /api/v1/khata/accounts/:counterpartyId/statement

**Permission:** `ledger.view`.

Return the running-balance statement (account summary + ledger entries, newest first) for one dealer↔agent pair. **Reads do not require an active grant.**

**Auth:** Bearer token required. Persona from the token.

**Path params:**

| Param          | Type   | Required | Description |
|----------------|--------|----------|-------------|
| counterpartyId | string | Yes      | UUID — the other party's id (agent id for a dealer caller; dealer id for an agent caller) |

**Query params:** `page` (optional), `limit` (optional, default 10, max 100).

**Response (200):** `data` = `{ account, entries, meta }`. `account` is the signed account summary (`balance`, `totalCredit`, `totalDebit`, `khataAccountId`, `dealerId`, `agentId`, `updatedAt`) or **`null`** if no entries have ever been posted for this pair. `entries` is the page of ledger entries ordered by `seq` descending.

```json
{
  "statusCode": 200,
  "message": "Khata statement retrieved",
  "data": {
    "account": {
      "khataAccountId": "uuid",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "balance": 1500,
      "totalCredit": 4500,
      "totalDebit": 3000,
      "updatedAt": "2026-06-20T09:30:00.000Z"
    },
    "entries": [
      {
        "ledgerEntryId": "uuid-entry-2",
        "dealerId": "uuid-dealer",
        "agentId": "uuid-agent",
        "direction": "DEBIT",
        "amount": 3000,
        "balanceAfter": 1500,
        "description": "Part payment received",
        "entryDate": "2026-06-20T09:30:00.000Z",
        "seq": 2,
        "postedByRole": "DEALER",
        "postedByUserId": "uuid-user",
        "assignmentId": null,
        "sourceDealerId": null,
        "reversesEntryId": null,
        "isReversed": false,
        "createdAt": "2026-06-20T09:30:00.000Z"
      },
      {
        "ledgerEntryId": "uuid-entry-1",
        "dealerId": "uuid-dealer",
        "agentId": "uuid-agent",
        "direction": "CREDIT",
        "amount": 4500,
        "balanceAfter": 4500,
        "description": "RTO charges for MH12AB1234",
        "entryDate": "2026-06-18T11:00:00.000Z",
        "seq": 1,
        "postedByRole": "AGENT",
        "postedByUserId": "uuid-user",
        "assignmentId": "uuid-assignment",
        "sourceDealerId": null,
        "reversesEntryId": null,
        "isReversed": false,
        "createdAt": "2026-06-18T11:00:00.000Z"
      }
    ],
    "meta": { "total": 2, "page": 1, "limit": 10, "totalPages": 1 }
  }
}
```

**Error codes:** `4059` — token is not a dealer or agent account; `4220` — invalid `counterpartyId` (not a UUID).

---

### POST /api/v1/khata/entries

**Permission:** `ledger.create`.

Post a single credit/debit entry to the pair (caller + counterparty). Resolves the pair, asserts an `ACTIVE` grant, then writes the entry and updates the account atomically.

**Auth:** Bearer token required. Persona from the token.

**Request body:**

| Field          | Type   | Required | Validation |
|----------------|--------|----------|------------|
| counterpartyId | string | Yes      | UUID — the other party's id |
| direction      | string | Yes      | `CREDIT` or `DEBIT` (see **Sign convention**) |
| amount         | number | Yes      | `> 0`, at most 2 decimal places, ≤ `999999999999.99` |
| description    | string | No       | Trimmed, max 2000 chars |
| assignmentId   | string | No       | UUID — links the entry to a process assignment. The assignment must belong to **this same** dealer↔agent pair, otherwise `4236` |

**Example:**

```json
{
  "counterpartyId": "uuid-agent",
  "direction": "CREDIT",
  "amount": 4500,
  "description": "RTO charges for MH12AB1234",
  "assignmentId": "uuid-assignment"
}
```

**Response (201):** `data` = `{ account, entry }` — the updated account summary and the new ledger entry (same shapes as the statement above).

```json
{
  "statusCode": 201,
  "message": "Ledger entry posted",
  "data": {
    "account": {
      "khataAccountId": "uuid",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "balance": 4500,
      "totalCredit": 4500,
      "totalDebit": 0,
      "updatedAt": "2026-06-18T11:00:00.000Z"
    },
    "entry": {
      "ledgerEntryId": "uuid-entry-1",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "direction": "CREDIT",
      "amount": 4500,
      "balanceAfter": 4500,
      "description": "RTO charges for MH12AB1234",
      "entryDate": "2026-06-18T11:00:00.000Z",
      "seq": 1,
      "postedByRole": "DEALER",
      "postedByUserId": "uuid-user",
      "assignmentId": "uuid-assignment",
      "sourceDealerId": null,
      "reversesEntryId": null,
      "isReversed": false,
      "createdAt": "2026-06-18T11:00:00.000Z"
    }
  }
}
```

**Error codes:** `4054` — no active dealer↔agent relationship (posting blocked); `4057` — agent caller's placeholder dealer is not connected to a real dealer; `4040` — dealer (counterparty) not found; `4236` — `assignmentId` does not belong to this dealer↔agent pair (an unknown id gets the same answer); `4059` — token is not a dealer or agent account; `4220` — validation (bad UUID, non-positive or >2dp amount, invalid `direction`).

---

### POST /api/v1/khata/entries/:id/reverse

**Permission:** `ledger.reverse`.

Reverse a ledger entry the caller is a party to. Posts an **opposite-direction** counter-entry and stamps the original `isReversed: true` (the original is never hard-deleted). Either side of the pair may reverse a shared entry. Requires an `ACTIVE` grant.

**Auth:** Bearer token required. Persona from the token.

**Path params:**

| Param | Type   | Required | Validation |
|-------|--------|----------|------------|
| id    | string | Yes      | UUID — `ledgerEntryId` of the entry to reverse |

**Response (200):** `data` = `{ account, entry }` where `entry` is the **reversal** entry (its `reversesEntryId` points at the original; `description` = `"Reversal of entry <id>"`).

```json
{
  "statusCode": 200,
  "message": "Ledger entry reversed",
  "data": {
    "account": {
      "khataAccountId": "uuid",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "balance": 0,
      "totalCredit": 4500,
      "totalDebit": 4500,
      "updatedAt": "2026-06-19T08:00:00.000Z"
    },
    "entry": {
      "ledgerEntryId": "uuid-entry-reversal",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "direction": "DEBIT",
      "amount": 4500,
      "balanceAfter": 0,
      "description": "Reversal of entry uuid-entry-1",
      "entryDate": "2026-06-19T08:00:00.000Z",
      "seq": 2,
      "postedByRole": "DEALER",
      "postedByUserId": "uuid-user",
      "assignmentId": null,
      "sourceDealerId": null,
      "reversesEntryId": "uuid-entry-1",
      "isReversed": false,
      "createdAt": "2026-06-19T08:00:00.000Z"
    }
  }
}
```

**Error codes:** `4040` — entry not found; `4037` — caller is not a party to this entry; `4055` — entry already reversed; `4056` — cannot reverse a reversal entry; `4054` — no active dealer↔agent relationship; `4059` — token is not a dealer or agent account; `4220` — invalid `id` (not a UUID).

---

### POST /api/v1/khata/accounts/:counterpartyId/settle

**Permission:** `ledger.settle`.

Settle the pair by posting a balancing entry that drives `balance` toward `0`. Omit `amount` for a **full** settle; send a smaller `amount` for a **partial** settle (capped at the outstanding magnitude). The settle amount is computed inside a locked transaction from the current balance, so concurrent posts cannot desync it. Requires an `ACTIVE` grant.

**Auth:** Bearer token required. Persona from the token.

**Path params:**

| Param          | Type   | Required | Validation |
|----------------|--------|----------|------------|
| counterpartyId | string | Yes      | UUID — the other party's id |

**Request body:**

| Field  | Type   | Required | Validation |
|--------|--------|----------|------------|
| amount | number | No       | `> 0`, ≤ 2 decimal places, ≤ `999999999999.99`. Omit for a full settle; capped at the outstanding balance |

**Example (partial settle):**

```json
{ "amount": 500 }
```

**Response (200):** `data` = `{ account, entry }` — the updated account summary and the balancing entry (`description` = `"Settlement"`). A full settle leaves `balance: 0`.

```json
{
  "statusCode": 200,
  "message": "Khata settled",
  "data": {
    "account": {
      "khataAccountId": "uuid",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "balance": 1000,
      "totalCredit": 4500,
      "totalDebit": 3500,
      "updatedAt": "2026-06-21T07:00:00.000Z"
    },
    "entry": {
      "ledgerEntryId": "uuid-entry-settle",
      "dealerId": "uuid-dealer",
      "agentId": "uuid-agent",
      "direction": "DEBIT",
      "amount": 500,
      "balanceAfter": 1000,
      "description": "Settlement",
      "entryDate": "2026-06-21T07:00:00.000Z",
      "seq": 3,
      "postedByRole": "DEALER",
      "postedByUserId": "uuid-user",
      "assignmentId": null,
      "sourceDealerId": null,
      "reversesEntryId": null,
      "isReversed": false,
      "createdAt": "2026-06-21T07:00:00.000Z"
    }
  }
}
```

**Error codes:** `4058` — account is already settled (balance is zero, nothing to settle); `4054` — no active dealer↔agent relationship; `4057` — agent caller's placeholder dealer is not connected to a real dealer; `4040` — no khata account / dealer not found; `4059` — token is not a dealer or agent account; `4220` — validation (bad UUID or amount).

---

## AI

### POST /api/v1/ai/analyze-image

Upload a single RC image. The backend sends the image **directly to Gemini vision**, which returns structured JSON in one call (thinking disabled for cost/latency). The model is configurable via `GEMINI_MODEL`.

**Auth:** None.

**Content-Type:** `multipart/form-data`

**Form-data fields:**

- `image` (file, required): image to analyze.

**Success response (200):**

`data` has `vehicleInfo` and `ownerInfo`. `ownerInfo.fullName` is a single space-separated string. For individual owners, RC-style forms often use a line like **Son/Wife/Daughter of** — use the owner’s name first, then the name after that header (parent name) if present, then surname, e.g. `Vikalp Dipakkumar Chavda`. `address` omits city, state, and pincode (those are in their own keys).

```json
{
  "success": true,
  "data": {
    "vehicleInfo": {
      "vehicleNo": "GJ03EH9098",
      "chassisNo": "MBLJF16EDCGA07285",
      "engineNo": "JF16EBCGA06004",
      "registrationDate": "09-Feb-2012",
      "manufactureMonth": 1,
      "manufactureYear": 2012,
      "vehicleType": "SCOOTER/MOPED",
      "make": "HERO HONDA MOTORS LTD",
      "model": "PLEASURE"
    },
    "ownerInfo": {
      "fullName": "Vikalp Dipakkumar Chavda",
      "address": "Street, area, landmark",
      "city": "Ahmedabad",
      "state": "Gujarat",
      "pincode": "380015"
    }
  }
}
```

**Error responses:**

- `4002` — image file is missing (`image` field not provided).
- `4004` — uploaded file is not an image.
- `4005` — more than one file uploaded (only one image allowed).
- `4290` — Gemini quota/rate limit exceeded.
- `5020` — Gemini API call failed.
- `5021` — Gemini response was not valid JSON after sanitization.

### POST /api/v1/ai/analyze-id-proof

Upload a single image of an Indian identity document (Aadhaar, PAN, Driving Licence, Voter ID, Passport, etc.) and extract name/address fields. Same pipeline as analyze-image (image sent directly to Gemini vision).

**Auth:** None.

**Content-Type:** `multipart/form-data`

**Form-data fields:**

- `image` (file, required): ID proof image to analyze.

**Success response (200):**

`data` contains flat identity fields. `address` omits city, state, and pincode (those are separate keys). `state` is preferably a 2-letter code when visible (e.g. `GJ`).

```json
{
  "success": true,
  "data": {
    "fullName": "DHARMESHBHAI NAGINBHAI GONDALIYA",
    "address": "RAMNATHPARA 20 B MAHADEV TEMPLE MAIN ROAD",
    "city": "Rajkot",
    "state": "GJ",
    "pincode": "360003"
  }
}
```

**Error responses:**

- `4002` — image file is missing (`image` field not provided).
- `4004` — uploaded file is not an image.
- `4005` — more than one file uploaded (only one image allowed).
- `4290` — Gemini quota/rate limit exceeded.
- `5020` — Gemini API call failed.
- `5021` — Gemini response was not valid JSON after sanitization.


---
## Registrations (public self-registration → super-admin approval)

Self-service signup for dealers/agents. A visitor registers (choosing dealer or agent and setting their own password); the account is created **PENDING** with the login email **unverified**, and a signup OTP is emailed. They verify the email (`POST /auth/verify-otp`, which signs them in) and land on a **pending-approval** screen. A super-admin **approves** (unlocks access; a dealer is also marked subscribed) or **rejects** (blocks access, with a reason). Firms created by a super-admin or via an agent invitation are `APPROVED` by default, so only self-registrations are gated.

> **Access gate.** While a linked dealer/agent firm is `PENDING`/`REJECTED`, its token is accepted only on `/auth/*` routes (e.g. `/auth/me`, logout); every other authenticated route returns **403 `4021`**. The token carries `approvalStatus`; `GET /auth/me` returns the fresh (DB-read) value so the pending screen can detect approval, then refresh the token.
>
> **Paused firms are a separate, stricter gate.** If the super-admin has paused the firm (`isActive: false`), every authenticated route returns **403 `4022`** — with **no `/auth` exemption** (`GET /auth/me` included) — and it is checked **before** the `4021` gate. See **Paused firms** under [Using the JWT](#using-the-jwt).

### POST /api/v1/registrations

**Public.** Create a self-registration. Provisions the dealer/agent firm (`PENDING`) + login user (email unverified) + link, then emails a signup OTP.

Body: `registerAs` (`DEALER`|`AGENT`, req), `applicantName` (req), `firmName` (req), `emailId` (req), `mobileNo` (req), `password` (req, min 8), `whatsappNo?`, `address?`, `city?`, `state?`, `pincode?`.

Success `201`: `{ emailId, registerAs }`. Then verify via `POST /auth/verify-otp` (`purpose: SIGNUP_EMAIL_VERIFICATION`). The mobile number is also a login name (`POST /auth/login`). Errors: `4091` (email already an account), `4096` (409, `This mobile number is already used by another login` — logins whose email was never confirmed do not count), `4220`.

### GET /api/v1/auth/me

**Auth (any).** Returns `{ user: { userId, emailId, userName, emailVerified, dealerId, agentId, isSuperAdmin, approvalStatus, approvalReason } }` with a fresh approval state. Allowed even for a pending/rejected firm — but **not** for a paused one or a login whose access is turned off: it returns **403 `4022`** / **`4023`** like every other authenticated route. (Open tabs now poll the lighter `GET /auth/session` for this.)

### GET /api/v1/registrations

**Super-admin.** Paginated registration requests (merged dealers + agents), default `PENDING`+`REJECTED`, newest first. Query: `page?`, `limit?`, `status?` (`PENDING`|`APPROVED`|`REJECTED`). Each item: `{ kind: 'dealer'|'agent', id, firmName, applicantName, emailId, mobileNo, approvalStatus, approvalReason, createdAt }`. Errors: `4038`.

### POST /api/v1/registrations/:kind/:id/approve

**Super-admin.** Approve a registration (`kind` = `dealer`|`agent`): sets `APPROVED`, clears the reason (a dealer is also marked subscribed), emails the applicant. Errors: `4065` not found, `4038`.

### POST /api/v1/registrations/:kind/:id/reject

**Super-admin.** Reject a registration with an optional reason (emailed). Body: `{ reason? }`. Sets `REJECTED`. Errors: `4065`, `4038`.

## Platform stats (super-admin dashboard)

### GET /api/v1/platform-stats

**Super-admin.** Live numbers for the super-admin dashboard. No query parameters. Errors: `4038` (not the super-admin).

Firms counted are **real** dealers/agents the super-admin can see: agent-owned placeholder dealers are left out, and so are abandoned self-registrations (email never verified), the same rule as `GET /registrations`. Vehicle processes in the Bin (`deletedAt` set) are left out. Months are calendar months in the server's time zone (`TZ`, `Asia/Kolkata` in production). A firm counts in the month it was **created** (the approval date is not stored).

Success `200` — `data`:

```json
{
  "dealers": { "total": 12, "active": 11, "paused": 1, "subscribed": 10, "pending": 2, "rejected": 1, "newThisMonth": 3, "newLastMonth": 1 },
  "agents":  { "total": 8,  "active": 8,  "paused": 0, "subscribed": 5,  "pending": 1, "rejected": 0, "newThisMonth": 1, "newLastMonth": 2 },
  "processes": { "total": 140, "open": 60, "sold": 50, "complete": 25, "scrap": 5, "thisMonth": 18, "lastMonth": 22 },
  "months": [
    { "month": "2026-01", "dealers": 1, "agents": 0, "processes": 9, "totalDealers": 4, "totalAgents": 3 }
  ],
  "recentRegistrations": [
    { "kind": "dealer", "id": "<uuid>", "firmName": "Demo Motors", "name": "Ravi Shah", "city": "Ahmedabad", "approvalStatus": "PENDING", "createdAt": "2026-12-28T10:15:00.000Z" }
  ]
}
```

- `dealers` / `agents`: `total` = approved firms; `active` + `paused` split those by the access switch (`isActive`); `subscribed` = approved with `isSubscribe`; `pending` / `rejected` = waiting / refused requests; `newThisMonth` / `newLastMonth` = approved firms created in that month.
- `processes`: active processes by lifecycle status (`open` = no status yet) and the number created this month / last month.
- `months`: the last 12 months, oldest first, this month included. `dealers` / `agents` = sign-ups that month (any approval state); `processes` = processes created; `totalDealers` / `totalAgents` = approved firms at the end of that month (running total).
- `recentRegistrations`: the 6 newest dealers/agents (any approval state), newest first. `name` is the dealer/agent person name.
