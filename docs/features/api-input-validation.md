# API input validation

## What it does
Every API route checks ids from the URL, JSON bodies and query parameters before touching the database, so bad input gets a 400 or 404 with a Portuguese message instead of a 500.

## Key files
- `lib/validation.ts` - `parseId`, `parseIntParam`, `YEAR_RANGE`, `readBody(req, schema)`, `notFound`, the field builders `requiredText` / `optionalText` / `emailField` / `passwordField` / `userRoleField`, `LIMITS` (text lengths), and `churchFields` (shared by register and the super-admin church form)
- `lib/db-limits.ts` - `MAX_DB_INT`, dependency-free so client code can import it
- `lib/report-schema.ts` - report body schema (shared with the form); counts capped at 1,000,000, ids at `MAX_DB_INT`
- `lib/password.ts` - `passwordError`, wrapped by `passwordField`

## How it works
- Ids from the URL go through `parseId`: only 1-10 digits, between 1 and `MAX_DB_INT`. Anything else is treated as not found (404).
- JSON bodies go through `readBody`. Bad JSON, a body that is not an object, or a failed zod check gives 400 with the first issue's message. Routes then use `body.data`, which is already trimmed, lowercased (emails) and with blank optional text turned into `null`.
- Text limits (`LIMITS`): names 200, city 100, email 254, CNPJ 20, prontuário 50.
- Partial updates (`PUT /api/admin/igrejas/[id]`, `/api/usuarios/[id]`, `/api/pessoas/[id]`) mark every field `.optional()` and pass `body.data` straight to Prisma, which skips undefined fields.
- `PUT /api/igreja/config` keeps the current name or city when it is sent blank, and clears the other fields when blank or absent (the form always sends them all).
- `POST /api/admin/igrejas` creates the first admin only when admin fields are sent. Once any is sent, all three must be valid.
- Query params: `dizimistas/*` require `year` in `YEAR_RANGE` and months 1-12 (400 otherwise). `GET /api/relatorios` ignores a year outside the range.
- Login and change-password read the body with `.catch(() => null)` and require string fields, so malformed JSON gives 400.

## Decisions and gotchas
- Never pass `Number(id)` to Prisma. `NaN` or an id above the Postgres `integer` range (2,147,483,647) makes the query throw, which is a 500. `z.int()` alone is not enough either, because it accepts up to 2^53.
- Do not import `lib/validation.ts` from code that runs in the browser (such as `lib/report-schema.ts`). It imports `lib/password.ts`, which would pull bcrypt into the client bundle. Shared limits belong in `lib/db-limits.ts`.
- Give zod checks Portuguese messages. Its defaults are English (`Invalid input`, `Too big: ...`) and reach the user through the `error` field.
- `POST /api/pessoas` still filters unknown roles out silently, while `PUT /api/pessoas/[id]` rejects them with 400. This was left as is: the POST is also called without waiting for the reply from the report form (`components/report-form/steps.tsx`) and from `/pessoas/nova`, and neither sends unknown roles.
- Request body size itself is not limited by the app; the Vercel function limit (4.5 MB) applies. The field limits keep what reaches the database small.

## How to verify it
Run on 2026-11-28 with `next start` against the real database and a throwaway church (deleted afterwards). Each case gave the stated result:
- `GET /api/pessoas/abc` and `/api/pessoas/99999999999`, `GET /api/relatorios/99999999999`, its `/download`, and `PUT /api/usuarios/abc`: 404.
- `POST /api/auth/login` with body `{"email":` (malformed): 400. Register with `cnpj: 1`: 400 "CNPJ inválido". Register without a password: "Senha é obrigatória".
- `POST /api/usuarios` with a 201-character name, role `SUPER_ADMIN`, or body `[1,2]`: 400. `PUT /api/usuarios/[id]` with `active: "false"`: 400.
- `PUT /api/igreja/config` with a 21-character CNPJ: 400. With a blank name: the name is unchanged.
- `PUT /api/pessoas/[id]` with role `papa`: 400 "Categoria inválida". With duplicate roles: stored once.
- `GET /api/dizimistas/relatorio?month=abc&year=2026`: 400. `GET /api/relatorios?year=99999999`: 200 `[]`.
- `POST /api/relatorios` with `totalPresentes: 5000000000`: 400 "Valor muito alto.". `POST /api/relatorios/download-zip` with id 99999999999: 400 "Relatório inválido".
- Not run: the super-admin routes (`/api/admin/*`), which need a SUPER_ADMIN login.
