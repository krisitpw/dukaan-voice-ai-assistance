# Dukaan AI application review

> Historical review: the Figma backend startup blocker and four TypeScript
> errors below describe the pre-migration app. The authorized MySQL migration
> now replaces that backend, fixes the listed type errors and adds transactional
> stock/payment handling. See `MYSQL_MIGRATION_PLAN.md` for current evidence.
> The subsequent shopkeeper and integration repairs supersede the unfinished UI
> findings below. See `SHOP_MODULE_REPAIR.md` for current scope and verification.

Reviewed 14 November 2026. This is a source and local setup review, not a claim
that authenticated workflows, external providers, or production delivery pass.

## Architecture and database

- Next.js App Router / React frontend; public pages `/` and `/superadmin`.
- Payload provides app users, shops, business records, subscriptions, platform
  administration, uploads and audit records. CMS administration is `/admin`.
- `src/payload.config.ts` uses `buildFigmaConfig()` from `@payloadcms/figma`.
  Figma owns database connectivity, storage and backend secrets.
- No application code reads MySQL connection variables. An `.env` file alone
  cannot connect this export to MySQL. A standalone MySQL version requires an
  explicit backend migration and preservation plan for records and auth.
- Required Make skills (`payload-framework`, `nextjs-docs`, `payload-content`,
  `payload-data-modeling`, `payload-auth`) are not installed as accessible skills
  in this local session. `.tmp/framework.txt` contains exported Payload guidance,
  but does not supply the missing skills or managed data tools.

## Priority findings

| Priority | Finding and impact | Source |
| --- | --- | --- |
| High | Creating a payment does not reconcile the bill balance. Bill calculation treats every non-paid status as fully due, so partial payments and refunds do not produce a reliable ledger. | `src/collections/Business.ts` (`Payments`, `calculateBill`) |
| High | Stock deductions use read-then-write without passing the original `req` into nested Local API operations. Concurrent bills can lose updates; insufficient stock is clamped to zero. Bill edits/cancellation do not reconcile stock because the hook only handles creation. | `src/collections/Business.ts` (`Bills.hooks.afterChange`) |
| High | Financial DELETE restrictions exist in the custom route, while collection access still permits tenant deletes. Payload REST/GraphQL clients can potentially bypass the route restriction. | `src/collections/Business.ts` (`tenantAccess`), `src/app/(frontend)/app-api/data/[resource]/[id]/route.ts` |
| High | Bill navigation does not carry the selected bill ID. Invoice view uses `records[0]`, so clicking a different bill can display/share the wrong invoice. | `src/components/DukaanApp.tsx` (`Home`, `Bills`, `Invoice`) |
| High | Invoice UI hardcodes shop identity, address and GSTIN. Saved voice bills use AI item names without resolving product relationships, so stock deductions may not occur despite the success message. | `src/components/DukaanApp.tsx` (`Invoice`, `Voice.saveConfirmedBill`) |
| High | WhatsApp webhook POST parses arbitrary JSON and acknowledges it without verifying Meta's signature or persisting delivery status. | `src/app/(frontend)/app-api/whatsapp/webhook/route.ts` |
| Medium | Add-product is an empty handler; add-customer/add-expense, stock search/filter, reminders and report download have no complete action. These screens cannot yet deliver the advertised workflows. | `src/components/DukaanApp.tsx` (`Stock`, `Customers`, `Expenses`, `Reports`) |
| Medium | Resource loading requests only the first 100 records and silently falls back to IndexedDB for all failures, including authorization/server errors. Cache writes upsert without removing deleted records, allowing stale records to reappear offline. | `src/components/DukaanApp.tsx` (`useResource`), `src/lib/offline-store.ts` |
| Medium | Registration creates user, shop and subscription separately; its failure cleanup deletes only the user, potentially leaving an orphaned shop. | `src/app/(frontend)/app-api/auth/register/route.ts` |
| Medium | AI output validation checks only intent presence and `missingFields` array; item shape, numeric values and mandatory mutation confirmation are not independently enforced by the parser. | `src/lib/provider-manager.ts` (`extractIntent`) |
| Medium | Creating manual inventory movements writes a movement without updating the product stock. Payments and movements also need durable relationship consistency checks beyond tenant membership. | `src/collections/Business.ts`, `src/lib/tenant-integrity.ts` |
| Medium | The PDF renderer has one fixed-size page with standard Helvetica only. Hindi product names can fail encoding, and long bills can overflow the page. Shared PDF links require the shop session, so customers cannot open them independently. | `src/app/(frontend)/app-api/invoices/[id]/pdf/route.ts`, `src/components/DukaanApp.tsx` (`Invoice.shareInvoice`) |
| Medium | Rate limits and usage checks rely on process memory or non-atomic count/check/write sequences. Multiple workers or concurrent requests can bypass limits. | `src/lib/rate-limit.ts`, `src/lib/subscriptions.ts` |
| Medium | `errorResponse` handles generic status-bearing errors before `ApiError`, so 400/401/403/404/422 application errors lose their specific code and structured details. | `src/lib/app-auth.ts` |
| Medium | Logout revokes Payload sessions but only clears the Firebase session cookie locally; the UI's promise to sign out all sessions is not backed by Firebase revocation. | `src/app/(frontend)/app-api/auth/logout/route.ts`, `src/components/ShopAccount.tsx` |
| Medium | TypeScript build failures are ignored by Next configuration, and no dedicated test/lint scripts are present. A successful build alone would not prove type safety. | `next.config.ts`, `package.json` |
| Low | Expense period/budget and report trend/day labels contain fixed presentation values instead of corresponding calculated data. | `src/components/DukaanApp.tsx` (`Expenses`, `Reports`) |

## Setup changes

- Added `.env.example` with supported settings and blank optional provider values.
- Added an ignored `.env.local` with non-secret local URL and port only.
- Allowed `.env.example` in `.gitignore`; real environment files remain ignored.
- Declared the root package in `pnpm-workspace.yaml`, fixing the installed
  pnpm 9 error `packages field missing or empty` without changing dependencies.
- Expanded `docs/SETUP.md` with local commands and the database limitation.
- Preserved all collections, generated types, managed routes and Figma scripts.

## Verification

| Check | Actual result |
| --- | --- |
| Dependency install | Passed with frozen lockfile: 724 packages installed. Initial sandbox DNS failure was resolved using approved network access. Optional install scripts for `@firebase/util` and `protobufjs` were ignored by existing policy. |
| Toolchain | Local Node 24.15.0 / pnpm 9.15.0 differ from `.mise.toml` Node 24.22.1 / pnpm 10.34.3; `mise` is unavailable. Engine warning remains. |
| `pnpm dev` | Server running at `http://localhost:3000`, session started for this checkout. The initial sandbox port-bind restriction was resolved through approved execution. |
| `GET /` | HTTP 200; returned HTML has title `Dukaan AI` and app root. |
| `GET /superadmin` | HTTP 200; returned HTML has title `Dukaan AI — Platform Console` and app root. |
| `GET /admin` | HTTP 500; managed Payload administration is unavailable in this terminal context. |
| `GET /app-api/platform/auth` | HTTP 401 for an anonymous request, as expected. |
| `GET /manifest.webmanifest` | HTTP 200. |
| `GET /app-api/auth/me` | HTTP 500. Server reports `Environment ID could not be resolved. Set FIGMA_EID or initialize the project.` This is a missing managed runtime context, not a request to invent an environment ID or run platform initialization. |
| `pnpm exec next typegen` | Passed; generated Next route types. |
| `pnpm exec tsc --noEmit` | Failed with four existing errors listed below after route-type generation. |
| `pnpm build` | Failed during `buildFigmaConfig()` initialization because the managed environment ID could not be resolved. No production route table was produced. |
| `figma make verify-deploy` | Unavailable: `figma: command not found`. Production delivery remains unverified. |
| `node --check public/sw.js` | Passed. |
| Visual browser preview | Unavailable: browser tool reports `The browser access host is unavailable`. HTTP checks do not prove browser interaction or responsive layout. |
| Authenticated business and provider journeys | Blocked by managed backend context; no account creation, seeding, business writes or upstream provider calls were performed. |

Remaining TypeScript errors:

- `src/app/(frontend)/app-api/auth/logout/route.ts:2`: `payload` does not
  export `createLocalReq` from its root in the installed version.
- `src/app/(frontend)/app-api/platform/auth/route.ts:2`: same missing export.
- `src/components/PhoneSignIn.tsx:37`: Firebase `User` has no `auth` property.
- `src/components/SuperadminApp.tsx:201`: a general string is passed to a
  provider state setter expecting its provider union.

Database-backed checks require the connected Make environment. No platform
secrets were added and no schema/data/auth implementation was changed. The
database-backed app is not yet verified as functional locally or in production.
