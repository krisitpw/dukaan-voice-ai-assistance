# Superadmin audit and implementation plan

Audit date: 29 November 2026. Reference: the supplied dashboard and split login
images and the complete 23-phase brief. This is an existing standalone MySQL app;
the Payload definitions remain historical compatibility sources, not its runtime
database. Preserve previous uncommitted optimization work.

## Pre-implementation audit

| Capability | Current implementation and evidence | Classification / change |
| --- | --- | --- |
| Login/logout | `platform/auth` uses Better Auth's separate platform realm, generic invalid-login errors, active profile check, audited sign-in and session revocation. Existing HTTP verification script covers it, but the disposable runner does not yet run platform-specific acceptance. | Preserve; add disposable acceptance. |
| Session/access | `requireSuperadmin` reads platform session and active profile on every request. Shop and platform cookie prefixes/tables are separate. | Preserve; test anonymous, disabled and cross-realm requests. |
| Navigation | Eleven state-only buttons; login appears inside dashboard sidebar/header. Refresh and browser history lose selection. Mobile overlay exists. | UI/behavior improvement: isolated login and URL-backed module/detail navigation. |
| Overview | Counts plus five hydrated shops. Paid activations are summed by paging every subscription; no date filters or growth/distribution charts. | Partial; add SQL aggregates and bounded recent rows. |
| Shopkeepers | Name search, account status, pagination, detail modal, suspend/activate. No owner/email/phone search, plan filters, profile editing or provisioning. | Partial; add scoped administration operations and five-step provisioning. |
| Subscriptions | Paid/waived immediate plan assignment. No cancellation, extension, future start or management controls. Audit and mutation are separate transactions. | Partial; add transactional, audited lifecycle operations preserving history. |
| Plans | Validated create/edit. All limits are live plan configuration; subscriptions retain dates but do not snapshot limits. No hard delete. | Preserve; explain live-limit effect; add subscribers navigation and atomic audit. |
| Providers | Existing ProviderEditor/ServiceIntegrationEditor, encrypted AES-GCM secret table, blank values preserve keys, credential status is write-only. Tests distinguish configured and verified. | Preserve editors/storage/tests; improve card layout, filters and usage aggregates. |
| Voice | VoiceProviderSettings owns independent Agora ARES/managed LLM/Murf and Sarvam configuration and tests. | Preserve component and routing; do not change provider settings or claim live audio readiness. |
| WhatsApp | Encrypted configuration, credential test, signed webhook, durable messages/receipts and reviewed idempotent invoice delivery. | Preserve; add bounded status/history and aggregate display. No send action in platform UI. |
| Firebase | ServiceIntegrationEditor + encrypted paired public/private configuration and Admin access test. | Preserve; display supported login methods and distinguish OTP verification from configuration. |
| Usage | Paginated raw events, no cross-shop/provider/capability/date filtering or aggregate metrics. Units are capability-specific; voice time is estimated. | Partial; server aggregation plus bounded event and shop breakdowns. |
| Audit | Read-only platform log list; mutations are audited, but several operations audit before a nontransactional write. No filters. | Improve atomicity and filters; never include tokens or secrets. |
| Settings | Registration, support email and maintenance message only. | Real backend controls only. Read-only security/billing context and voice navigation; no fake branding/notification controls. |
| Secure provisioning | Public registration uses Better Auth signup then domain transaction with auth compensation. Existing reset-password callback and shop reset UI can activate accounts. | Missing platform operation. Reuse signup + framework-generated expiring reset token; never return a permanent password. |

## Security and data plan

- Inspect current MySQL columns/indexes read-only (completed). Existing IDs are
  varchar(128). Owners, shops, plans, subscriptions, usage and audit tables match
  migrations. Shop timestamps and global usage/audit ordering lack leading indexes.
- New operations require `requireSuperadmin`, strict server schemas, same-origin
  validation, rate limits and transactions. Raw aggregate SQL stays in the existing
  MySQL server layer, with placeholders and authenticated platform gating.
- No business-record detail access is added. Shop detail exposes counts only;
  the existing separately permissioned/reason-audited access endpoint is preserved.
- Provision through Better Auth with an unexposed random bootstrap password.
  Use its existing one-use reset-password lifecycle (default expiry one hour).
  Capture the callback only in request-local AsyncLocalStorage for explicit
  authenticated manual delivery; keep normal email reset behavior unchanged.
  Return setup links only in no-store responses, keep them in component memory,
  never logs/audit/storage. Describe email acceptance truthfully.
- Serialize provisioning/duplicate phone checks with a database advisory lock;
  compensate auth rows on domain failure. Domain records and success audit commit
  together. No production accounts are provisioned during development.
- One new additive index-only migration may be included. Apply only to disposable
  tests here; production/application migration requires a separately authorized
  deployment step. No existing migration, field or stored record changes.
- No schema fields are needed: use the existing full address field, not unsupported
  city/state/PIN columns. No new notification center or admin management module.

## Implementation order

1. Complete audit (this document).
2. Reusable green design components, accessible dialogs, login, URL-backed shell.
3. Bounded platform aggregates, searches and shop details.
4. Profile/provisioning/subscription workflows, existing plan/provider forms.
5. Analytics/audit/settings and stored WhatsApp telemetry.
6. Regression tests, isolated platform HTTP acceptance, typecheck/build.

## Documentation fallback

`nextjs-docs`, `payload-framework`, `payload-auth`, `payload-data-modeling` and
`payload-content` are not installed here. No Payload schema/content mutations are
planned. Use bundled Next.js server/client and route-handler guides, installed
`mysql2` definitions, existing MySQL patterns and Better Auth's installed public
API types and `dist/api/routes/password.mjs`. These confirm reset expiry,
framework token consumption and password hashing; do not implement those ourselves.

## Delivery checklist

- [x] Implement requested modules and real operations.
- [x] Validate changes with meaningful regressions and disposable database tests.
- [x] Typecheck, format and production build.
- [ ] Preview public routes and compare references if browser access is available.
- [ ] Verify production delivery with `figma make verify-deploy`, inspect route
  table and visit generated public routes. Remain pending if tooling is absent.
- [x] Record exact results, files, API/migration changes and remaining limitations.

Do not commit, push, deploy, run app-database migrations or alter production data.

## Delivered behavior

- `/superadmin/login`: reference-led dark-green brand panel, decorative code-native
  illustration, white login card, password visibility, accessible error/loading
  states and duplicate-submit guard. The existing platform endpoint/cookies are
  used. Client session checks redirect anonymous console visitors to login and
  authenticated login visitors back to the requested module. Pages stay static.
- One authenticated shell: grouped persistent sidebar, mobile drawer with focus
  containment/Escape, breadcrumbs, real administrator identity, account menu,
  logout and real mutation feedback. No fake notification center.
- Module/detail/tab navigation uses query URLs and browser history. Searches are
  debounced, data requests are aborted when superseded, and stale responses are
  ignored. Module-specific provider/voice UI is loaded on demand.
- Overview: database aggregates, daily shop growth and voice-session charts,
  active-plan distribution, bounded recent shops/activity and recorded paid
  assignment amounts. No fabricated percentages, MRR or settlement claims.
- Shopkeepers: joined owner/contact/plan rows, independent account/subscription
  filters, plan and text search, pagination, profile editor, detail tabs, counts,
  access suspension/activation and supported secure reset links.
- Five-step Add Shopkeeper: owner, shop, subscription, account access and explicit
  review. Duplicate owners are rejected. Better Auth creates/hashes the account;
  domain records/subscription/audit commit together and auth records are compensated
  on failure. Signup sessions are removed instead of being passed to the admin.
- Account setup: framework-issued expiring one-use reset links. Secure manual
  display/copy is supported without an email service. Email delivery uses the
  existing configured sender and reports acceptance, not inbox delivery. No
  permanent plaintext password is returned, emailed or recorded in domain tables.
- Subscriptions: explicit assignment/change, scheduled starts, extension with stale
  expiry protection and cancellation. Overlapping future replacements retain
  current access until their start. Payment history remains unchanged by extension
  or cancellation. Trial-plan reuse is rejected. Every operation records its actor.
- Plans: existing fields/validation retained, subscribers navigation and audited
  edits. No hard deletes. The UI explains that expiry dates are retained while
  plan limits/availability are live configuration, not historical snapshots.
- Providers: existing encrypted editors/test/delete components retained; separated
  WhatsApp/Firebase queries, status/model/usage display and secret-free failed-test
  audit records. Existing Agora/ARES/managed LLM/Murf and independent Sarvam
  engine configuration remain owned by the existing VoiceProviderSettings.
- WhatsApp: bounded stored message history and status counts, last verified
  receipt time, and an explicit accepted-versus-delivered distinction. This portal
  adds no send-message action and preserves the shop consent/review/idempotency path.
- Analytics: date/provider/capability/shop filters, paginated events, SQL totals,
  provider/capability grouping and top-20 shop breakdown. Capability units and
  estimated voice usage are labeled. No invented first-audio or RTC latency.
- Audit: read-only rows, date/action/admin/shop filters and expandable metadata.
  Shop status, pricing and settings mutations now commit their audit atomically.
- Settings: supported registration/support/message controls, plus accurate
  read-only security/billing context and navigation to the existing voice controls.
  Unsupported branding uploads and notification controls were not invented.

## API changes

All existing platform resources and response contracts are retained. Additive
console resources reuse `/app-api/platform/[resource]` and its platform gate:

| Method/resource | Purpose |
| --- | --- |
| GET `console-overview` | Aggregate dashboard with date filters |
| GET `console-shops` | Joined shop/owner/plan search and pagination |
| GET `shop-detail?id=...` | One shop's profile, counts, usage, latest subscriptions/audit |
| GET `console-subscriptions` | Joined subscription list and effective date-based state |
| GET `console-usage` | Paginated events and server aggregates |
| GET `console-audit` | Filtered, read-only platform history |
| GET `whatsapp-activity` | Stored message statuses and last verified receipt |
| POST `provision-shop` | Confirmed, compensated account/shop/subscription provisioning |
| POST `shop-profile` | Strictly allowlisted profile update |
| POST `subscription-action` | Confirmed assign/extend/cancel workflow |
| POST `shop-access` | Confirmed framework setup-link delivery |

Existing GET `plans` gains name search; GET `integrations` gains provider/capability
filtering. Existing POST plan/settings/shop/legacy subscription operations retain
their inputs and now audit atomically. Existing provider-test failure persistence
also emits a sanitized audit. Invalid/expired/used shop password-setup tokens now
return a useful structured 422 error instead of an opaque 500.

All new operations use strict input schemas, authenticated active platform actors,
same-origin checks for writes, rate limits, placeholders for SQL parameters, and
no-store responses. New detail endpoints return business counts, never private
invoices/customer rows. The existing separately granted/reason-audited business
access operation remains unchanged.

## Migration and preservation

`migrations/011_platform_indexes.sql` adds five indexes: shop creation order,
global usage date/provider/capability, platform audit date order, subscription
status/expiry, and voice-session creation/mode. Existing columns, tables, data,
foreign keys, applied migrations and generated Payload types were not changed.

The migration was exercised on the disposable DB. A final read-only check of
`dukaan_voice_ai_db` on port **3307** confirms migration 011 is **not applied**
there. No application/production data was reset, seeded, provisioned or migrated.

Rollback guidance: reverting the application code does not require removing the
new indexes; they can remain without changing records. If index removal is later
required, use a separately reviewed follow-up migration after checking production
query plans. Never edit migration 011 after it has been applied or assume a code
rollback restores document/payment data.

## Changed files for this redesign

- `src/components/SuperadminApp.tsx`
- `src/components/platform/{Login,Shell,ui,forms,Views}.tsx`
- `src/lib/{platform-console,platform-data,platform-operations}.ts`
- `src/lib/mysql/auth.ts` (request-local framework reset delivery callback)
- `src/app/(frontend)/superadmin/login/page.tsx`
- `src/app/(frontend)/app-api/platform/[resource]/route.ts`
- `src/app/(frontend)/app-api/platform/test/route.ts`
- `src/app/(frontend)/app-api/auth/password/route.ts`
- `migrations/011_platform_indexes.sql`
- `scripts/{test-unit,test-disposable}.ts`, `package.json` (test scripts only)
- `tests/platform-{console,http,provider-test}.test.ts`, `tests/platform-ui.test.tsx`
- This report and `docs/SUPERADMIN_DEPENDENCY_AUDIT.json`.
- Existing `AGORA_NO_SARVAM_RESULTS.json`, `VOICE_HTTP_RESULTS.json` and
  `VOICE_PERFORMANCE_RESULTS.json` were refreshed by the existing test suites.

Earlier uncommitted optimizations in the shared shop client, MySQL hydration,
rate limiter and their regression tests were preserved.

## Exact validation results

| Check | Actual result |
| --- | --- |
| `pnpm test` | Passed **236 Node tests**: 102 server/pure, 61 UI/client, and 73 disposable database/provider/HTTP tests. |
| Additional provider failure-audit regression | Passed **1** test after adding explicit success/failure/sanitization coverage. Total unique passing tests: **237**. It is included automatically in future `pnpm test:unit` runs. |
| Platform HTTP acceptance | **76 checks**: valid/invalid/inactive admins, refresh/logout, realm isolation, confirmed provisioning, duplicate owners, compensation for missing plan and missing email service, setup-link reuse/expiry rejection, strict fields, real searches, status filters, audited profile/plan/settings changes, subscription extension/cancellation/scheduling and blocked private-record access. |
| Existing business/voice HTTP acceptance | **152 checks passed** against the disposable DB. |
| Existing mocked Agora acceptance | **97 assertions passed**; no real provider requests or live latency measured. |
| Disposable database cleanup | Completed; only the random database created by the runner was removed. Real email variables are blanked in the test child environment. |
| `pnpm typecheck`, `pnpm exec tsc --noEmit` | Passed. A narrowing error found during the first final build was corrected before the successful rebuild. |
| `pnpm build` | Passed. `/`, `/superadmin`, `/superadmin/login`, `/voice-test` are all `○ (Static)` in the production route table. |
| Production HTTP preview | Temporary localhost production server: all **4 public pages**, **11 module URLs** and **17 referenced JS/CSS assets** returned 200/nonempty content. Missing URL returned 404; anonymous shop/platform/console APIs returned 401. Manifest/service worker passed. Temporary server stopped afterward. |
| Formatting and whitespace | Targeted changed-source formatting and `git diff --check` passed. No lint script is configured. |
| Browser/visual QA | Blocked: `The browser access host is unavailable`. No screenshots, authenticated browser navigation, keyboard or mobile-width interactions were verified. HTTP checks are not visual QA. |
| `figma make verify-deploy` | Unavailable: `figma: command not found`. Production delivery todo remains pending. No commit, push or deployment performed. |
| Dependency audit | `pnpm audit --prod --json` completed after the initial sandbox DNS failure. **26 existing advisories: 1 high, 17 moderate, 8 low, 0 critical.** See the dependency report. This is a release blocker, not a passing check. |

## Performance and remaining release gates

- New console metrics aggregate in SQL; paginated lists return at most 50 rows.
  Related labels are joined server-side. Charts are dependency-free SVGs with
  actual database values and accessible data lists. No dashboard computation
  downloads all shops/events to React.
- Selected records survive choice searches; searches are debounced and stale
  requests are aborted. Heavy provider/voice forms are loaded only when needed.
- The new indexes are ready for a separately authorized application deployment.
  Their live production query plans/latency have not been measured.
- The dependency audit predates any dependency changes: this redesign changes
  scripts only. The high finding is in Firebase's transitive `@grpc/grpc-js`
  **1.9.16**; the tree also contains a separate **1.14.7** through Firebase Admin.
  Other findings include Monaco/Payload's DOMPurify, UUID, glob and minimatch.
  Do not treat local tests/build as production readiness. Resolve or explicitly
  accept advisories through a separate dependency/security review before release.
- Local Node **24.15.0** is below the declared **>=24.22.1**; local pnpm is 9.15.0.
  No system toolchain or dependencies were replaced.
- Real setup email inbox delivery, Firebase OTP, external provider audio and
  WhatsApp delivery remain unverified. The secure manual setup flow was tested;
  no existing provider configuration or credentials were altered.
- The portal supports current schema fields. Owner address and separate shop
  city/state/PIN fields, configurable branding, notification infrastructure,
  payment settlement/refunds and historical plan-limit snapshots are not existing
  capabilities. Full address remains one supported field; unsupported controls
  are not presented as working features.

Release is **not approved**: browser/mobile/reference comparison, managed production
delivery and dependency remediation/acceptance remain outstanding.
