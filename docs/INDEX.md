# Project docs

Multi-tenant Next.js 16 + Prisma 7 (PostgreSQL/Neon) app where churches record each worship service ("culto") and export the official REFC report. UI text is pt-BR. See `PROJECT_STRUCTURE.md` for the stack overview and `AGENTS.md` before writing Next.js code.

- [Auth and tenancy](features/auth-and-tenancy.md) - Login, self-registration, JWT cookie sessions re-checked against the DB on every request, roles, password rules, login/register rate limits, `proxy.ts` guard, security headers, per-church `churchId` scoping
- [Church administration](features/church-administration.md) - Super-admin church/user panel (`/admin`), church settings and user management for church admins (`/configuracoes`)
- [Service reports](features/service-reports.md) - Shared 6-step report form (create/edit), required treasurer, deacon links, zod validation, view and history with remembered month filter
- [DOCX export](features/docx-export.md) - Filling the REFC Word template: split-tag merge, multi-page tithers, floating signature images, file names with the service time, ZIP
- [PDF export](features/pdf-export.md) - Printable PDF of one or many reports: values and signatures drawn over a blank form generated from the Word template (rerun the script after template changes)
- [Tithe reports](features/tithe-reports.md) - `/dizimistas`: monthly per-person, per-day, and multi-month comparative tithe reports with PDF/XLSX export
- [Offline reports (PWA)](features/offline-reports.md) - Installable app, new reports saved on the device without internet and synced later (service worker, IndexedDB outbox, `clientId` dedupe, `/pendentes`)
- [People](features/people.md) - Person registry with roles (incl. tesoureiro), signature upload and two-colour cleanup, accent-insensitive search, name autocomplete
- [API input validation](features/api-input-validation.md) - Shared rules for ids, JSON bodies, text limits and query params in API routes (`lib/validation.ts`); bad input gives 400/404, never 500
