# Workflow and storage audit

29 November 2026. Initial investigation was read-only. Existing uncommitted
Superadmin/optimization work, the running port-3000 app and ngrok are preserved.

## Module and dependency map

- Next.js 16.4.6 / React 19.3.1 / Tailwind 4: frontend route group, DukaanApp,
  SuperadminApp and shared shop components. Public routes: `/`, `/superadmin`,
  `/superadmin/login`, `/voice-test`. Custom Figma image loader remains intact.
- Runtime data: `mysql2` 3.24.6, standalone MySQL/MariaDB, string IDs. MySQLStore
  owns tenant scoping, strict Zod schemas, shop locks and nested transactions.
  Better Auth 1.7.23 separates shop/platform accounts; Firebase supports phone
  login. Historical Payload/Figma definitions remain installed for compatibility.
- No Prisma schema, Prisma package, Prisma migrations or CI workflow exists in
  this checkout. Prisma validation is inapplicable; SQL migrations are validated
  by the existing disposable runner instead.
- Bills: BillEditor → data API → resolveBillCustomer → MySQLStore; exact-decimal
  totals, immutable payments/movements, invoice counters, customer ledger/report
  aggregates and pdf-lib/fontkit Hindi invoices. No separate tax subsystem exists.
- Voice: independent Agora RTC/RTM/managed-tool + ARES/managed LLM/Murf and Sarvam
  HTTP speech/LLM paths → shared command/draft/repository boundary. Session
  context is encrypted; voice_actions provides revision-based replay protection.
- WhatsApp: saved consenting customer → reviewed invoice delivery → existing
  invoicePDF → configured Meta media/message APIs → stored message ID → signed
  webhook/monotonic receipts. Tests must not send real messages.
- PWA/offline: three shell precache paths, network-first static assets, per-owner/
  shop IndexedDB and existing device workspace state. Business APIs are not cached.
- Audio: bounded in-memory MediaRecorder/AudioContext chunks, abortable HTTP and
  object URLs; no server recording/upload persistence was found. PDF generation
  is in-memory except the explicit synthetic preview script.
- Existing unit/UI/provider tests plus disposable database and authenticated HTTP
  runners cover current workflows. No provider/dependency removals are justified:
  Firebase, Agora SDKs, Sarvam/Murf adapters and Payload peers have live or
  compatibility imports. Lockfile versions will be preserved.

## Storage baseline (allocated KiB)

| Path                  |       KiB | Purpose / deployment handling                                           |
| --------------------- | --------: | ----------------------------------------------------------------------- |
| Workspace total       | 3,400,256 | About 3.24 GiB of development files, not an application download        |
| node_modules          | 1,489,084 | Installed dependencies/development tools; preserve reproducible install |
| .next                 | 1,564,132 | Mixed production build, active dev output and rebuild cache             |
| .next/cache           |   863,744 | Rebuild acceleration; not production runtime content                    |
| .next/dev             |   680,888 | Active development output; preserve while server is running             |
| .next/server          |    13,144 | Current production server build; runtime dependencies are additional    |
| .next/static          |     5,120 | Current production JS/CSS; required for deployed browser app            |
| .next-test            |   316,048 | Reproducible disposable-test build, not app data or production output   |
| .git                  |     7,884 | Repository history; no garbage objects found; preserve                  |
| src                   |     1,592 | Source code; not the cause of gigabytes                                 |
| tests                 |       432 | Tests/fixtures; exclude from deployment                                 |
| public                |       684 | Required icons/fonts/static assets; preserve                            |
| output                |        16 | Synthetic PDF preview; preserve, excluded from deployment               |
| .tmp                  |    18,708 | Local tooling/reference files; inspect rather than blindly delete       |
| .pnpm-store           |         0 | Configured workspace cache currently empty                              |
| ~/.npm                | 3,951,920 | Shared cache outside project; not part of workspace total; preserve     |
| ~/Library/Caches/pnpm |   984,712 | Shared external cache; preserve                                         |
| ~/Library/pnpm/store  | 3,011,468 | Shared external store; preserve                                         |

No oversized production images, duplicated disk recordings, persistent application
audio files or unbounded file logger was found. Multiple dependency versions are
not automatically unused packages; the prior security report remains relevant.
No secrets or private customer filenames were included in this size report.

## Confirmed problems and scoped plan

1. Cancellation uses bill-item quantities rather than original sale/return
   movements. Restored/imported/partially returned history can over-restore stock.
   Override-access updates also read before obtaining the shop lock. Read fresh
   locked state, reverse only net recorded sale movements, preserve paid/partial
   ledger restrictions and make repeat cancellation a no-op. Permit an otherwise
   eligible cancellation after entitlement expiry without granting new-sale access.
2. Manual bill POST has no durable retry key. A lost success response can create a
   second invoice. Reuse existing immutable audit metadata plus the shop lock for
   scoped request IDs/hashes; no new schema is needed. Create/reuse customer and
   bill in that same transaction. Validate new draft mobiles at the request boundary.
3. Draft customer details can be erased when a voice command repeats the same
   pending customer name. Preserve matching entered details across item additions;
   explicit different-customer selection remains a deliberate change.
4. All voice mutations are currently drafts and every completed bill is forced
   through confirmation. Add a narrow automatic path for one complete, unambiguous
   new ordinary catalogue bill with explicit quantities/prices and a known customer.
   Reuse the exact existing save/validation/transaction/replay boundary. Existing
   draft edits, custom items, missing fields, payments, cancellation and other
   consequential operations retain review. No provider configuration changes.
5. WhatsApp recipient validation rejects normalizable local Indian numbers.
   Normalize without guessing other countries. More seriously, failures before
   the message API is even attempted are marked uncertain, permanently blocking
   safe retries. Distinguish pre-send failure, explicit rejection, and genuinely
   uncertain message submission; preserve message-ID/webhook deduplication.
6. The delivery review retains its request ID across changed bill IDs and can
   accept a late old preview. Scope the request ID and responses to the bill;
   prevent dismissal while sending and retain the existing look/confirmation.
7. Legacy voice playback revokes object URLs only on natural completion, leaking
   interrupted/failed playback URLs. Centralize release on replacement/error/unmount.
8. The service worker admits query-bearing `/` URLs (including password reset
   URLs) as cache keys and retains static chunks indefinitely. Exclude query/private
   requests and bound static entries without touching business IndexedDB records.

## Suspected / not yet reproduced

- No evidence that 3 GB is customer data, audio recordings or Git history.
- The live user's exact cancellation failure has not been exercised on business
  records. Paid/partial bills are intentionally restricted by the accounting model;
  do not bypass that rule or invent a refund path.
- Existing new-customer resolution already normalizes/reuses records under the
  shop lock and rolls back with a failed bill. Extend its regressions; do not
  rebuild it or rewrite existing customer rows.
- External Meta delivery, physical speech/playback and browser overlap issues
  require controlled live/device checks. No new billing screenshot is attached.
  Preserve the current design and use existing responsive/markup regressions.

## Change / compatibility plan

Likely files: MySQLStore, bill request/customer validation helpers, bill data route,
BillEditor, voice repository/conversation/tool/prompt/client result handling,
invoice-delivery/review, legacy playback, service worker and focused tests.
No architecture, authentication, provider configuration, schema fields or applied
migrations are replaced. Legacy clients without request IDs remain supported.

The current request explicitly changes the former all-bills-confirm policy for
complete ordinary new bills. Never extend that permission to edits, custom items,
payments, refunds, cancellation, messages or test sessions. Save success must come
from the backend and retries must replay its saved record.

User approved removal of the verified `.next-test` build after testing. Before
removal, verify all isolated test servers have exited. Preserve the active `.next`
and ngrok service, PDFs, uploads, database records and shared package caches.
Measure again after that approved cleanup; do not run automatic data cleanup.

Required Make skills remain unavailable. Fallback sources are installed Next.js
server/client, route-handler and output-tracing guides, installed mysql2 types,
existing Zod/schema/store/transaction patterns and existing provider tests. No
Payload content/schema mutation is planned.

## Verification plan

- Reproduce cancellation/retry/delivery defects using only a disposable database
  and mocked providers; add concurrent/replay/rollback/tenant regressions.
- Exercise ordinary Hindi/Hinglish/English complete bills and unsafe/incomplete
  alternatives, on both independent engine paths; no live messages in tests.
- Run the full suite, typecheck, production build, formatting and migration checks.
- Record production build components separately from development/cache totals.
- Keep **Verify production delivery** pending until `figma make verify-deploy`,
  its production route table and every public route have been verified. Browser
  and physical provider results must be distinguished from HTTP/mocks.

## Implemented results — 29 November 2026

### Cancellation and manual saving

Cancellation now re-reads the bill inside the shop transaction/lock, restores only
the net recorded sale movements after earlier returns, and treats repeated
cancellation as a no-op. Historical bills without recorded stock sales do not add
stock. Paid/partially paid bills and bills with payment records retain the existing
accounting restriction; no refund workflow was invented. An expired plan may
cancel eligible history but still cannot create a new sale. Original invoice
lines and audit history remain preserved.

Manual bill saving now accepts an optional UUID request ID. Existing audit metadata
stores its hash and result within the customer/bill transaction under the shop
lock. Concurrent/repeated identical requests return the same authorized bill and
linked customer. Reusing a successful key with different details returns 409.
The editor retains its key after a failed/uncertain response and prevents duplicate
submits. Old clients without a key retain their response contract. New-customer
mobile validation applies to requests, without rewriting existing customer rows.

### Voice and customer drafts

The forced confirmation source was the shared confirmDraft boundary and prompts.
New shop sessions explicitly enable the narrow ordinary-bill path. A one-shot,
complete new bill for a known customer and catalogue products with explicit
quantities/prices can use that same transactional save boundary without a second
spoken confirmation. A private server capability authorizes this path; the public
confirmation endpoint still requires confirmation. Existing session/action and
tool/turn replay protection ensures one invoice. Test sessions, old clients,
custom items, uncertain details, reviewed/typed drafts, edits, payments and
cancellation retain review. Failures preserve the draft and return an actual error.

Hindi, Hinglish and English forms of the supplied Ramesh/2 kg/50 example parse
deterministically. Customer/product resolution, stock, entitlement and price
validation still run. The exact auto-save tests assert one ₹100 invoice and one
stock deduction. Matching a repeated pending customer name preserves entered
mobile/address/notes; explicit selection of a different customer remains deliberate.
Customer creation/reuse and bill linking remain atomic and tenant-scoped.

The client exposes a derived billing-state attribute for IDLE, LISTENING,
PROCESSING, VALIDATING, READY_TO_SAVE, SAVING, COMPLETED, NEEDS_CLARIFICATION and
ERROR using actual request/session/draft flags. This is UI state reporting, not a
claim that every synchronous server stage is separately animated. Successful
automatic saves refresh records once and use the existing voice receipt paths.
Agora, Sarvam and Murf configurations were preserved.

### WhatsApp and bounded resources

Saved customer mobiles now use the existing normalization rules, including Indian
local numbers. Consent, bill/customer linkage, cancelled-bill restrictions,
signature checks and provider-ID persistence remain enforced. Upload/configuration
failures before message submission are failed and can be reviewed/retried. A
timeout after attempting the message POST remains uncertain and blocks an unsafe
resend. Explicit rejection is failed; acceptance is not delivery. Verified webhook
events drive delivered/read status through the existing status machinery.

The review modal scopes request IDs/previews to a bill, discards late old responses
and blocks dismissal while sending. A safe failed retry starts a fresh review by
closing/reopening it; uncertain sends require status reconciliation. The existing
mock timeout fixture was corrected to timeout during message submission, rather
than media upload, and separate upload-failure regression coverage was added.

Legacy playback releases interrupted/failed object URLs and handlers. Sample
audio previews keep only the four displayed URLs. Service-worker static cache
entries are capped at 256 while preserving offline shell entries; query-bearing,
RSC and private API requests are excluded. Business IndexedDB is untouched.
No speculative dependency removal, stale stock/payment cache or UI redesign was
introduced by these repairs.

## Files changed for these repairs

| Area                                | Files                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Transactions and request validation | `src/lib/mysql/store.ts`, `src/lib/bill-request.ts`, `src/lib/bill-customer-fields.ts`, `src/app/(frontend)/app-api/data/[resource]/route.ts`                                   |
| Editor and drafts                   | `src/components/shop/InvoiceModules.tsx`, `src/lib/voice/commands.ts`                                                                                                           |
| Shared voice workflow               | `src/lib/basic-commands.ts`, `src/lib/voice/{ordinary-bill,repository,conversation,agora-tool,catalog,sessions,prompt,client-state}.ts`, `src/components/voice/VoiceAITest.tsx` |
| Delivery and playback               | `src/lib/invoice-delivery.ts`, `src/components/voice/InvoiceDeliveryReview.tsx`, `src/components/shop/VoiceModule.tsx`                                                          |
| Offline cache                       | `public/sw.js`                                                                                                                                                                  |
| Regression coverage                 | `tests/{ordinary-bill,service-worker,workflow-repairs,voice-client-state,voice-http,whatsapp-status}.test.ts`, `scripts/test-disposable.ts`, `scripts/test-unit.ts`             |
| Reports                             | This document and refreshed existing voice/Agora HTTP/performance JSON artifacts                                                                                                |

The working tree also contains earlier Superadmin work documented separately in
`SUPERADMIN_REDESIGN.md` and `APP_OPTIMIZATION_REVIEW.md`. That work was preserved.
This repair phase added no migrations, dependencies or lockfile changes and did
not apply migrations to business data. The existing `011_platform_indexes.sql`
belongs to the preceding Superadmin work, not a new workflow schema change.

## Executed verification

- `pnpm test:unit`: **169 passed** (108 server/pure, 61 client/UI), zero failures.
- `pnpm test:disposable`: **82 passed**, zero failures. This includes 10 MySQL,
  31 voice, 6 integrations, 13 providers, 10 platform HTTP, 1 voice HTTP, 2 Agora,
  and 9 critical workflow tests. Nested HTTP suites additionally report 76
  platform checks, 152 voice checks and 97 Agora assertions; these are not added
  again to the Node test total. The random disposable database was removed.
- Critical workflow coverage: concurrent/repeated cancellation, net returns and
  imported history, ledger consistency, expired-plan rules, paid-bill protection,
  concurrent manual retries/hash conflict, customer rollback/reuse and tenant
  isolation, draft detail preservation, three-language ordinary auto-save on both
  shared engine boundaries, duplicate callbacks, failed-save draft recovery,
  review-only alternatives, WhatsApp upload failure/retry, uncertainty, duplicate
  prevention and signed webhook delivery. All provider transports were mocked;
  no real customer messages were sent.
- `pnpm typecheck`: passed. `pnpm build`: passed with TypeScript enabled.
  Production route table marks `/`, `/superadmin`, `/superadmin/login` and
  `/voice-test` static. Operational/auth APIs intentionally remain dynamic.
- Temporary production server: all four public routes HTTP 200, **17 unique
  referenced production assets** returned nonempty responses. Signed-out auth,
  bill and platform APIs returned 401. Only that temporary server was stopped.
- Existing public ngrok `/` and `/superadmin/login`: HTTP 200. The development
  server on port 3000 and its ngrok process remain running.
- Targeted Oxfmt and `git diff --check`: passed after formatting corrections.
  No lint script is configured. Prisma validation is inapplicable: this repository
  uses mysql2 and SQL migrations, not Prisma. Existing migration application was
  exercised only in the disposable test database.

## Size after approved cleanup

All figures below use allocated KiB from `du -sk`; MiB/GiB are binary units.
Process inventory showed only the active port-3000 Next server, no isolated test
server, no `.next-test/dev/lock`, and no open files under `.next-test` (`lsof +D`).
Only then was the explicitly approved `.next-test` directory removed.

| Measurement                           |             Allocated KiB | Meaning                                                                |
| ------------------------------------- | ------------------------: | ---------------------------------------------------------------------- |
| Initial workspace                     |                 3,400,256 | 3.24 GiB before repairs/builds                                         |
| Immediately before cleanup            |                 3,416,868 | Includes new test/build artifacts                                      |
| Removed `.next-test`                  |                   323,460 | About 316 MiB of regenerable test bundles                              |
| Final workspace                       |                 3,093,584 | About 2.95 GiB; ongoing dev activity can change this                   |
| Final node_modules                    |                 1,489,084 | About 1.42 GiB, preserved                                              |
| Final mixed `.next`                   |                 1,573,444 | Includes both build and active development/cache output                |
| `.next/cache`                         |                   863,188 | Build cache; not production browser content                            |
| `.next/dev`                           |                   690,792 | Active development output; preserved                                   |
| `.next/server`                        |                    13,120 | Production server build                                                |
| `.next/static`                        |                     5,120 | Production static bundles, about 5 MiB                                 |
| Remaining `.next` excluding dev/cache |                    19,464 | About 19 MiB production build/manifests; excludes runtime dependencies |
| Source / tests / public / Git         | 1,616 / 464 / 684 / 7,884 | All preserved                                                          |

Net workspace reduction from the initial baseline is about **299.5 MiB**; the
cleanup itself removed about **315.9 MiB**. Build/dev growth accounts for the
difference. Shared pnpm/npm caches, invoices, uploads and database data were not
deleted. The roughly 19 MiB build is not a complete deployment archive: traced
runtime dependencies and host packaging are additional. Actual Figma upload size
cannot be verified without the platform deployment lifecycle. Deployments should
exclude `.next/dev`, `.next/cache`, `.next-test`, tests and local tooling artifacts;
do not strip dependencies based solely on their folder size.

## Outstanding limits and rollback

**Verify production delivery remains pending.** Running `figma make verify-deploy`
failed because the `figma` command is unavailable. Local production route/asset
checks do not replace that platform gate. Browser visual/responsive inspection,
physical-device speech/playback/provider switching and real Meta delivery/read
receipt with an authorized controlled number remain unverified. No new billing
screenshot was supplied; no overlapping-layout defect was reproduced visually.
The user's exact business-record failure was not exercised against live invoices.

The installed Node version is 24.15.0, below the declared >=24.22.1, although these
checks passed. The preceding dependency audit still records 26 advisories
(1 high, 17 moderate, 8 low); dependencies were not upgraded or rescanned during
these workflow repairs. These are release follow-ups, not passing release gates.

Rollback should restore only the reviewed repair hunks/files using a retained
patch or version control, preserving unrelated Superadmin changes. No database
rollback is needed for this phase because no schema changes were added/applied to
business records. Code rollback does not undo any subsequently saved invoices,
customers, audit events or stock movements; never restore/reset business data to
roll back application code. `.next-test` regenerates on the next disposable run.
