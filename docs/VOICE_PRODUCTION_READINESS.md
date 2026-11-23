# Voice production readiness

Audit date: 2026-11-23. Active architecture: Next.js, Better Auth, MySQL/MariaDB; Agora RTC + ARES + managed OpenAI + Murf. Sarvam is independent. No production credentials, business data, deployments or historical migrations are changed by this repair.

## Source of truth (audited before edits)

| Stage                | Actual implementation                                                                                     | Connection / finding                                                                                                                             |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Browser              | `VoiceAITest.start`, `rtc-client.connectRTC`                                                              | start/resume API → RTC/RTM subscribe → microphone publish; physical device proof pending                                                         |
| Session              | `sessions.startVoiceSession`, `tool-origin.resolveToolOrigin`                                             | HTTPS health check → ephemeral agent; localhost explicitly sets localToolFallback                                                                |
| Managed agent        | `agora.buildAgent`                                                                                        | ARES managed ASR → managed OpenAI → ShopCommand sync HTTP; Murf BYOK secret reference                                                            |
| Callback             | `voice/tools/[sessionId]/route.ts`, `agora-tool.executeAgoraTool`                                         | session token hash → active scoped session → strict envelope → shop/session transaction lock; replay/revision guards exist                       |
| Commands             | `commands.commandSchema/runCommand`, `extended-commands.extendedCommand`, `assistant.executeVoiceCommand` | shared business validation and tenant-scoped queries; prepares drafts, never confirms                                                            |
| Draft storage        | `repository.withConversation/saveConversation`                                                            | encrypted bounded history, shop lock and session row lock; UI polls status                                                                       |
| Confirmation         | `conversation/confirm/route.ts`, `repository.confirmDraft`                                                | explicit confirmation → version check → store transaction → action ledger + audit → actual saved ID                                              |
| UI receipt           | `VoiceAITest.confirm`, `rtc-client.speak`                                                                 | refresh records and show saved ID; receipt sent through existing Agora speech only after backend success                                         |
| WhatsApp             | `InvoiceDeliveryReview`, `invoice-delivery`, invoice/webhook routes, `whatsapp.recordWhatsAppReceipt`     | saved tenant invoice + consenting linked customer → reviewed snapshot → explicit send → private PDF → Meta acceptance → signed monotonic webhook |
| Business persistence | `mysql/store.ts`, migrations 001–010                                                                      | immutable stock/payment records, opening stock movements, exact financial calculations, SQL aggregates and tenant lookup indexes already exist   |

## Root causes found before repair

- Remote tool delivery/review directives are returned to Agora but not persisted for the polling UI.
- Status responses lack a monotonic state version; an in-flight poll can overwrite a just-confirmed draft.
- Confirmation replay returns only IDs, losing the restored bill after customer creation and omitting invoice details.
- Phone selection compares raw formatting, and product lookup fetches SKUs/barcodes without consistently matching them. Several voice exact-match paths still use unbounded reads.
- Stock commands do not use the Hindi quantity parser used by bills; item rate edits do not convert the spoken rate's unit.
- Invoice delivery status discards verified webhook error codes; the review UI does not display them.
- Existing performance logs cannot correlate tool calls to sessions/actions/revisions.

## Execution plan

1. Repair shared state delivery, replay/confirmation results and bounded lookup paths.
2. Repair review UI ordering and delivery error visibility; preserve existing forms and engine boundaries.
3. Add regressions; run isolated SQL/HTTP acceptance, Node suites, typecheck, formatting and build.
4. Record measured results and external gates below.

- [ ] Verify production delivery: requested routes, `figma make verify-deploy`, published route table and real RTC/microphone/audio. Do not mark complete from mocked/local checks.

## Documentation fallback

No `nextjs-docs`, `payload-framework` or `payload-content` skill is installed. No Payload changes or Payload data mutations are needed. Fallback sources: installed `next/dist/docs/01-app/01-getting-started/{15-route-handlers,05-server-and-client-components}.md`, installed `agora-agents/openapi.yaml` and generated SDK types, existing RTC toolkit tests, authenticated route/store patterns and migrations. Earlier reliability reports were compared with source, not accepted as current verification.

## Implemented repairs

- `conversationView` sends a monotonic turn version, current revision, complete draft, navigation, confirmation request and delivery review through turns, polls, resume and confirmation replay. The client rejects older responses, including a poll arriving after a successful save. Saving also advances the context revision. The client waits for server acknowledgements of pending managed commands before accepting voice confirmation; the server independently refuses new confirmations while a callback is executing. Confirmation replay can still return an already-saved record safely.
- A saved customer restores the suspended bill on both first confirmation and replay. Bill confirmation returns the real invoice number/ID/total on replay. Unresolved named customers cannot bypass completeness checks by submitting form edits.
- Managed WhatsApp commands persist a unique delivery review request. The client opens the existing review once per request; repeated polling does not reopen dismissed reviews. Both testing and embedded views use the same review component.
- Every validated callback records bounded in-flight activity in the existing session config, with conditional cleanup and a 25-second stale-activity limit. No migration is needed. A real local HTTP/SQL-lock test observes this state while a callback waits, then verifies cleanup. Other visible statuses derive from observed connection, microphone, agent, processing, draft and speaking state.
- Draft polling reads local state every 1.5 seconds (15 seconds while hidden). Remote provider checks run independently every 30 seconds; an upstream timeout cannot stall local draft delivery. Polling is nonoverlapping and aborts on cleanup. Transient polling errors clear after recovery.
- Callback health checks now require the expected JSON service identity, not merely HTTP 200. Production rejects HTTP, credentials, paths/query/hash, loopback and private-literal origins. Production never selects localhost fallback. HTTPS public DNS origins remain the recommended configuration; live reachability from Agora is an external gate.
- Customer writes normalize recognized Indian phone formats, including Devanagari digits, to international format. Indexed equality candidates preserve legacy local-number lookup; ambiguous customers remain unselected. No bulk rewrite of existing records occurs.
- Product name/SKU/barcode matching is consistent. Voice entity lookups use bounded pages; confirmation name resolution reads at most two matches. Stock uses the Hindi quantity parser, and rate edits convert compatible units. Multi-turn bills cannot exceed the existing 300-item limit.
- Local/Sarvam turn replay has a bounded hash ledger in addition to recent reply bodies. Changed content is rejected; an evicted result cannot cause the command to run again. Agora replay returns current authoritative state alongside the cached operation result.
- Invoice status joins preserve tenant and phone-account scope and expose numeric Meta/webhook error codes. Upstream private error text is discarded. Signed webhook ordering, explicit send confirmation, consent snapshots, private PDFs and uncertain-send protections remain in the existing delivery service.
- Route instrumentation supplies an opaque `X-Request-ID`, server timings and opt-in structured correlation for session/tool/action/revision/outcome/error code. Store SQL and measured SDK calls contribute timing data. Logs exclude tokens, transcripts, invoice content and customer phone numbers. Database timing is the instrumented subset, not total MySQL server time.
- Unmuting retries playback on the existing remote track. RTC regression coverage now cancels a reconnect while microphone acquisition is pending and proves the acquired track closes without publication or leftover listeners.

The callback envelope uses top-level `{{args.command}}`, `{{args.draftRevision}}` and system `{{tool_call_id}}`. This matches the installed SDK contract and was checked against the official [Agora custom-tool documentation](https://docs.agora.io/en/ai/platform/build/tools/custom-tools). The token remains a server-only session capability. Tests emulate substitution and call the real local endpoint; they do not establish that a live managed model invokes it.

## Command coverage matrix

All actions use the strict `commandSchema`, shared tenant-scoped store and structured `CommandResult`. The exhaustive action test in `voice-actions.test.ts` checks every enum member dispatches and cannot directly write business records. Specific multistep, validation, rollback and SQL scenarios are covered by the same action suite plus `voice.test.ts`, `voice-http.test.ts`, `agora-no-sarvam.test.ts` and `mysql.test.ts`.

| Actions                                                                   | Handler and visible result                          | Confirmation / substantive checks                                                                                                                 |
| ------------------------------------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chat`                                                                    | runCommand → response panel                         | no write                                                                                                                                          |
| `open_create_bill`, `open_billing_module`, `draft_bill`, `add_bill_items` | runCommand → bill review                            | catalog/customer selection, multiple products, units, totals, missing data, save/replay                                                           |
| `add_custom_item`                                                         | runCommand → bill review                            | explicit custom approval plus final confirmation                                                                                                  |
| `remove_bill_item`, `update_bill_item`                                    | runCommand → current bill review                    | ambiguity, quantity/rate conversion, latest revision                                                                                              |
| `set_bill_customer`                                                       | runCommand → bill customer                          | normalized phone/name, ambiguity, explicit walk-in                                                                                                |
| `apply_bill_discount`, `remove_bill_discount`                             | runCommand → recalculated totals                    | final reviewed financial save                                                                                                                     |
| `get_bill_total`, `get_bill_summary`                                      | runCommand → response/data panel                    | read-only resync; actual saved invoice lookup                                                                                                     |
| `clear_bill`, `cancel_draft`                                              | runCommand/extendedCommand → cleared/restored draft | no business write; suspended bill restored when appropriate                                                                                       |
| `draft_customer`, `draft_product`, `update_draft`                         | extendedCommand → existing DraftReview              | server field allowlists, phone, SKU/barcode, unit/prices, completeness                                                                            |
| `edit_record`, `cancel_bill`                                              | extendedCommand → existing review                   | tenant, source version, eligible unpaid bill replacement/cancellation; atomic rollback                                                            |
| `draft_stock`                                                             | runCommand → stock review                           | immutable signed movements, Hindi/unit conversion, insufficient-stock rollback and balance                                                        |
| `draft_expense`, `draft_payment`                                          | runCommand → existing review                        | categories/methods, relationship eligibility, financial confirmation                                                                              |
| `search_customer`, `search_product`, `stock`, `low_stock`, `dues`         | runCommand → response/scoped data                   | bounded selection, no writes, dues/stock compared with SQL                                                                                        |
| `report`, `insights`                                                      | extendedCommand → SQL insights/response             | IST Day/Yesterday/ThisWeek/ThisMonth, sales/count/collections/expenses/dues/average/low stock/top products; sales less expenses is not net profit |
| `navigate`, `open_bill_history`                                           | extendedCommand → existing screen                   | read-only tenant lookup for detail routes                                                                                                         |
| `request_save`                                                            | extendedCommand → existing review                   | no tool-driven confirmation; latest app revision required                                                                                         |
| `send_bill_whatsapp`                                                      | extendedCommand → InvoiceDeliveryReview             | persisted saved invoice only, recipient/consent review, explicit separate send                                                                    |

The model never receives a confirm/write command. `confirmDraft` remains authenticated and transactional, and inserts the action ledger and audit event with the business write. Existing store rules enforce tenant relationships, opening-stock movements, immutable inventory/payment history, unpaid invoice eligibility and stock rollback. No second billing or delivery system was added.

## Verification results

Final local suite counts (nested Node cases included, repeated runs not double-counted):

| Check                                                     |  Passed | Failed |
| --------------------------------------------------------- | ------: | -----: |
| Disposable `test:mysql`                                   |      10 |      0 |
| Disposable `test:voice`                                   |      31 |      0 |
| Disposable `test:integrations`                            |       6 |      0 |
| Disposable `test:providers`                               |      13 |      0 |
| Disposable authenticated voice HTTP                       |       1 |      0 |
| Disposable Agora without Sarvam + IST boundaries          |       2 |      0 |
| `test:voice-actions`                                      |      30 |      0 |
| `test:voice-recovery`                                     |       6 |      0 |
| `test:voice-quantity`                                     |       7 |      0 |
| `test:voice-reliability`                                  |       5 |      0 |
| auth-request, murf, voice-draft-feedback, whatsapp-status |      16 |      0 |
| `test:voice-transcripts`                                  |       3 |      0 |
| `test:voice-ui`, `test:shop-ui`, `test:provider-ui`       |      30 |      0 |
| `test:voice-command-understanding`                        |       1 |      0 |
| **Total**                                                 | **161** |  **0** |

The HTTP suite contains **72 acceptance assertions**; the independent Agora suite contains **89 assertions**. These are not additional Node test cases. All provider network calls in acceptance are mocked; zero real provider requests or WhatsApp sends. The runner creates a random `dukaan_test_<12 hex>` database, enforces isolation, applies existing migrations there, starts its own test server, then stops it and drops only that database. No application database migration or fixture mutation was run.

Commands: `pnpm test:disposable`; `pnpm test:voice-actions`; `pnpm test:voice-reliability`; `pnpm test:voice-recovery`; `pnpm test:voice-quantity`; `pnpm test:voice-transcripts`; `pnpm test:voice-ui`; `pnpm test:shop-ui`; `pnpm test:provider-ui`; `pnpm test:voice-command-understanding`. The four miscellaneous files were run with `pnpm exec node --conditions=react-server --import tsx --test`.

`pnpm typecheck` and `pnpm build`: pass. `/`, `/superadmin`, `/voice-test` are static (`○`) in the local production build route table; authenticated APIs are dynamic. A temporary production server returned HTTP 200 and HTML for all three public pages and the expected callback-health JSON, then stopped. This is HTTP verification, not visual or physical-device verification.

Changed-file `oxfmt --check` and `git diff --check`: pass. Repository-wide `pnpm exec oxfmt --check .`: fails on **32 pre-existing, unchanged files**. They were deliberately not reformatted as part of the voice repair. There is no lint script. Node 24.15.0 emits the existing engine warning against declared >=24.22.1; `.mise.toml` already requests 24.22.1.

Intermediate failures were corrected: typecheck rejected the new test's use of `Promise.withResolvers` under this project's TypeScript lib, replaced with ordinary Promises; two old phone assertions were updated for the requested normalization. The initial database attempt was sandbox-denied and the isolated runner was rerun with permission. These failed attempts are not represented as passes.

## Reproducible benchmarks

Run `pnpm test:disposable` to regenerate `VOICE_PERFORMANCE_RESULTS.json`, `VOICE_HTTP_RESULTS.json` and `AGORA_NO_SARVAM_RESULTS.json`. Percentiles use the nearest-rank method. The fixtures are two HTTP-test shops plus the isolated Agora shop; report comparison uses 150 invoices with one custom line each. The mixed tool run creates one customer/product, stock movements, a bill/payment/expense and edits; actual sample counts are below. Sequential local samples share the dev server/database; cold compilation is not isolated and concurrent machine load can affect results.

| Local operation                  | Samples | p50 ms | p95 ms |
| -------------------------------- | ------: | -----: | -----: |
| Mixed tool callback HTTP         |      34 |   19.2 |  27.85 |
| Instrumented SQL per callback    |      34 |    6.5 |   19.4 |
| Confirmation/save HTTP           |      12 |  22.92 |  49.06 |
| Authenticated state refresh HTTP |      20 |  11.57 |  15.16 |
| Legacy report pattern            |      20 |  28.07 |  42.15 |
| SQL report aggregate             |      20 |   1.21 |   3.06 |

Report comparison: 150 invoices, 20 samples. Audited legacy row hydration takes 152 queries; existing SQL aggregation takes 4. SQL `EXPLAIN` for tenant/name lookup selects `products_shop_name`, access type `ref`, estimated one row in these fixtures. This small fixture does not establish query plans at production scale. Pool remains bounded at 10 connections/100 queued requests; shop locks serialize financial writes. No Redis, queue or speculative new index was added.

Session startup, RTC connection, first transcript, first live tool invocation and first audio response **have no valid live p50/p95 measurements** in this environment. The UI's existing observed startup/transcript/audio counters remain; no mocked value is substituted for live latency. The 20 refresh samples measure authenticated state HTTP retrieval, not browser rendering. Instrumented database timing is per callback and includes a subset of SQL, not independent server query execution latency. These numbers must not be presented as production latency or an end-to-end speech benchmark.

## External configuration and manual production gates

Configuration names only: `APP_PUBLIC_URL` (public HTTPS root origin), `NEXT_PUBLIC_SITE_URL` (public site configuration), `NODE_ENV`; `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_DATABASE`, `MYSQL_USER`, `MYSQL_PASSWORD` (or existing opt-in socket settings); `BETTER_AUTH_SECRET`, `PROVIDER_CREDENTIALS_ENCRYPTION_KEY`; `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE`, optionally paired `AGORA_CUSTOMER_ID`/`AGORA_CUSTOMER_SECRET`; `MURF_API_KEY`; `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_GRAPH_API_VERSION`. Provider credentials can instead use the existing encrypted Superadmin configuration. `SARVAM_API_KEY` is optional and independent. `DUKAAN_PERFORMANCE_LOGS=true` enables safe server correlation logs. No values were read out or changed for this task.

- [ ] **Verify production delivery** remains pending. `figma make verify-deploy` cannot run (`figma: command not found`) in this standalone shell. No publish/deploy was requested or performed; no published route table was inspected.
- [ ] From the real public HTTPS deployment, verify the health identity and a genuine Agora managed ShopCommand callback with server-generated call ID. The server's health fetch alone does not prove Agora network reachability or live model invocation.
- [ ] Use an authenticated real browser/device: browser inventory here returned no browsers and “browser access host is unavailable.” Verify responsive review UI, microphone permission denied/allowed, publication, agent join, transcript visibility, Tool executing, processing, draft completeness, stale polls, review and explicit save, actual invoice navigation and receipt audio.
- [ ] Exercise Hindi, Hinglish and English multi-turn bills/customer/product/stock commands with Sarvam disabled. Verify the saved ID/invoice in the real tenant, then network interruption, microphone interruption, mute/unmute, reconnect, renewal and session expiry without duplicate records or abandoned tracks.
- [ ] Confirm Agora account/project permissions for ARES and managed OpenAI, and enabled Murf Falcon integration/BYOK secret provisioning. Check real Murf playback, interruptions and provider failures. There is no second Murf audio path.
- [ ] Obtain an explicitly approved recipient for a manual WhatsApp delivery test. Verify actual customer-service window/template eligibility, reviewed number/consent, uploaded PDF, signed sent/delivered/read/failed webhooks and displayed numeric Meta error code. Automated tests send no real message.
- [ ] Capture enough live samples for all requested speech-stage p50/p95 metrics and production query plans. Do not treat these local benchmarks as that evidence.
- [ ] Resolve or separately scope the 32 repository-wide formatting baseline failures and run with the configured toolchain before release.

## Exact changed files

- `docs/AGORA_NO_SARVAM_RESULTS.json`
- `docs/VOICE_HTTP_RESULTS.json`
- `docs/VOICE_PERFORMANCE_RESULTS.json`
- `docs/VOICE_PRODUCTION_READINESS.md`
- `package.json`
- `src/app/(frontend)/app-api/voice/conversation/confirm/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/draft/route.ts`
- `src/app/(frontend)/app-api/voice/session/start/route.ts`
- `src/app/(frontend)/app-api/voice/session/status/route.ts`
- `src/app/(frontend)/app-api/voice/tools/[sessionId]/route.ts`
- `src/app/(frontend)/app-api/voice/tools/health/route.ts`
- `src/components/voice/InvoiceDeliveryReview.tsx`
- `src/components/voice/VoiceAITest.tsx`
- `src/components/voice/rtc-client.ts`
- `src/lib/customer-phone.ts`
- `src/lib/invoice-delivery.ts`
- `src/lib/mysql/schema.ts`
- `src/lib/performance.ts`
- `src/lib/voice/agora-tool.ts`
- `src/lib/voice/agora.ts`
- `src/lib/voice/client-state.ts`
- `src/lib/voice/commands.ts`
- `src/lib/voice/conversation.ts`
- `src/lib/voice/extended-commands.ts`
- `src/lib/voice/repository.ts`
- `src/lib/voice/sessions.ts`
- `src/lib/voice/tool-origin.ts`
- `tests/agora-no-sarvam.test.ts`
- `tests/voice-actions.test.ts`
- `tests/voice-client-state.test.ts`
- `tests/voice-http.test.ts`
- `tests/voice-tool-origin.test.ts`
- `tests/voice-transcripts.test.tsx`
