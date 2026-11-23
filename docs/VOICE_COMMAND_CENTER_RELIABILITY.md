# Voice Command Center reliability repair

> Historical implementation report: the Wispr-compatible dictation module was subsequently removed at the user’s request. See [the removal report](WISPR_REMOVAL.md) for current behavior; earlier dictation references below describe the previous version.

## Audit before application changes

Active runtime: standalone Next.js, Better Auth and MySQL/MariaDB. Payload types are retained as existing TypeScript contracts; legacy Payload is not the active business database. No runtime migration to Payload/Prisma is planned.

### Audited workflow map (before repair)

| Entry | Interpretation | Dispatch/draft | Confirmation/write |
| --- | --- | --- | --- |
| Agora HTTPS | ARES → managed LLM → scoped ShopCommand callback | executeVoiceCommand → commandSchema → runCommand → encrypted conversation | authenticated conversation/confirm → confirmDraft → MySQLStore transaction |
| Agora localhost | ARES transcript → ordered client turn → understandShopCommand (local parser/configured command model) | same runCommand and conversation storage | same confirmation endpoint |
| Sarvam | Saaras recording → Sarvam structured LLM → conversation turn | executeVoiceCommand → same runCommand/storage | same confirmation endpoint |
| Text/dictation | textarea → dictation/turn → local/legacy intent mapper | separate text-only context, runCommand; currently billing-only allowlist | same confirmDraft; existing bill panel only |
| Old VoiceModule | recorded turn → ai/intent → legacy VoiceIntent → manual form | separate client-side entity/line mapping | forms use shared MySQLStore data APIs |
| Manual screens | typed validated forms | existing BillEditor/DraftReview/business forms | form submit → data APIs → same MySQLStore, not LLM writes |
| WhatsApp today | free-text customer message form | direct send endpoint | consent/integration checks, no persisted invoice delivery draft or request idempotency |

### Confirmed defects and locations

1. `src/lib/voice/dictation.ts:understandDictation/dictationTurn`: legacy intent schema and BILLING_COMMAND_REQUIRED disconnect non-bill actions. `VoiceAITest.tsx` only renders the bill panel for dictation drafts.
2. `src/lib/mysql/store.ts:update(bills)`: cancellation permits paid/partially-paid invoices and payment-linked invoices; stock is restored without an appropriate ledger workflow.
3. `src/lib/mysql/store.ts:create(products)`: initial stock lacks its corresponding immutable movement.
4. `src/lib/mysql/store.ts:find` and `src/lib/voice/{commands,extended-commands}.ts`: pagination:false ignores limit; broad product/customer scans and N+1 bill item hydration. Data route searches use LOCATE, not indexed prefix/exact search.
5. `src/app/(frontend)/app-api/reports/summary/route.ts`: loads bill/expense rows and hydrates every bill even for summary-only requests. `grossProfit` is actually sales less expenses.
6. `src/app/(frontend)/app-api/whatsapp/send/route.ts`: direct arbitrary text only; no persisted bill review, document upload, delivery confirmation or request idempotency. Existing webhook authenticates signatures and distinguishes accepted/delivered but has no invoice association.
7. `src/components/voice/VoiceAITest.tsx`: session/client connection state can become listening before agent and microphone readiness; fixed 5-second polling and UI data hooks need cancellation/adaptive behavior.
8. `tests/{mysql,voice,integrations,providers}.test.ts`: environment loading does not enforce a disposable test database before DB-writing groups. Missing package scripts for quantity and command-understanding checks.
9. `src/lib/voice/repository.ts:confirmDraft`: replay lookup precedes validation of explicit confirmation; requires review while preserving existing idempotency behavior.

### Boundaries needing live verification

- Physical microphone, Agora RTC/agent/media events, ARES/managed LLM tool callbacks, Murf audio reception/playback, network recovery and token renewal need an authenticated browser/device and enabled providers.
- Public HTTPS callback reachability is distinct from supported localhost fallback.
- Actual Meta account readiness, customer window/template eligibility, media upload, accepted/sent/delivered/read statuses need configured credentials and an explicitly approved recipient. No real message will be sent during automated tests.
- Existing application DB must not be used for destructive fixtures. Disposable test DBs are the only exception to the no-parallel-database rule and are not a second app backend.

## Delivery checklist

- [x] Source audit and workflow map before code changes.
- [x] Shared command/confirmation path and dictation coverage.
- [x] Billing/customer/product/stock invariants and regression coverage.
- [x] Reviewed private WhatsApp invoice delivery, replay protection and tests.
- [x] Voice lifecycle/client reliability changes and mocked regression checks; device gate below.
- [x] Measured database/search/report improvements.
- [x] Disposable MySQL and authenticated HTTP acceptance.
- [x] Typecheck/build and exact test report.
- [ ] Verify production delivery and actual devices/providers.

## Instruction fallback

The project-authorized AGENTS.md fallback applies to unavailable payload-framework/nextjs-docs skills. References are installed Next.js route-handler and Client Component guides, package TypeScript definitions and existing authenticated/store/provider patterns. User instructions explicitly preserve the active standalone runtime. No unavailable skill is claimed loaded. No Payload content changes are planned.

## Implemented repair and final workflow

Text/dictation now uses `understandShopCommand` → `executeBusinessCommand` → `commandSchema` → shared `runCommand`/entity resolution → encrypted text-only context → existing BillEditor or DraftReview → authenticated `confirmDraft` → existing transactional MySQLStore. It has no RTC token, speech session or fake Wispr state. Customers, products, stock, expenses, payments, navigation, reports and supported bill edits use this boundary. Financial writes still require explicit confirmation; a model response cannot save records. Test contexts cannot save or start real invoice delivery.

Agora keeps ARES/managed LLM/Murf and its existing HTTPS callback/local fallback distinction. Sarvam keeps Saaras/Sarvam LLM/Bulbul. Both delegate business commands to the same boundary. No new Deepgram dependency or cross-engine fallback was added. Manual screens retain their validated data APIs and the same MySQLStore/transactions; manual create/update audit records now share the business transaction. The old VoiceModule is an unmounted legacy recorded-turn component, not a second active command center; it was not expanded.

Bill cancellation now refuses paid, partial and ledger-linked invoices, and restores stock once for eligible unpaid invoices. Opening product stock creates an immutable movement. Unit changes with existing stock/history are refused. Unknown custom products require explicit approval and final bill review. Creating a missing customer suspends and then restores the current bill. Catalog quantities, compatible-unit conversion, rates, totals and persisted relationships remain server validated.

The most consequential additional defect was Zod defaults on partial schemas: an empty confirmation edit could overwrite a reviewed kg unit with piece and stock with zero. `parseDraftFields` now keeps only submitted keys; expense follow-ups also preserve reviewed category/payment method. Customer submission uses the controlled selected ID so asynchronous choice loading cannot silently drop the selected customer.

Existing decimal normalization fixes are preserved and expanded with signed exact aggregation. `calculateBillAmounts` remains the BigInt financial layer; `sumDecimalAmounts` combines stored signed four-place amounts. SQL summaries aggregate DECIMAL values. Fifteen fractional/decimal expressions passed parser → draft → confirmation → real MySQL persistence → cancellation/stock restoration in the disposable test DB, including all seven requested fractions and direct decimal values plus 500 grams. Real structured external LLM interpretation remains a separate unverified provider gate.

Text turns keep recent reply bodies plus a bounded processed-ID ledger: an evicted reply cannot reapply its command. At 500 turns, the context refuses new turns while retaining the draft for save/cancel. Revision/version checks still prevent stale concurrent drafts. Existing authenticated confirmation replay returns the original saved record, after validating explicit confirmation.

## Reviewed WhatsApp invoice delivery

Both manual invoice review and `send_bill_whatsapp` open the same InvoiceDeliveryReview. The server loads the saved bill and linked customer in the authenticated shop, verifies E164/opt-in, subscription and configured integration/webhook, and hashes the reviewed invoice/recipient/consent snapshot. A ten-minute draft requires the explicit `send invoice` confirmation. It rechecks current values before claiming the send.

The server generates the existing private PDF and uploads it directly to Meta, then sends a document by uploaded media ID. No permanent public invoice link is introduced. This follows the official [Meta document-message example](https://www.postman.com/meta/whatsapp-business-platform/request/zjtbdpz/send-document-message-by-id). Account/window/template eligibility is decided by Meta and is not established by local readiness checks.

A shop/user/request key and transactional claim prevent duplicate confirmations. New sends for an invoice with sending/uncertain outcomes are blocked. A timeout never triggers an automatic resend. Accepted, sent, delivered, read and failed are distinct; signed webhooks advance statuses monotonically. A verified receipt inbox handles webhook arrival before the send response is persisted. If Meta acceptance is known but subsequent persistence fails, the message ID is retained with an uncertain outcome for reconciliation. Uncertain records deliberately require operator/provider investigation; there is no automatic resend or forced reset endpoint.

## Database, search and timing

Migration 009 adds delivery drafts and verified receipt tables. Migration 010 adds nonunique tenant lookup/date indexes. Both applied successfully in disposable MariaDB and then in the existing local DB via `pnpm db:migrate`. Applied migrations 001–008 were unchanged. Before/after local counts matched: bills 3, customers 0, products 1, payments 0, inventory movements 1. No application fixtures, restores, deletes or destructive migrations were executed.

Product/customer choice controls now request bounded pages of 30 with 200 ms debouncing and fetch selected IDs separately. Server search uses escaped indexed prefixes; voice resolution uses scoped exact/alias/SKU lookups. Obsolete list/choice requests abort on change/unmount. Batch bill-item loading removes the normal N+1 hydration path. Dashboard/report summaries and voice insights aggregate in SQL; insights return at most 100 low-stock details plus the complete count and top five products. CSV/backup exports intentionally retain complete reads, and the legacy `pagination:false` store contract remains for those operations.

Voice UI distinguishes RTC joined from microphone/agent readiness, guards closed callbacks, surfaces blocked playback and adapts polling while hidden. A bounded MySQL pool queues at most 100 requests and has a connection timeout. Optional `DUKAAN_PERFORMANCE_LOGS=true` logs operation/status/error/timings only. Dictation and voice text-turn APIs expose Server-Timing; instrumentation covers store queries/transaction acquisition and the shared provider fetch wrapper, not every Better Auth/repository call. It does not log SQL, transcripts, customer IDs or credentials.

The reproducible disposable benchmark uses 150 invoices and 5 samples. Median audited legacy row-read/per-invoice-hydration pattern: **17.93 ms / 152 queries**; aggregate summary: **0.78 ms / 4 queries**. This is a local query-pattern comparison, not measured production before/after latency. The last authenticated dev report HTTP request took 247.47 ms including framework/request overhead. Real provider latency and production error rates have not been measured.

## Executed final checks

| Command/check | Passed | Failed |
| --- | ---: | ---: |
| test:mysql (disposable) | 10 | 0 |
| test:voice (disposable) | 31 | 0 |
| test:integrations (disposable) | 6 | 0 |
| test:providers (disposable) | 13 | 0 |
| authenticated voice-http test (disposable) | 1 | 0 |
| test:voice-actions | 24 | 0 |
| test:voice-recovery | 4 | 0 |
| test:voice-transcripts | 3 | 0 |
| test:voice-ui | 13 | 0 |
| test:voice-command-understanding | 1 | 0 |
| test:voice-quantity | 7 | 0 |
| test:shop-ui | 12 | 0 |
| test:provider-ui | 4 | 0 |
| auth-request, murf, voice-draft-feedback, whatsapp-status | 15 | 0 |
| **Total Node test cases (nested cases included by Node)** | **144** | **0** |

The HTTP test contains **63 acceptance checks**, not 63 additional Node test cases. It verifies real authentication, dictation persistence, confirmation/replay, cross-tenant denial, stock rollback/restoration, fractional quantities, report aggregation, consent, reviewed delivery, concurrent send claims, early verified webhooks, revoked consent and uncertain-send replay blocking. All database-writing test suites enforce both an isolation flag and a random whitelisted test DB name; test databases and their own servers were removed after each run. Meta send/upload responses are mocked: **zero real messages sent**.

`pnpm typecheck` and production `pnpm build` passed. Build routes `/`, `/superadmin`, `/voice-test` are static; authenticated APIs are dynamic. A temporary local production server returned 200 for all three public screens, 404 for `/_not-found`, and 401 for signed-out invoice-delivery access, then was stopped. Existing app dev server was preserved.

`pnpm run lint` failed because no lint script/linter is configured. Oxfmt and `git diff --check` passed as separate formatting checks, not lint. `figma make verify-deploy` could not execute because the Figma CLI is unavailable. Node 24.15.0 emits the existing engine warning against declared >=24.22.1; `.mise.toml` already requests 24.22.1. No toolchain version was changed.

Earlier red runs exposed the real partial-default and international-phone/ID normalization defects, then passed after fixes. Test fixture failures were corrected where they attempted cancellation of payment-linked invoices, used a nonexistent customer, used an invalid expense category, or unintentionally invoked an external model. An intermediate TypeScript check caught unknown SQL row result types; explicit boundary conversions fixed it. These failures are not represented as passing runs.

## Remaining delivery gates

Production delivery remains pending. Browser inventory returned no available browser host, so mobile geometry, real external dictation insertion, focus/keyboard behavior, microphone publication, agent presence, live ASR/tool events, Murf/Bulbul playback/interruption, physical reconnect and renewal are not verified on a device. Mocked transport tests do not establish those outcomes. Production HTTPS callback reachability is also unverified.

No approved real recipient/send was supplied for this task. Meta account readiness, customer-service window/template eligibility, real media acceptance and real delivered/read statuses remain unverified. The automated signed webhook and concurrency checks are local acceptance evidence only. These are external verification gates, not missing-skill blockers. The authorized framework-documentation fallback remains explicit; no unavailable skill was invented or loaded.

## Changed-file inventory

Paths below are the current task's changed/new files. Group purposes: voice files consolidate validated actions/drafts and preserve confirmation; MySQL/business files enforce invariants and aggregates; UI files reuse existing forms and bounded choices; invoice files add reviewed private delivery; tests/runner enforce isolated acceptance; configuration separates test outputs; documentation records evidence.

- `.gitignore`
- `docs/VOICE_COMMAND_CENTER_RELIABILITY.md`
- `docs/VOICE_HTTP_RESULTS.json`
- `docs/VOICE_PERFORMANCE_RESULTS.json`
- `docs/WISPR_DICTATION.md`
- `migrations/009_invoice_delivery.sql`
- `migrations/010_lookup_indexes.sql`
- `next.config.ts`
- `package.json`
- `scripts/test-disposable.ts`
- `src/app/(frontend)/app-api/data/[resource]/[id]/route.ts`
- `src/app/(frontend)/app-api/data/[resource]/route.ts`
- `src/app/(frontend)/app-api/dictation/turn/route.ts`
- `src/app/(frontend)/app-api/reports/summary/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/turn/route.ts`
- `src/app/(frontend)/app-api/whatsapp/invoice/route.ts`
- `src/app/(frontend)/app-api/whatsapp/webhook/route.ts`
- `src/components/shop/InvoiceModules.tsx`
- `src/components/shop/SettingsModule.tsx`
- `src/components/shop/client.tsx`
- `src/components/voice/DraftReview.tsx`
- `src/components/voice/InvoiceDeliveryReview.tsx`
- `src/components/voice/VoiceAITest.tsx`
- `src/components/voice/rtc-client.ts`
- `src/lib/audit.ts`
- `src/lib/bill-calculations.ts`
- `src/lib/invoice-delivery.ts`
- `src/lib/mysql/database.ts`
- `src/lib/mysql/store.ts`
- `src/lib/performance.ts`
- `src/lib/provider-manager.ts`
- `src/lib/voice/action-fields.ts`
- `src/lib/voice/assistant.ts`
- `src/lib/voice/commands.ts`
- `src/lib/voice/dictation.ts`
- `src/lib/voice/draft-edits.ts`
- `src/lib/voice/extended-commands.ts`
- `src/lib/voice/prompt.ts`
- `src/lib/voice/repository.ts`
- `src/lib/voice/triggers.ts`
- `src/lib/whatsapp.ts`
- `tests/assert-test-database.ts`
- `tests/integrations.test.ts`
- `tests/mysql.test.ts`
- `tests/providers.test.ts`
- `tests/voice-actions.test.ts`
- `tests/voice-http.test.ts`
- `tests/voice-quantity.test.ts`
- `tests/voice-transcripts.test.tsx`
- `tests/voice.test.ts`
- `tests/whatsapp-status.test.ts`
- `tsconfig.disposable.json`
- `tsconfig.json`
