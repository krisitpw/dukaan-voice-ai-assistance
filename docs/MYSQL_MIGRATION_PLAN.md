# Standalone MySQL migration delivery

Completed locally on 14 November 2026 after the user authorized migration and
waived the unavailable Make-specific skills. This documents a local backend
replacement; it does not claim remote Figma document transfer or public hosting.

## Database and authentication

- XAMPP MariaDB 10.4.28 at `127.0.0.1:3307`, database `dukaan_voice_ai_db`.
- The database had no tables before this migration. The additive domain migration
  creates 17 normalized tables, including separate bills and bill items; Better
  Auth creates eight canonical auth tables across separate shop/platform realms.
  A migration journal records the domain schema checksum.
- `superadmin@dukaan-app.ai` was created through Better Auth with the supplied
  password. Password hashing and signed session cookies belong to Better Auth.
  The password is not embedded in source, docs or the environment file.
- An application-owned auth secret was generated privately in `.env.local`.
  Database settings and the auth secret remain outside version control.
- The initial 14-day trial plan and platform settings were seeded. No sample
  business records remain. Temporary verification accounts were cleaned up.

## Runtime changes

All active `/app-api` routes use MySQL repositories. Server validation, tenant
scoping, server-owned fields, relationship eligibility and read/write restrictions
are enforced in the repository. SQL identifiers are allowlisted and values are
parameterized. Record IDs remain strings.

Stock deductions, inventory history and payment reconciliation run in transactions.
A shop row lock serializes stock mutations and quota reservations. Insufficient
stock rolls back the whole bill. Partial payments and refunds update balance and
status in the same transaction. Bill cancellation restores stock once; payments
and stock movements are immutable, and financial deletes are denied at the
repository boundary. Nested writes use savepoints.

The platform and shop session realms use distinct auth tables and cookies.
Public registration cannot create a platform administrator. Logout revokes all
sessions for the relevant realm. The Firebase phone-cookie logout path additionally
revokes the linked user's Firebase refresh tokens when configured.

Payload's managed route group was preserved under `legacy/payload-app`, outside
Next's active route tree. The original Payload config, collection definitions and
generated types remain as mapping references. They are not an active database
backend. `/superadmin` is the application console; the old CMS `/admin` is not
part of the standalone app. The Figma image loader and existing app layout remain.

`pnpm build` now invokes Next's webpack build with TypeScript errors enforced.
Turbopack's CSS worker repeatedly failed to bind its internal port in this
execution environment; webpack passed. Standard Next output is used with
`pnpm start` for local production serving.

## Verified results

| Check | Result |
| --- | --- |
| MySQL TCP connection | Passed against port 3307 and the requested database. |
| `pnpm db:migrate` | Passed. Second execution reported the domain migration already applied; no reset. |
| `pnpm db:seed` | Passed; trial plan and platform settings created. |
| `pnpm typecheck` | Passed. Existing Firebase/provider typing and Payload logout import errors were removed from the active runtime. |
| `pnpm test:mysql` | Seven checks passed, with transaction fixtures rolled back. Tests cover tenant isolation, invalid relationships/data, stock rollback, payments/refunds/overpayment rollback, cancellation, note edits preserving status, immutable history, plan limits and expired-plan reads. |
| Local production build | Passed; production route table marks `/` and `/superadmin` static (`○`), application APIs request-time (`ƒ`). |
| Actual HTTP verification | 25 checks passed against the production server, including the supplied superadmin password, persistent sessions, all nine platform resource views, shop signup/trial/login, cross-realm rejection, concurrent bill stock protection, partial payments, financial reports, invoice PDF and logout revocation. |
| Test fixture cleanup | HTTP script removes only its own temporary shop records; repository test fixtures roll back. The requested superadmin is retained. |

Static pages contain the application shell. Account and business data are fetched
from uncached, authenticated MySQL API requests; later requests see committed
records without rebuilding the static shell.

## Remaining limits

- No remote Payload documents were accessible; existing remote records have not
  been exported or imported. Preserve the source backend until any separate data
  transfer is completed.
- Several pre-existing UI controls are unfinished (product/customer/expense
  actions, selected-bill navigation and some filters). This migration replaces
  backend persistence and authentication; it does not claim those UI workflows
  are completed. See the historical `APP_REVIEW.md`.
- Provider, WhatsApp, Firebase and email delivery require real server credentials
  and provider configuration. No external provider delivery was tested.
- Local Node/pnpm versions differ from `.mise.toml` and produce engine warnings.
- The browser automation host and Figma `verify-deploy` CLI were unavailable.
  HTTP, database, type and build checks are local evidence, not browser visual QA
  or a Figma Publish.

Subsequent delivery: `SHOP_MODULE_REPAIR.md` records the completed shopkeeper UI,
integration forms, 34 regression checks, 27 production HTTP checks and the
authorized Deepgram authentication result. Its external-testing limits apply.
