# Voice draft autosave repair

## Audit before edits

The screenshot's Hindi message is emitted by `VoiceAITest.confirm` before the confirmation API is called. The preceding repair increments a guessed `pendingManagedTurn` target for every final RTC transcript and waits for the same number of server tool results. Agora transcripts and commands are not one-to-one: ordinary speech and grouped tool calls leave the target unreachable. `request_save` returns `confirmationRequested`, but the polling client only opens a review; it does not complete an explicitly spoken save that was blocked earlier.

A read-only check of session metadata found a customer draft with zero missing fields, seven completed tool calls, `confirmationRequested=true` and no tool executing. No customer details, tokens or invoice contents were printed. This confirms the server had a ready draft while the browser refused to submit it.

Typed DraftReview and BillEditor corrections currently live only in component state. The draft route supports deletion, not draft updates. Expired-session cleanup also discards encrypted contexts, including unfinished business drafts. These are separate draft-preservation gaps.

The user selected: preserve drafts automatically; save final customer and bill/order records only after spoken “save/yes” or the existing save button. No implicit financial finalization is authorized.

## Implemented changes

- Replace transcript counting with authoritative server checks and a session-bound, one-shot spoken-save intent.
- Use the existing confirmation transaction and revision ledger for final records. Never add a second bill POST or provider write path.
- Add authenticated, revision-checked draft PATCH and debounced form autosave, allowing incomplete drafts but validating/allowlisting provided values. Keep final completeness and tenant checks unchanged.
- Preserve/recover unfinished encrypted drafts through reload/session renewal without reserving duplicate usage or restoring the same draft twice.
- Remove duplicated save errors and improve narrow-screen form/header layout, touch targets and input font sizing.
- Show spoken-save progress/timeouts in the embedded assistant and freeze review fields during final submission so the confirmed snapshot stays stable.
- Verify with memory-store regression tests, disposable MariaDB/HTTP, typecheck, formatting and production build.

Framework fallback: required Next/Payload skills are unavailable. Use installed Next.js route-handler/Client Component guides, installed SDK contracts and the existing standalone Better Auth/MySQL implementation. No Payload schema, documents or admin routes are changed.

- [ ] Verify production delivery: real browser/mobile/microphone inspection and `figma make verify-deploy`. Browser inventory currently reports that its access host is unavailable; do not claim visual or physical-device verification from source or HTTP tests.

## Resulting behavior

- The client no longer infers tool completions from a transcript count. A session-bound, expiring, single-use spoken-save intent requires both an explicit recognized phrase and an authoritative `request_save` result. A model proposal alone cannot finalize a record. Bare “save”, “सेव” and “सहेजें” are recognized; negation and mixed instructions remain rejected. Further typed or spoken changes cancel an earlier pending authorization.
- Confirmation preflights the current server draft and actual tool activity, then uses the original `confirmDraft` transaction, action ledger, validation and audit. A later draft revision is not silently substituted. Lost-response recovery checks the backend's confirmed revision/record ID rather than claiming success from a draft. Final save requests have bounded timeouts and no blind financial retry.
- Customer and bill form changes autosave after a 600 ms pause. The serialized draft queue advances only revisions saved by its own prior request, retains failed edits, and requires review after conflicts. Optional callbacks leave manual business screens on their existing save path. Final Save flushes pending draft changes; final submission locks the form against simultaneous typing. Closing/restarting voice also flushes pending changes. Draft autosave writes only encrypted conversation context, not customers, invoices or inventory movements.
- Incomplete draft values can be preserved, but unknown fields, forbidden workflow fields, invalid nonempty values and cross-tenant references at final persistence remain rejected. The server recomputes completeness. Paid-invoice edits and stock/payment immutability continue through the existing allowlists/store.
- Expiry cleanup revokes tool capabilities while preserving unfinished encrypted drafts, including legacy drafts without a marker. Authenticated status discovery is tenant/user scoped and bounded. A saved draft can be edited and explicitly finalized after RTC expiry without starting another voice session or consuming provider usage. Continuing voice can transactionally move the owned draft into a new session; the source is consumed so it cannot be restored twice. Customer creation/cancellation retains its suspended bill.
- The mobile customer form keeps optional address/notes/opening balance expandable. Bill input utilities override the legacy 11px rule with 16px mobile text and 44px minimum controls. Header branding can shrink/truncate, and very narrow screens keep an accessible online indicator without crowding the shop control. Manual-form save errors stay in their form instead of repeating in the global retry panel.

## Verification results

| Check                                                          |  Passed | Failed |
| -------------------------------------------------------------- | ------: | -----: |
| Voice actions, including draft PATCH/expiry/restoration        |      34 |      0 |
| Voice reliability/intent/autosave queue                        |      10 |      0 |
| Voice/shop/provider UI rendering                               |      32 |      0 |
| Recovery, quantities, auth, Murf, feedback and WhatsApp status |      29 |      0 |
| RTC lifecycle/transcripts                                      |       3 |      0 |
| Command understanding                                          |       1 |      0 |
| Public-origin configuration                                    |       3 |      0 |
| Disposable MySQL                                               |      10 |      0 |
| Disposable voice business services                             |      31 |      0 |
| Disposable integrations/providers                              |      19 |      0 |
| Disposable authenticated HTTP                                  |       1 |      0 |
| Disposable Agora without Sarvam and IST boundaries             |       2 |      0 |
| **Total unique Node cases**                                    | **175** |  **0** |

The HTTP case contains 77 acceptance checks; the Agora case contains 97 assertions. These are not additional Node cases. The SQL checks cover draft PATCH readback, stale and foreign-user rejection, incomplete bill preservation, explicit confirmation, restored expired drafts, consumed source state, and idempotent final record IDs. Providers are mocked; no real WhatsApp message or voice call is initiated by these checks. The random disposable database and its own server were removed. No application business records were mutated for test fixtures.

Commands run: `pnpm test:voice-actions`, `pnpm test:voice-reliability`, `pnpm test:disposable`, `pnpm test:voice-transcripts`, `pnpm test:voice-command-understanding`, grouped `node --conditions=react-server --import tsx --test` for recovery/quantity/auth/Murf/feedback/WhatsApp checks, and grouped `node --import tsx --test` for UI/public-origin checks. Typecheck, production build, changed-file Oxfmt and `git diff --check` pass. `/`, `/superadmin` and `/voice-test` remain static in the production route table. An intermediate new SQL fixture incorrectly passed a nontransactional store to a transaction-only helper; the fixture was corrected and the full disposable run passed.

Public ngrok protocol probes passed for all 29 advertised JavaScript/CSS assets, manifest JSON, the developer font endpoint, `/superadmin`, `/voice-test`, and the HMR WebSocket (HTTP 101). Signed-out validation and rejection of an unconfigured Origin remain intact. A final read-only check found the original customer context still present, complete and expired, with no finalized record; the new authenticated recovery/save path handles that state. No private customer values were printed or sent to a provider.

## Remaining manual checks

The browser inventory returned “browser access host is unavailable.” UI rendering assertions and source inspection establish structure, not actual geometry, keyboard behavior or speech. `figma make verify-deploy` remains unavailable (`figma: command not found`); the production-delivery todo remains pending. No publish, commit or push was requested for this repair.

- Reload the public app, confirm the existing customer draft reappears, then use the save button or start voice and say “save/yes”. Verify the actual saved customer ID and the restored bill's customer.
- On 320/360/390/412/768 px devices, check header containment, expanded optional fields, numeric keyboard, bottom navigation, focus/zoom, error wrapping and access to the final Save control.
- With a real microphone, test ordinary chat between commands, grouped/corrected speech, save while a tool is busy, save after typed autosave, interrupted saves and duplicate utterances. Verify a bill finalizes once and the app speaks a receipt only after backend success.
- Check reload/session expiry and draft recovery, customer creation within an in-progress bill, conflict preservation, network loss and an expired subscription using authorized test accounts.

## Changed areas

Voice confirmation/preservation: `VoiceAITest.tsx`, `DraftReview.tsx`, `VoiceBillPanel.tsx`, `useDraftAutosave.ts`, `draft-autosave.ts`, `draft-edits.ts`, `repository.ts`, `sessions.ts`, `catalog.ts`, `prompt.ts`, draft and session-status routes. Existing forms/header: `InvoiceModules.tsx`, `DukaanApp.tsx`. Regression coverage: action/UI/autosave tests, disposable HTTP/Agora tests and the reliability package script. Generated JSON evidence was refreshed. The preceding uncommitted ngrok configuration/layout/test/doc changes were preserved.
