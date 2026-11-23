# Voice actions across the shop app

> Historical implementation report: the Wispr-compatible dictation module was subsequently removed at the user’s request. See [the removal report](WISPR_REMOVAL.md) for current behavior; earlier dictation references below describe the previous version.

## Objective

Extend the current Sarvam/Agora assistant without replacing its transport, provider configuration, shop access rules, business validation, or invoice calculations. The assistant should prepare and edit real shop records, save only after an explicit spoken or button confirmation, answer questions from actual shop data, and remain connected while the user moves between modules.

## Review of the existing implementation

- `DukaanApp` currently mounts the voice component only on the Voice screen. Moving to another screen unmounts it and runs connection cleanup.
- Both engines already share `commandSchema`, `runCommand`, encrypted conversation drafts, and an idempotent confirmation endpoint.
- Bills support live item editing, but saved-record edits, customer/product drafts, general navigation, and broader insights are incomplete.
- Shop mode renders bill drafts only. Other draft types are available in the diagnostic screen but hidden from shop mode.
- Agora transcript filtering compares UID values directly. String/number UID mismatches can leave the conversation panels empty. Sarvam messages are stored separately and are not used by the shop speech panel.
- The current bill completion flow stops the conversation after saving. Shop mode must instead keep listening until Close, expiry, logout, or a transport/provider failure.

## Implementation sequence

1. **Document scope before source changes.** Create this plan, preserving current local changes.
2. **Extend the shared command contract.** Add allowlisted navigation, customer/product create and edit drafts, saved bill/expense edits, general draft edits, insights, save requests, and cancellation. Resolve existing records within the authenticated shop; clarify ambiguous matches.
3. **Extend safe confirmation.** Preserve idempotency and test-mode write rejection. Use existing store create/update validation. Carry an existing record ID and modification timestamp in edit drafts; reject stale edits. Never let the provider supply arbitrary record fields, SQL, collection names, or ownership fields.
4. **Expand understanding and provider tools.** Add Hindi, Hinglish, and English triggers, retain strict quantity/price parsing, and update provider instructions. Spoken save requests may confirm only a complete current draft. The remote agent requests confirmation; the authenticated client performs the write.
5. **Keep one conversation mounted.** Move voice ownership to the signed-in app shell. Hide the full voice view on other modules and show a compact conversation bar with Open, Mute/Unmute, and Close. Navigation and saving must not disconnect it. A full page reload, logout, session expiry, or unrecoverable provider failure still ends it.
6. **Show real conversation and live drafts.** Use “आपकी बात” and “दुकान साथी का जवाब” in shop mode. Normalize transcript UIDs and final/interim states; use actual Sarvam messages as the corresponding source. Show all supported drafts with review/edit/save controls. Keep the image-inspired bill preview and existing bill editor.
7. **Verify without risking business data.** Add pure parser/UI checks and an in-memory store harness for command/confirmation behavior. Cover invalid fields, ambiguous matches, stale edits, duplicate confirmation, read-only test mode, navigation, analytics, and transcript normalization. Do not run existing database-mutating tests against the application database.
8. **Verify production delivery (pending until evidence is available).** Run typecheck and build; inspect the production route table and public responses. Run `figma make verify-deploy` and inspect desktop/mobile layouts and a real authenticated conversation if the required tools are available. Report unavailable tooling and provider/quota/device limitations explicitly.

## Supported actions and example requests

| Module | Requests |
| --- | --- |
| Bills | “Bill banao”, add/remove/change items, choose customer, set discount, “bill save karo”, open an invoice by its number and prepare edits |
| Products and inventory | Create a product with SKU/unit/prices, edit product details, add/remove stock through the existing inventory movement workflow |
| Expenses | Prepare a dated/category expense, edit a matching expense, confirm save |
| Customers | Add name/phone/address, find an existing customer, edit customer details and confirm save |
| Payments | Prepare and confirm a customer payment using the existing payment rules; allocated payment edits remain subject to existing ledger restrictions |
| Reports and insights | Today/week/month sales, expenses, collections, dues, average bill, top-selling products, low stock, and sales less expenses; do not label sales less expenses as true profit |
| Navigation | Home, Bills, Voice, Stock, Customers, Expenses, Reports, Settings, and a selected bill by invoice number |

## Compatibility and boundaries

- No collection/schema migration or document seeding is required. Existing encrypted conversation JSON gains optional fields only.
- Existing provider separation, account quotas, authentication, tenant isolation, receipt generation, stock adjustment rules, and server-generated invoice numbers remain in force.
- “Bill banao” starts a draft; it does not save it. Explicit save/confirm language is required for a write.
- Creating another unrelated task while an unsaved draft exists requires completing or cancelling that draft first.
- Plain “haan/yes” confirms only the currently reviewed complete draft. Incomplete or ambiguous requests require clarification.
- Mute pauses microphone input and current playback without destroying the session. Close disconnects and preserves any unsaved draft where the existing session lifecycle supports it.
- Provider/API availability and subscription voice allowance are separate from local code correctness.

## Progress

- [x] Existing command, confirmation, UI, and transport paths reviewed.
- [x] Development plan written before implementation.
- [x] Shared actions, record editing, and safe confirmation.
- [x] Voice understanding, insights, and navigation.
- [x] Persistent app-shell conversation and mute/close controls.
- [x] Live transcript/response fixes and all-module review UI.
- [x] Regression tests, typecheck, and build.
- [ ] Verify production delivery.

## Implementation and verification results

- The signed-in app shell keeps the same voice component mounted across module changes. Background saves refresh lists, invoice views, dashboard, and reports through a shared notification without remounting open forms.
- Spoken confirmations are matched against actual user speech and the current draft revision. The remote business tool cannot write records itself. New fields are allowlisted; existing-record edits check `updatedAt`; duplicate confirmations reuse the existing saved result.
- Bill edits retain the established ledger contract: paid bills permit customer-name/notes changes; an unpaid invoice without linked payments can be replaced atomically after explicit confirmation. The old invoice stays in history as cancelled. Posted payments and stock movements use corrective entries, not history edits.
- Local command triggers support opening an edit flow and clarifying which record, alongside the configured model's structured interpretation. Product SKU/price and customer phone are never invented to fill a draft.
- Mute stops microphone input and playback without leaving RTC. Close and expiry preserve the unsaved draft. Saving a bill or navigating does not call session stop.
- User-entered form edits are retained if a newer voice draft arrives; saving requires reviewing the new revision rather than silently replacing the typed values.
- The shop headings are now “आपकी बात” and “दुकान साथी का जवाब”. Sarvam text messages and normalized Agora user/agent transcript identities populate the corresponding panels; agent text can display while still streaming.
- `pnpm test:voice-actions`: 11 passing in-memory tests; no MySQL connection, provider requests, or `.env.local` loading.
- `pnpm test:voice-ui`: 10 passing UI-render checks.
- `pnpm test:shop-ui`: 12 passing existing shop checks.
- Filtered `tests/voice.test.ts` provider/adapter/SDK checks: 22 passing. The older Sarvam tests' credential lookup is now mocked along with HTTP. The database-writing integration group was excluded.
- `pnpm typecheck` and `pnpm build`: passed. `/`, `/superadmin`, and `/voice-test` remain `○ (Static)` in the production build route table. The new draft-discard API is a dynamic authenticated endpoint.
- Local production requests returned HTTP 200 for `/`, `/superadmin`, and `/voice-test`. The draft-discard endpoint rejected an untrusted Origin with HTTP 403 and a signed-out caller with HTTP 401. These checks did not save, edit, cancel, or seed any business record.
- `figma make verify-deploy`: unavailable (`figma: command not found`). Browser inventory and preview opening report that the browser access host is unavailable. Desktop/mobile geometry, authenticated navigation with physical speech, microphone mute/playback, and published delivery remain unverified.
- Existing account quotas and provider/session expiry are still enforced. These local results do not establish live provider delivery or alter a shop's exhausted voice allowance.

## Repeating the safe checks

```sh
pnpm test:voice-actions
pnpm test:voice-recovery
pnpm test:voice-transcripts
pnpm test:voice-ui
pnpm test:shop-ui
node --conditions=react-server --import tsx --test --test-name-pattern='voice provider contracts|Sarvam adapter requests|official Platform SDK lifecycle' tests/voice.test.ts
pnpm typecheck
pnpm build
```

Do not run the full database integration suite against the application's business database. Use a separately verified disposable database for future database-level integration checks.

Transport reference: Agora's [live transcript integration guide](https://docs.agora.io/en/ai/build/transcripts) requires the application to retain authenticated RTC and Signaling instances for the conversation lifecycle. The [session lifecycle reference](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session) documents provider duration limits separately from app navigation.

## Practical voice walkthrough

Start a fresh conversation to load the expanded instructions and tool schema. Say “bill banao”, then name actual catalog products and quantities, for example “2 kg Sugar”. Follow with “Sugar 3 kg kar do” or “Sugar ka rate 45 kar do”, inspect the live bill, and say “bill save karo”. Names must match the shop's real catalog; no sample customer or product is seeded by this work.

Other local examples are “add customer Ramesh phone 9876543210 address Jaipur”, “edit customer Ramesh phone 9876500000”, “add product Sugar sku SUG unit kg price 50 stock 20”, “200 rupees delivery ka kharcha”, “today total sales insights”, and “reports kholo”. The configured remote model also interprets natural Hindi/Hinglish using the same constrained action contract. If the assistant asks which existing record to edit, provide its full name, SKU, phone, or invoice number.

While connected, move to another module and use the compact conversation bar to return to Voice, mute/unmute, or close. Draft cancellation is a separate action and does not end the conversation. A conversation that was already active before this update needs to be closed and started again to receive the new provider tool definition.

## Follow-up: blank speech and response panels

The installed `agora-agent-client-toolkit` render controller emits user speech with its local-user UID marker `"0"`, not the app's generated `u_...` RTC account. The previous normalizer discarded those messages. In local Agora mode this also prevented recognized speech from reaching the shop command handler, leaving both conversation panels without shop text.

The normalizer now maps only SDK-marked `user.transcription` entries with UID `0` to the current shopkeeper. It preserves the original metadata's `final` / `turn_status` flags because toolkit TEXT mode otherwise marks partial updates as completed. Interim speech displays without executing commands or confirming a save.

RTC startup also now explicitly calls the Signaling SDK's `subscribe(channel)`: the toolkit's `subscribeMessage` binds handlers but does not perform the Signaling channel subscription. Close unsubscribes before logging out. Credentials, engine selection, and provider configuration were preserved.

`pnpm test:voice-transcripts` exercises raw user/assistant packets through the actual installed toolkit and the real app normalization/rendering path. The first regression failed before the mapping fix. Three tests now cover both visible panels, interim/final updates, participant filtering, subscription-before-publish, and cleanup. Network and microphone tracks are mocked; physical speech remains unverified because the browser host is unavailable.

## Follow-up: save requested before the draft is complete

The displayed “सेव करने से पहले ड्राफ्ट की बाकी जानकारी पूरी करें” message is a draft validation guard, not a missing package. The installed dependency tree includes the RTC/Signaling SDKs, conversation toolkit, Agora server SDK, and MySQL driver. No additional npm package was installed for this fix.

The client now explains the actual missing bill details (items, quantity, price, or customer selection) for both engines before submitting an incomplete spoken save. The model instructions now distinguish the authenticated app's supported spoken-save flow from direct model writes, avoiding the misleading blanket response that bills cannot be saved. Backend validation, explicit confirmation, and test-mode restrictions remain intact. Four feedback/prompt tests and eleven existing in-memory command tests pass; no business records were changed during verification. An existing conversation must be restarted to load the revised provider instructions.

## Follow-up: existing session blocks a new conversation

After a reload or interrupted connection, the server could retain an active session while the page had no session ID. Retry refreshed readiness but could neither reconnect nor close that session. Readiness now returns the current user's active-session metadata, and a duplicate-start response includes that metadata as well.

The recovery controls offer “फिर जुड़ें” and “पिछली बातचीत बंद करें”. Reconnect uses an authenticated, same-origin endpoint to restore the same session, engine, language, draft, and latest assistant response without creating another usage reservation. Ownership, mode, subscription, expiry, and provider status checks still apply. Closing the previous session preserves its draft for review. A failed reconnect retains the recovery controls rather than silently stopping the existing session.

Four in-memory recovery tests cover scoped discovery, restoration without additional writes, cross-user rejection, and invalid session states. These tests do not connect to MySQL or change business records. UI checks cover both recovery actions and their busy state. Physical microphone, desktop/mobile geometry, and production delivery remain pending: browser access is unavailable and `figma make verify-deploy` cannot run because the Figma CLI is absent.

Final local checks passed: recovery tests (4), voice UI tests (11), toolkit/transcript tests (3), typecheck, production build, and `git diff --check`. The build includes the authenticated dynamic resume endpoint; `/`, `/superadmin`, and `/voice-test` remain static. The shell reports an existing Node engine warning (24.15.0 installed versus the declared >=24.22.1); no dependencies or toolchain versions were changed for this fix.

## Follow-up: empty live bill and “yes bill ko save kro”

The screenshot shows a bill with no line items and a zero total. The save guard is correct; it must not be bypassed. Investigation found these additional application-side gaps:

- The explicit confirmation matcher did not accept the reported Hinglish phrase `yes bill ko save kro` (`ko` and `kro`). That exact standalone form is now recognized. Negation and mixed instructions remain rejected.
- On localhost the Agora agent has no remotely reachable ShopCommand callback. Actions were routed through the small local regex parser, while Agora generated spoken replies independently. That parser did not accept common `मेरे बिल में ... जोड़ दो` phrasing. The parser now handles it and strips the action verb before number-word conversion, so the “दो” in “जोड़ दो” cannot be mistaken for a price of 2.
- Final speech events started asynchronous app requests independently. Item edits followed quickly by save could read an older draft. Final events now queue in order and check the current session before executing. A new session has a fresh queue.
- A successful local backend response could be replaced in the visible answer panel by unrelated agent text. Once local app results exist, the panel keeps those authoritative results. Missing-bill feedback uses readable Hindi and requests an existing Murf response on an incomplete spoken save, rather than exposing Zod's raw array-validation message.

Local voice now tries shared explicit commands first and sends unrecognized speech to the existing configured command-understanding provider with the full allowlisted ShopCommand schema and current draft/history context. This reuses the provider transports and existing subscription metering. If no command model is enabled, it explains the local limitations and gives supported examples; it does not pretend the Agora-managed LLM has edited the application. Provider errors propagate without inventing success. No provider credential or configuration was changed.

This enables the mapped navigation, customer/product, inventory, expense, payment, reporting and bill actions; it is not arbitrary control of every screen, admin operation or external service. Confirmation, tenant isolation, stale-revision protection and existing business validation remain authoritative. Standard remotely connected Agora sessions retain their existing managed tool pipeline. Agora RTC, ARES recognition, Agora-managed LLM and Murf remain intact; Deepgram was not introduced.

Verification: 17 in-memory command/dictation/confirmation/queue tests, 1 mocked command-model routing test, 13 voice UI-render tests, 12 shop UI tests, 22 selected provider/Agora lifecycle tests, 3 toolkit/transcript tests, 4 recovery tests, 4 feedback tests and 6 quantity tests pass (82 total). TypeScript, production build and formatting checks pass. No application business records were modified by the tests. Production delivery remains pending: Figma CLI is unavailable, and physical speech, actual provider command understanding and authenticated browser saving have not been verified by these mocks.

Fallback references for this follow-up: the installed Next.js Client Components guide (`node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`), the current provider adapters, command schema, confirmation/repository types and existing test fixtures. No unavailable skill was claimed loaded. Existing conversations should be closed and restarted before retesting.

Suggested walkthrough with an existing Sugar/चीनी catalog item: say `bill banao`, then `मेरे बिल में दो किलो चीनी पचास रुपये किलो जोड़ दो`. Verify a 2 kg line at ₹50 and ₹100 total, then say `yes bill ko save kro`. Saying only the save phrase while the bill has no items still asks for an item and quantity. A successful live save must be verified in the real shop; do not treat this example as a seeded record or a completed production test.
