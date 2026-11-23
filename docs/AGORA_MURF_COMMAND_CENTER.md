# Agora + Murf command-center dependency audit

> Historical implementation report: the Wispr-compatible dictation module was subsequently removed at the user’s request. See [the removal report](WISPR_REMOVAL.md) for current behavior; earlier dictation references below describe the previous version.

## Audit before edits

The embedded shop already initializes Agora; the separate comparison page initializes Sarvam intentionally. Agora settings constrain ARES, managed OpenAI and Murf Falcon. Startup checks Agora transport and Murf integration/secret provisioning, not standalone OpenAI or Sarvam credentials. The active runtime remains Next.js/Better Auth/MySQL.

| Path/function | Scope | Finding |
| --- | --- | --- |
| `sessions.startVoiceSession` | Engine selection, shared lifecycle | Sarvam capability/key checks are guarded by engine; Agora uses `agentDependencies` and SDK ephemeral sessions. |
| `agora.buildAgent/agentDependencies` | Agora only | ARES/managed OpenAI/Murf BYOK; session-bound ShopCommand. No Sarvam API calls. |
| `rtc-client.connectRTC` | Agora only | RTC/RTM/toolkit media lifecycle; no Sarvam. |
| `conversation.interpret` | Sarvam only | Explicit Sarvam LLM enable check and `sarvamFetch`; must remain independent. |
| `conversationTurn` local fallback | Shared endpoint | **Defect:** local Agora calls `understandShopCommand`, whose global default LLM can be Sarvam. |
| `command-understanding.understandShopCommand` | Text/dictation and local fallback | Deterministic parsing first; global configured model fallback needs an explicit text-provider policy, separate from live engines. |
| `command-understanding.understandIntent` | Legacy recorded/manual intent route | Global provider selection; not an Agora managed-tool dependency. |
| `voice/sarvam` and conversation/audio, test/sarvam | Sarvam only | Saaras/Bulbul calls, guarded by engine. Preserve. |
| `provider-manager` | Shared provider adapter module | Imports Sarvam adapters, invokes them only for explicit Sarvam provider branches; imports alone are not network use. |
| `assistant`, `commands`, `extended-commands`, `confirmDraft` | Provider independent | No provider requests; schema, scoped drafts, review and transactions remain shared. |
| `tools/[sessionId]` | Agora only | Capability-bound; **defect:** no stable tool-call replay ledger or expected draft revision. |
| `engineReadiness` | Comparison/status | Reads both engines' settings/credential presence; an invalid optional Sarvam configuration can reject the combined status response. |
| `VoiceAITest.confirm/playMurfReceipt` | Client final response | **Defect:** direct Murf receipt HTTP audio duplicates the established Agora TTS path. |
| `businessInsights` | Shared analytics | SQL aggregation was already implemented in the previous repair. Yesterday/calendar week/month, product detail and customer balance aggregation still need expansion. |
| `commands.search_customer` | Shared lookup | **Defect:** exact phone query is fetched but subsequently discarded by name-only filtering. |

References: installed Next.js 16.4.6 route-handler and Client Component guides; `agora-agent-client-toolkit@2.10.0` declarations/README for `speak`; installed `agora-agents@3.0.0-alpha.4` OpenAPI `FunctionTool`/`ToolServer`; official [Agora custom tools](https://docs.agora.io/en/ai/platform/build/tools/custom-tools). The v3 installed agent schema uses flattened function properties; do not substitute the older v2 REST shape.

Missing framework skills use the explicitly authorized AGENTS.md fallback. No unavailable skill was loaded. No Payload runtime/data changes are required.

## Delivery gates

- [x] Automated no-Sarvam Agora startup/action/confirmation/analytics/stop acceptance.
- [x] Complete tests, TypeScript, build and exact results below.
- [ ] Verify production delivery: actual browser/RTC microphone, ARES, managed tool callback and Murf playback.

Real accounts, secret-set readiness and live public HTTPS callback reachability are not proven by mocked provider tests. Do not print existing credential values or send real invoices during these checks.

## Implemented boundaries

The embedded shop keeps its existing Agora default. Agora startup still selects only the independent Agora settings, managed ARES/OpenAI and Murf BYOK, with no Sarvam capability/key checks. An expected engine is now included in reconnect requests: an embedded Agora recovery cannot silently resume an old Sarvam session. That session/draft remains intact until the owner explicitly closes it or returns to the separate comparison screen. Invalid optional Sarvam settings are reported only against Sarvam, so they cannot disable the combined readiness screen.

Production path: RTC → ARES → Agora-managed OpenAI → session-bound ShopCommand HTTPS callback → shared `executeVoiceCommand` / `runCommand` / `extendedCommand` → encrypted draft → existing review UI → authenticated confirmation → MySQL transaction → actual saved ID/UI refresh → existing Agora/Murf speech. No standalone OpenAI key is required by the managed agent.

The supported localhost fallback is explicitly limited to `textCommand` deterministic parsing. It does not invoke any external interpretation provider and preserves unrecognised requests for clarification. It is not the full production managed-tool path; open-ended managed business requests require the supported public HTTPS callback. The localhost distinction remains explicit in session config and UI notices.

Dictation is separate. Its former billing-only restriction had already been removed in the preceding repair. It still uses the same validated ShopCommand boundary without RTC or speech credentials. Deterministic text needs no LLM. For open-ended text, existing enabled platform LLM entries are selected by optional non-secret server configuration `DUKAAN_COMMAND_LLM_PROVIDER` (`openai`, `gemini`, `anthropic`, or explicitly `sarvam`); that provider's configured model/credentials stay in the existing provider manager. Without an explicit choice, a non-Sarvam global LLM default is used. A global Sarvam default is not silently invoked. This setting never changes Agora's managed model or the independent Sarvam session pipeline. No environment values or provider credentials were changed by this task.

Additional retained Sarvam dependencies: `sarvamASR`, `sarvamTTS`, `sarvamTTSStream` and their `sarvamFetch` wrapper; the Sarvam-only interpreter and audio/test routes; Sarvam engine settings/snapshot/credential readiness; conditional `VoiceAITest.listen`/`speak`/sample/comparison controls; generic provider-manager speech/structured-intent adapters; legacy `/ai/{intent,transcribe,speak}` and VoiceProviderSettings. These remain for the independent engine or legacy/manual entry points. Shared adapter imports do not require or contact Sarvam on the Agora branch. Confirmation, analytics, tool execution and transactional billing contain no Sarvam provider calls.

## Managed tool protocol and confirmation

The installed v3 FunctionTool schema stays intact. Its argument schema wraps the existing commandSchema as `command`, plus `draftRevision`. The server body uses the documented `{{args.command}}`, `{{args.draftRevision}}`, and system `{{tool_call_id}}` placeholders. No private callback format or model-generated idempotency identifier is assumed. See [Agora's official custom-tool contract](https://docs.agora.io/en/ai/platform/build/tools/custom-tools) and the installed v3 OpenAPI; the latter deliberately has a different flattened function shape from older REST examples.

`agora-tool.ts` validates the envelope, session engine/mode/status/expiry, tenant/user and revision. The endpoint retains its capability hash authentication and active-user/shop checks. Tool call IDs and command hashes prevent duplicate application and reject reuse with changed arguments. Recent results are cached; processed IDs remain bounded for the session, and evicted replies cannot reapply commands. Concurrent edits to the same revision admit only one winner. Read-only queries may retrieve the latest revision after manual edits; stale writes remain rejected. Reconnect HTTP tests also reject a mismatched engine before remote provider calls. Subscription/usage reservation and draft/result persistence share the existing shop transaction; a replay does not create another usage event. `Server-Timing` exposes safe application/store/pool timings.

All financial writes remain in `confirmDraft`, with existing explicit authenticated confirmation, stale revision rejection, relationship validation, idempotency and actual MySQL result IDs. The tool never confirms a save. Existing reviewed WhatsApp requests return only a delivery-review ID; sending still needs the separate consent-checked delivery confirmation. Existing sessions created with the older callback shape should be ended and reconnected to load the new tool envelope; drafts are not automatically discarded.

## Supported command coverage

| Area | Commands and resulting behavior |
| --- | --- |
| Bills | draft_bill, open_create_bill, add_bill_items, add_custom_item (explicit approval), remove_bill_item, update_bill_item, set_bill_customer, apply_bill_discount, remove_bill_discount, get_bill_total, request_save, cancel_draft, cancel_bill, edit_record, update_draft. Eligible unpaid invoices use the existing reviewed replacement; paid/payment-linked corrections retain ledger restrictions. |
| Customers | draft_customer, edit_record, update_draft, search_customer by scoped exact name/phone or indexed name prefix; ambiguous names require clarification. Phone matches are no longer lost by a subsequent name-only filter. |
| Products/stock | draft_product, edit_record, update_draft, draft_stock with add/remove, stock, search_product, low_stock. Initial stock and subsequent adjustments use immutable movements; unit compatibility and insufficient stock are enforced by existing services. Read searches now use indexed prefixes and bounded pages; low stock excludes inactive products. |
| Payments/expenses | draft_payment, draft_expense, update_draft and authenticated confirmation through the existing services. |
| Queries/navigation | report, insights, dues, low_stock, navigate and existing billing/history navigation. Reads preserve unrelated drafts. |
| WhatsApp | send_bill_whatsapp opens the existing reviewed delivery; it never sends immediately. |

Shared action/confirmation suites cover the complete command dispatcher. The dedicated no-Sarvam HTTP flow specifically verifies customer/product creation and edits, stock additions/removals, draft/custom item changes, discounts/totals/save requests, persisted bills, eligible replacement, reports, payments, customer balances, phone search, low stock, navigation, WhatsApp review, replay, concurrent revisions and session close. It does not simulate physical speech or a real provider callback.

## Analytics

SQL aggregation remains in MySQLStore. Product sales are bounded to 20 grouped product/name/unit rows (top five retained for the short overview), with an exact product/SKU filter for a specific product. Customer outstanding balances aggregate opening balance, uncancelled invoice balance and unallocated payments/refunds per tenant; the overview returns 20 customers, and `dues` performs a scoped single-customer aggregate. It no longer hydrates every bill/payment for dues. Sales minus expenses is explicitly not net profit.

Voice periods are Day/today, Yesterday, ThisWeek/Monday start and ThisMonth/calendar start in IST. Existing rolling Week/Month UI ranges remain compatible. Tests cover IST midnight, year/month boundaries and real SQL date filtering. Every aggregate subquery is tenant-filtered and uses existing lookup/date indexes. No migration or application business-data mutation was needed for this task.

## Murf single speech pipeline and live checks

Client receipts now call the installed toolkit's documented `speak(agentUid, message)` over RTM. They interrupt the agent's speculative response and use its existing Murf TTS pipeline; there is no second direct Murf HTTP playback path in the command center. The old session/receipt endpoint authenticates then returns 410. The independent provider preview tool remains available. Save success is spoken only from the authenticated backend result. Cancellation/save no longer force a second standalone Murf recording or end the conversation.

Read-only live checks confirmed configured Agora and Murf credentials, an existing Agora secret set, and an enabled Falcon/Namrita/hi-IN integration. No decrypted key was printed or changed. The live Murf catalogue uses a locale-prefixed ID while the saved Falcon name is Namrita. Two short diagnostic requests outside a live conversation proved both names return nonempty MP3 audio (5325 and 1340 bytes in the first observed chunk). The unique persona matcher now validates locales across those catalogue forms without changing the saved voice, guessing between duplicate personas or silently switching the provider. The provider selector preserves saved IDs when loading the catalogue. Official [Murf voice listing](https://murf.ai/api/docs/api-reference/voices/get-voices) and [voice library](https://murf.ai/api/docs/voices-styles/voice-library) were used as references; actual account responses were checked because their ID form differed from documentation examples.

This is synthesis acceptance only. The Agora secret-set check does not reveal or compare its stored secret value; startup uses the existing secure secret provisioning. A real Agora media session was not started. Browser inventory is unavailable, and the current callback mode is local, so actual public HTTPS tool reachability, RTC media, ARES transcripts, managed tool decisions, Murf reception/playback/interruption and physical reconnect still require deployment/device verification.

## Actual final verification

| Executed suite | Passed | Failed |
| --- | ---: | ---: |
| test:mysql (disposable) | 10 | 0 |
| test:voice (disposable) | 31 | 0 |
| test:integrations (disposable) | 6 | 0 |
| test:providers (disposable) | 13 | 0 |
| voice-http (disposable) | 1 | 0 |
| agora-no-sarvam (disposable) | 2 | 0 |
| test:voice-actions | 25 | 0 |
| test:voice-recovery | 5 | 0 |
| test:voice-transcripts | 3 | 0 |
| test:voice-ui | 13 | 0 |
| test:voice-command-understanding | 1 | 0 |
| test:voice-quantity | 7 | 0 |
| test:shop-ui | 12 | 0 |
| test:provider-ui | 4 | 0 |
| auth-request, murf, draft-feedback, whatsapp-status | 16 | 0 |
| **Total Node test cases** | **149** | **0** |

The dedicated Agora flow has 75 acceptance checks (33 sequential HTTP tool requests plus concurrency/date/reconnect checks) and the retained HTTP flow has 63; these are not additional Node test cases. Agora enabled + Murf enabled + Sarvam services disabled + no Sarvam key is enforced in the disposable fixture. Provider calls in those automated flows are mocked; actual authentication, scoped HTTP tools, confirmation, SQL persistence and rollback/isolation suites use disposable MariaDB. Temporary servers/databases were removed. No real invoices/messages were sent. Separately, the two explicitly approved live Murf diagnostic samples above did use the real provider.

TypeScript and production build passed. The build keeps `/`, `/superadmin`, `/voice-test` static and authenticated APIs dynamic. A temporary production server returned 200 for the three public screens, 404 for `/_not-found` and 401 for signed-out invoice delivery, then stopped. Oxfmt and `git diff --check` passed. Lint is unavailable (no configured script/linter); `figma make verify-deploy` is unavailable (CLI missing). The existing Node 24.15.0 versus declared >=24.22.1 warning remains; toolchain files were not changed.

An initial new-test failure used the unprefixed integration table name; it was corrected before the full green run. Intermediate TypeScript checks caught expanded aggregate fixture types and a relationship-typed test SQL parameter; both were fixed. Those failed checks are not counted as passes.

## Measurements

Latest isolated 150-invoice, five-sample query-pattern benchmark: audited legacy pattern **152 queries / 17.96 ms median**; aggregate summary **4 queries / 0.89 ms median**. This compares reproduced query patterns locally, not production release latency. The no-Sarvam tool flow's 33 sequential HTTP requests had median **15.29 ms** on the isolated dev server. Provider latency, physical speech latency and production error rates are not measured by those numbers. See the JSON evidence files.

## Remaining gates

Production delivery stays pending: a public HTTPS callback, actual Agora/Murf account session, browser microphone and speaker, managed tool-call decisions, ARES/Murf media events, interruption and physical renewal/reconnect. No missing framework skill blocks the implementation; the authorized fallback sources are recorded above. No app data, saved credentials, provider selection or schema was changed during live verification. Changes remain local until a push is requested.

## Changed files

Voice files isolate engines and enforce tool replay/revision boundaries. MySQL/query files add bounded aggregates. UI files preserve selection/recovery and route receipts through RTC. Tests/runner cover the no-Sarvam fixture and existing workflows. Documentation/JSON files record actual evidence.

- `docs/AGORA_MURF_COMMAND_CENTER.md`
- `docs/AGORA_MURF_READINESS.json`
- `docs/AGORA_NO_SARVAM_RESULTS.json`
- `docs/VOICE_HTTP_RESULTS.json`
- `docs/VOICE_PERFORMANCE_RESULTS.json`
- `docs/WISPR_DICTATION.md`
- `scripts/test-disposable.ts`
- `src/app/(frontend)/app-api/voice/session/receipt/route.ts`
- `src/app/(frontend)/app-api/voice/session/resume/route.ts`
- `src/app/(frontend)/app-api/voice/tools/[sessionId]/route.ts`
- `src/components/ProviderEditor.tsx`
- `src/components/voice/VoiceAITest.tsx`
- `src/components/voice/rtc-client.ts`
- `src/lib/command-understanding.ts`
- `src/lib/murf-contract.ts`
- `src/lib/murf.ts`
- `src/lib/mysql/store.ts`
- `src/lib/provider-manager.ts`
- `src/lib/shop-utils.ts`
- `src/lib/subscriptions.ts`
- `src/lib/voice/agora-tool.ts`
- `src/lib/voice/agora.ts`
- `src/lib/voice/commands.ts`
- `src/lib/voice/conversation.ts`
- `src/lib/voice/engine-status.ts`
- `src/lib/voice/extended-commands.ts`
- `src/lib/voice/prompt.ts`
- `src/lib/voice/repository.ts`
- `src/lib/voice/sessions.ts`
- `src/lib/voice/triggers.ts`
- `tests/agora-no-sarvam.test.ts`
- `tests/murf.test.ts`
- `tests/voice-actions.test.ts`
- `tests/voice-command-understanding.test.ts`
- `tests/voice-recovery.test.ts`
- `tests/voice-transcripts.test.tsx`
