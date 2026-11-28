# Auth and tenancy

## What it does
Users log in with email and password and stay signed in for 7 days. Each church is a tenant: a user only ever sees their own church's people, reports, and tithes. A church can sign itself up at `/registrar`, which creates the church and its first ADMIN user.

## Key files
- `lib/session.ts` - `SessionPayload` type, JWT `encrypt`/`decrypt` (jose, HS256, 7d), `setSessionCookie`, `loadSession` (token + DB re-check), and the request-memoized `getSession()` for server components
- `lib/auth.ts` - API-route guards returning an `AuthResult` union: `requireSession`, `requireAdmin`, `requireSuperAdmin`, `requireChurchSession`, `requireChurchAdmin`; plus `rejectNonJson` for the public auth routes
- `lib/password.ts` - bcryptjs hash/verify, and `passwordError` (the one rule for new passwords)
- `lib/auth-rate-limit.ts` - login and register attempt limits, stored in the `auth_attempts` table (`AuthAttempt` model, `kind` = `login` | `register`)
- `proxy.ts` - Next 16 "proxy" (formerly middleware): redirects and coarse role gating
- `app/api/auth/login|logout|register|me|change-password/route.ts` - auth endpoints
- `app/login/page.tsx`, `app/registrar/page.tsx` - public pages
- `prisma/schema.prisma` - `Church`, `User` (`UserRole`: SUPER_ADMIN, ADMIN, MEMBER), `ChurchStatus`

## How it works
- Login looks up the user by lowercased email, refuses inactive users and users whose church is not `ACTIVE` (SUPER_ADMIN has no church), then sets an httpOnly, `sameSite: strict` cookie named `session`.
- The JWT carries `{ userId, email, churchId, churchName, role, sessionVersion }`, but only `userId` and `sessionVersion` are trusted after login. `loadSession` reloads the user and church on every check and returns `null` unless the user is active, `sessionVersion` matches the `users` row, and the church is `ACTIVE` (SUPER_ADMIN has none). Role, `churchId` and `churchName` in the returned session come from the DB, so a rename shows in the header (`app/layout.tsx`) without a new cookie.
- Both `lib/auth.ts` guards (API routes) and `getSession()` (server pages) go through `loadSession`, so deactivating or demoting a user, or suspending a church, applies on the user's next request.
- Changing the password increments `users.sessionVersion`, which signs out every other device; `change-password` sets a fresh cookie for the current one. Logout only clears this browser's cookie.
- `proxy.ts` runs on every non-static path (its matcher also skips the PWA files `manifest.webmanifest`, `sw.js`, `offline.html`, `icons/`): public auth APIs pass, logged-in users are bounced off `/login` and `/registrar`, anonymous users get 401 (API) or a redirect to `/login`, SUPER_ADMIN is sent from `/` to `/admin`, and `/admin` + `/api/admin/*` are SUPER_ADMIN-only. For pages it uses `loadSession` and deletes a cookie that no longer grants access; for `/api/*` it only checks the signature, because each route re-checks through `lib/auth.ts`.
- Login is rate-limited. Every failed login (unknown email, inactive user, wrong password) adds an `auth_attempts` row (`kind: 'login'`) with the normalized email and the client IP. Before looking up the user, login returns 429 with `Retry-After: 900` when the last 15 minutes hold 5 failures for this email from this IP, 20 from this IP, or 50 for this email from any IP. A successful login deletes that email's rows. Rows older than a day are deleted whenever an attempt is recorded.
- Register is rate-limited per IP: once the input is valid, each attempt adds a `kind: 'register'` row, and the 11th within an hour gets 429 with `Retry-After: 3600`. Blocked attempts are not recorded, so waiting an hour is enough. Validation errors (400) are not counted: they cost nothing and reveal nothing, while a counted attempt costs a bcrypt hash and may create a church or reveal that an email exists (409).
- `POST /api/auth/login` and `/api/auth/register` return 415 unless `Content-Type` is `application/json` (`rejectNonJson`).
- Every API route still calls a `require*` guard itself and filters every query by the session's `churchId`. There is no automatic Prisma-level tenant filter (deliberate: explicit is easier to debug).
- `requireChurch*` reject sessions with `churchId === null`, i.e. SUPER_ADMIN cannot call church-scoped APIs.

## Decisions and gotchas
- Custom JWT instead of NextAuth - only a credentials flow is needed; keeps deps small.
- The session is re-checked against the DB on every request (one `users` + `churches` lookup). A stateless JWT alone let a deactivated or demoted ADMIN keep admin rights for 7 days and even restore its own row. Do not authorize from `decrypt()` claims; use `loadSession` or the `lib/auth.ts` guards.
- The proxy must use the DB check for pages: if only the page rejected a revoked user, the proxy would still treat its signed token as logged in and bounce `/login` back to `/`, looping forever.
- Login and register require a JSON `Content-Type` because they need no cookie, so `SameSite=strict` does not protect them. An HTML form can only post form or `text/plain` bodies, and `request.json()` parses those regardless of type, so without the check another site could log a visitor into the attacker's church (login CSRF).
- Tokens issued before `sessionVersion` existed are read as version 0, which matches the column default, so existing sessions survive the deploy.
- Login on an unknown email runs bcrypt against a dummy hash so timing does not reveal which emails exist. Keep this if you touch the login route.
- Login attempts are counted in Postgres, not in memory: Vercel functions run on many instances that share no memory, so an in-process counter would barely slow anyone down. The block is checked before the user lookup and counts unknown emails too, so a 429 does not tell anyone that an email has an account. The per-email limit from any IP is high (50) because anyone can trigger it, and a low one would let a stranger lock a real user out.
- The IP is read only from `x-real-ip`, which Vercel sets and the client cannot choose. Do not fall back to `x-forwarded-for`: off Vercel a client can set it to anything and dodge the per-IP limit. Without the header (local runs) every request shares the `unknown` bucket.
- Login checks the password before the church status, so "Igreja inativa ou suspensa" (403) is only shown to someone who knows the password. Checking status first told anyone that the email had an account.
- Register still answers "E-mail já cadastrado" (409) for an existing email. This is deliberate: the app sends no email, so a generic reply would leave real users without a hint. It hashes the password before the lookup so timing does not tell existing and new emails apart, and rejects non-string fields with 400 before the lookup (a crash after it made a probe that created nothing).
- New passwords go through `passwordError` in register, change-password, `/api/usuarios`, and `/api/admin/igrejas*`: a string of at least 8 characters and at most 72 UTF-8 bytes. The limit is in bytes because bcrypt ignores everything after byte 72, so counting characters let an accented password be silently shortened. It also rejects non-strings, which used to skip the length check.
- `/registrar` creates churches as `ACTIVE` immediately; `PENDING` exists in the enum for a future approval step.
- Requires `SESSION_SECRET` of at least 32 bytes that is not the `.env.example` placeholder; `getEncodedKey()` throws otherwise, so a weak secret fails loudly on the first login instead of letting anyone forge cookies.
- `next.config.ts` sends `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, `nosniff` and `Referrer-Policy` on every path, and `/api/*` gets `default-src 'none'; frame-ancestors 'none'; sandbox` (it overrides the global CSP, as the later matching rule wins). Pages have no full CSP yet: that needs nonces for Next's inline scripts.
- Reports are church data: `app/culto/[id]/page.tsx` returns 404 for a session without a church (SUPER_ADMIN) instead of dropping the `churchId` filter.

## How to verify it
With `.env` set and `npm run dev` (or `npm run build` + `next start`):
1. Visit `/relatorios` logged out: redirected to `/login`. `curl localhost:3000/api/relatorios`: 401 JSON.
2. Log in as a church user: `/admin` redirects to `/`. Log in as SUPER_ADMIN: `/` redirects to `/admin`.
3. Register a church at `/registrar`, log in with it: it sees no reports or people from other churches.
4. Log in as a MEMBER in one browser; as ADMIN in another, deactivate that MEMBER. The MEMBER's next click lands on `/login`, and its API calls return 401.
5. `curl -X POST localhost:3000/api/auth/login -H 'Content-Type: text/plain' -d '{}'`: 415.
6. `curl -sD - -o /dev/null localhost:3000/login`: shows `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`; an `/api/*` response shows the strict CSP.
7. Rate limit (set `x-real-ip` yourself; locally nothing else sets it): 6 wrong logins for one email from one IP give 401 five times, then 429 with `Retry-After: 900`. The same email from another IP still gets 401. Afterwards delete the test rows from `auth_attempts`.
8. Register: 11 valid sign-ups from one `x-real-ip` (use emails that already exist to create nothing) give 409 ten times, then 429 with `Retry-After: 3600`; an invalid body from that IP still gets 400, and another IP still gets 409. Run on 2026-11-28 (the first sign-up created a test church, deleted afterwards), together with a login re-check after the table became `auth_attempts`.

Run on 2026-11-28 with `next start` against the real database, using a throwaway church that was deleted afterwards: steps 4-6 passed (deactivated MEMBER: `/api/auth/me` 401, `/relatorios` 307 to `/login`). Also checked: an ADMIN editing itself gets 400; change-password rejects a number and a 74-byte password and accepts 72 bytes; after it, the old cookie gets 401 and the new one 200. Send accented test bodies from a UTF-8 file (`--data-binary @file`): Git Bash on Windows garbles accents typed in a curl argument. Steps 1-3 were not run. Step 7 was run the same way, and so were the other limits: 21 different emails from one IP (the 21st gets 429), a successful login after 4 failures resetting the count, and 50 failures on one email over 10 IPs (the 51st, from an 11th IP, gets 429). The correct password also gets 429 while the block lasts.
