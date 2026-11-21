# Wispr-compatible billing dictation

## Delivery status

- [x] Authorize and verify the missing-skill fallback without changing security requirements.
- [x] Correct decimal normalization and cover decimal strings and Indian fractions.
- [x] Add a separate authenticated dictation command path.
- [x] Reuse the minimal avatar, transcript, existing bill panel/editor and confirmation workflow.
- [x] Run in-memory command/confirmation tests, parser/UI checks, TypeScript and production build.
- [ ] Verify production delivery: Figma CLI, browser/device walkthrough and published-site checks remain unavailable.

## How to use

Open the signed-in shop's Voice screen and select **Voice Dictation**. If a live conversation is connected, close it before switching. Focus **Shop command**, use the official Wispr Flow keyboard, bubble or desktop shortcut, then press **Process command**. Manual typing and pasted text use the same field. The field shows the actual inserted text and the existing transcript panel shows submitted text. Clear empties the input only; it does not cancel the draft.

The application does not access Wispr audio, shortcuts, authentication, recording state or transcription APIs. It cannot tell whether text came from Wispr, another keyboard, paste or manual typing. There are no Wispr recording controls or recording indicators.

For an existing Ramesh customer and Sugar/Flour catalog products, submit:

1. `Ramesh ke liye bill bana do, do kilo chini pachaas rupaye kilo.`
2. `Ek kilo aata chaalis rupaye kilo.`

The existing Create bill panel selects the matching customer and catalog products, preparing lines of ₹100 and ₹40, for ₹140 total. No sample business records are seeded. Missing or ambiguous customer/product matches require clarification through the existing services.

Edits include `chini 1.75 kg kar do`, `चीनी की मात्रा डेढ़ किलो कर दो`, `set sugar quantity to 0.5 kg`, `chini ka rate 40.25 kar do`, `set sugar price to 50.25`, `discount 5.25`, `remove discount`, `calculate total`, `remove flour from bill`, and `cancel bill`. The existing bill editor remains available for manual edits.

Submitting `bill save karo` requests review; it never saves. Press the existing bill Save control to explicitly confirm. The existing confirmation endpoint checks draft revision, allowlisted fields, tenant/user access and business rules, and prevents duplicate writes. Client-supplied computed totals are rejected.

## Independent paths

Live voice remains Agora RTC → ARES STT → Agora-managed LLM → validated shop commands → Murf Hindi TTS. Standalone Sarvam Saaras/Sarvam LLM/Bulbul and voice-session recovery remain independent. No new speech provider, SDK, browser recorder or audio transport was introduced.

Dictation uses `/app-api/dictation/turn` → `understandShopCommand` local parser or configured command-understanding model → `runCommand` → encrypted draft → existing bill panel/editor → existing confirmation endpoint. It requires no active RTC session, microphone permission, speech credentials, agent or voice-minute reservation. Regional text can use the existing configured model's interpretation capability; it is not a new universal regional-language guarantee.

Text-only contexts use the existing conversation storage with `config.inputMode = dictation`, `status = dictation`, empty channel/participant fields and no voice engine/settings or remote agent. They expire after two hours and are scoped to both shop and authenticated user. Their status excludes them from active voice-session discovery. Live-session loading explicitly rejects them. This reuses the current repository's MySQL business architecture; there are no new tables, migrations, Payload schema changes or content seeds.

Requests have strict field allowlists, same-origin checks, authentication, rate limits and existing subscription checks. Command context updates use the existing shop lock and encrypted persistence. Turn IDs support retries; revision/version checks reject concurrent stale updates. The provider can propose validated commands only, never database writes. Keys remain on the server.

The text input and draft survive switching input modes while this app component remains mounted. A page reload does not automatically rediscover a dictation context. Failed submissions preserve entered text and the displayed draft. An expired context is rejected rather than silently saved or replaced.

## Decimal correctness

`quantity.ts` and `basic-commands.ts` retain decimal dots rather than stripping them. Devanagari digits are normalized without losing decimals. Ambiguous comma-formatted numbers, malformed decimals, negative quantities and unclear expressions are rejected. The basic parser avoids silently dropping an unparsed item from a multi-product command.

Supported fractions include paav 0.25, aadha 0.5, sawa 1.25, dedh 1.5, paune do 1.75, dhai 2.5 and sadhe teen 3.5 kg, including their existing Hindi aliases. Direct strings `0.25`, `0.5`, `1.25`, `1.5`, `1.75`, `2.5` and `3.5` are tested in quantities, prices and billing commands.

The previous bill preview and MySQL store multiplied binary floating-point numbers. `bill-calculations.ts` now performs decimal products, line discounts, sums and bill discounts with BigInt rational/scaled arithmetic. The bill editor preview, voice draft totals and MySQL bill create/backup validation paths share it. It retains the store's four-place, half-up rounding convention and clamps discounted totals at zero. Numbers are returned at the public boundary; intermediate financial arithmetic uses BigInt. Server-side totals remain authoritative. No ledger, stock or payment rules were replaced.

## Authorized fallback references

Neither `payload-framework` nor `nextjs-docs` was available; neither was invented or claimed loaded. `AGENTS.md` now contains the explicitly authorized fallback. `CLAUDE.md` still delegates to it. Verification compared the text beginning at `Load payload-content before changing data` with Git HEAD: that entire remainder of AGENTS.md was unchanged.

Implementation references used:

- Installed Next.js 16.4.6 documentation: `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md` and `05-server-and-client-components.md`.
- Installed React 19 TypeScript definitions: `node_modules/@types/react/index.d.ts`, particularly controlled textarea `value`, `onChange` and `maxLength` attributes.
- Installed Next.js response definitions: `node_modules/next/dist/server/web/spec-extension/response.d.ts`.
- Existing authenticated routes, `commandSchema`, `runCommand`, encrypted conversation repository, `confirmDraft`, MySQL schemas/store, `BillEditor`, `VoiceBillPanel` and in-memory test fixture patterns.

No Payload collection/schema/authentication changes or live document operations were needed, so no additional missing Payload data/auth skill blocked this work.

## Verification

The safe tests use memory or mocked provider/transport APIs, without application-database mutations:

- Quantity/normalization/decimal-calculation tests: 6 passing.
- Shared command, dictation and confirmation tests: 14 passing. They cover the ₹100 → ₹140 example, follow-up edits, Hindi/English input, catalog relationships, explicit confirmation, duplicate save, tenant/user isolation, invalid input and expiry.
- Voice UI static-render checks: 12 passing, including the dictation selector/input, one existing bill panel and absence of recording controls in dictation mode.
- Existing shop UI checks: 12 passing.
- Selected voice/provider/Agora lifecycle tests: 22 passing. An existing prompt assertion expected obsolete local-mode wording; it was updated to the current instructions and retains the assertion that no remote local-mode tool exists and no save success may be invented. Agora provider implementation was not modified for this task.
- Voice recovery: 4 passing. Toolkit/transcript tests: 3 passing. Draft feedback: 4 passing.
- `pnpm typecheck` and `pnpm build`: passing. `/`, `/superadmin` and `/voice-test` remain static; `/app-api/dictation/turn` is an authenticated dynamic API.
- Temporary local production requests: `/`, `/superadmin` and `/voice-test` returned HTTP 200. Dictation rejected an untrusted Origin with HTTP 403 and a signed-out request with HTTP 401. The temporary origin is not added to the production allowlist.
- `pnpm run lint`: unavailable because package.json has no lint script or configured linter. Oxfmt and `git diff --check` are used as additional formatting/whitespace checks, not represented as lint.
- `figma make verify-deploy`: unavailable (`figma: command not found`). Browser inventory reports that the browser access host is unavailable.

Physical Wispr insertion, focus/keyboard behavior in a browser, desktop/mobile geometry, authenticated physical speech/Murf playback, real database-backed save integration and published delivery are **not verified**. No physical or external-provider test is implied by the passing mocks. The database-writing integration group was deliberately excluded to preserve application business data. Node reports an existing engine warning: 24.15.0 installed versus declared >=24.22.1; dependencies and toolchain versions were not changed.

## Files changed for this task

- Instructions/documentation: `AGENTS.md`, `docs/WISPR_DICTATION.md`.
- Parsing/financial calculations: `src/lib/voice/quantity.ts`, `src/lib/basic-commands.ts`, `src/lib/voice-products.ts`, `src/lib/bill-calculations.ts`, `src/lib/mysql/store.ts`, `src/components/shop/InvoiceModules.tsx`.
- Shared commands/dictation: `src/lib/command-understanding.ts`, `src/lib/voice/text-command.ts`, `src/lib/voice/dictation.ts`, `src/lib/voice/commands.ts`, `src/lib/voice/conversation.ts`, `src/lib/voice/repository.ts`, `src/lib/voice/triggers.ts`.
- Routes: `src/app/(frontend)/app-api/dictation/turn/route.ts`, `src/app/(frontend)/app-api/ai/intent/route.ts`, `src/app/(frontend)/app-api/voice/conversation/draft/route.ts`.
- Existing UI: `src/components/voice/VoiceAITest.tsx`, `src/components/voice/LiveTranscript.tsx`.
- Tests: `tests/voice-quantity.test.ts`, `tests/voice-actions.test.ts`, `tests/voice-ui.test.tsx`, `tests/voice.test.ts`.

The workspace already contained extensive local changes. This list describes this task's edits and does not claim ownership of all files shown by Git status.

## Follow-up: dictation POST returns HTTP 500

The initial implementation passed the root `MySQLStore` to `loadConversationSession` after creating a text context. That reader requires `getTransactionConnection()`, so the real store threw `An active transaction is required.` outside the creation transaction. The API intentionally returned its generic error message. The original memory fixture always exposed a connection, masking this defect.

The initial context read now runs inside `withShopLock` and uses its transaction-bound store, keeping shop/user scoping and subsequent draft validation intact. A regression fixture explicitly rejects connection access on the root store and exercises both a first command and a follow-up command. It failed with the transaction error before the fix and passes afterward. No business records, schema, credentials, live voice transport or confirmation rules were changed for this repair.

Verification for this repair: 15 command/dictation/confirmation tests and 6 quantity/decimal tests passed. The screenshot's authenticated browser flow still requires a manual retry; automated checks do not establish a successful physical Wispr insertion or a real business-data save.

## Follow-up: mobile dictation form overlaps the bill

The dictation form inherited `.voice-control-dock`, whose mobile CSS fixes the microphone controls above the bottom navigation. The taller text form therefore covered bill lines and totals. Dictation now uses a normal grid row beneath the bill, so the bill and form scroll in document order. Live AI Voice retains its existing fixed microphone dock. This focused JSX class change uses the existing Tailwind/grid patterns and the installed Next.js Client Components guide noted above; no backend or billing behavior changed.

The existing 12 UI-render tests pass. Browser geometry remains unverified because browser inventory reports that the access host is unavailable; production delivery stays pending.

## Command-center expansion

Dictation now uses the shared validated command service for customer/product drafts, stock, expenses, payments, supported queries/navigation and bill cancellation, with the existing DraftReview for non-bill drafts. Invoice WhatsApp requests open a separate reviewed persisted-invoice delivery; they never send immediately. See [the reliability report](VOICE_COMMAND_CENTER_RELIABILITY.md) for current test counts, migration status and remaining physical-device/provider gates. Earlier verification sections above describe earlier repairs, not the current acceptance total.

## Agora-only command-center boundary

Local Agora turns now use deterministic commands only and never invoke the global text LLM. Open-ended dictation may select an existing enabled platform LLM with the server-only, non-secret `DUKAAN_COMMAND_LLM_PROVIDER` setting; without an explicit choice, a global Sarvam default is not silently invoked. This setting never controls Agora's managed LLM. See [the Agora/Murf audit](AGORA_MURF_COMMAND_CENTER.md) for the current dependency map, managed tool protocol, tests and live verification gates.
