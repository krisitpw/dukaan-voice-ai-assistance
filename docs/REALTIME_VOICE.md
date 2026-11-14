> **Historical combined-pipeline document.** Superseded by [Independent Voice Engines](INDEPENDENT_VOICE_ENGINES.md). Do not use the old mixed Agora/Sarvam setup below.

# Agora Platform + Sarvam voice implementation

## Phase 1: plan and contracts

Extend the existing Next.js/MySQL application. Keep Better Auth, tenant checks,
subscriptions, encrypted credentials and transactional business repositories.

1. Add separately validated Sarvam ASR and standalone TTS adapters and a voice/model catalog.
2. Add Agora Platform saved-agent/session lifecycle through the official 3.0 SDK, RTC/RTM client tokens and encrypted local session state. Do not send legacy Engine payloads to Platform.
3. Add a Voice AI Test screen with real microphone/audio, live events, readiness and latency. Test mode cannot mutate shop records.
4. Add a narrow shop-command tool gateway and contextual drafts; all writes go through existing repositories only after authenticated confirmation, with transaction-backed idempotency.
5. Extend the existing Superadmin provider forms for REST credentials and voice settings. Existing browser/manual paths remain available.
6. Verify typecheck, tests, production build and authenticated HTTP boundaries; record external credential/browser blockers without claiming live delivery.

## Official references checked 14 November 2026

- https://docs.agora.io/en/ai/platform/get-started/start-stop-agent
- https://docs.agora.io/en/api-reference/api-ref/server-sdk/platform/typescript
- https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/create-agent
- https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session
- https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/authentication
- https://docs.agora.io/en/ai/platform/models/asr/sarvam
- https://docs.agora.io/en/ai/platform/models/tts/sarvam
- https://docs.agora.io/en/api-reference/api-ref/conversational-ai/client-toolkit/web
- https://docs.sarvam.ai/api-reference/speech-to-text/transcribe
- https://docs.sarvam.ai/api-reference/text-to-speech/convert
- https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/voices

The Platform is currently Preview, with API origin `https://preview.ai.agora.io`.
Its saved-agent contract differs from the earlier Engine. Native Sarvam TTS is
explicitly documented with Bulbul v3 and Anushka/Manisha/Vidya/Arya/Abhilash/Karun/Hitesh.
Standalone v3 documents Shubh/Ashutosh/Priya/Suhani instead. These lists are kept
separate; provider acceptance remains a required live test. Bulbul v4 persona
voices are standalone only. Sarvam ASR `model` is a provider passthrough parameter
on Agora; standalone saaras:v4 is documented, but native acceptance must be tested.

Platform manual session `interrupt()/say()/think()` controls are not supported by
the server SDK. Speech barge-in uses the documented `start_of_speech` policy.
A client stop-playback control must not be presented as proof of remote cancellation.

## Delivered components

```mermaid
flowchart LR
  B[Microphone + RTC/RTM browser client] <--> A[Agora Platform Preview]
  A --> S[Sarvam ASR: saaras:v4 passthrough]
  S --> L[Configured LLM / Sarvam compatible adapter]
  L --> T[Sarvam native Bulbul v3]
  T --> B
  L --> G[Session-bound HTTPS ShopCommand gateway]
  G --> D[Encrypted context and reviewed draft]
  D --> C[Authenticated user confirmation]
  C --> X[Existing transactional MySQL store]
  F[Browser recorded-turn fallback] --> D
```

- `/voice-test`: shop-authenticated test interface, separate test/shop modes,
  ASR provider/model and language controls, native/standalone voice selection,
  microphone state, RTC state, agent presence, received-audio observations,
  transcripts, sample playback, duration and client-observed latency.
- `Superadmin → AI providers → Real-time Hindi voice`: non-secret voice
  preferences, saved test-agent provisioning/reuse and account-access test.
  Existing provider editors collect keys and the optional REST credential pair.
- Agora uses the official Platform SDK, RTC SDK and RTM/client toolkit. Agent
  creation, start/get/stop and token renewal use the newer Platform contract.
  Browser tokens contain RTC/RTM services, not the server-only ConvoAI service.
- Test agents are cached by project, configuration and credential fingerprint.
  Shop conversations use an ephemeral, session-bound agent with a narrow tool
  capability. It is not shared across tenants. RTC/RTM identities and channel
  names are unique per conversation.
- Native speech barge-in is configured with `start_of_speech`. The stop-playback
  button stops local audio and explicitly does not claim remote cancellation.
- Browser fallback records short real microphone turns and uses the selected
  ASR plus the configured LLM or limited built-in parser. Sarvam/provider TTS
  is used when available; device speech is labelled as fallback if provider
  synthesis fails. The original manual/typed app remains available.
- The structured business tool supports customer/product lookup, inventory,
  dues, daily/rolling-week/rolling-month reports, low-stock queries, bill
  creation/add/remove-item drafts, expense drafts, received-payment drafts and
  stock-change drafts. There is no arbitrary SQL tool.
- Financial writes happen only in the authenticated confirmation endpoint.
  Exact Hindi/English confirmations are accepted; negative, ambiguous and mixed
  instructions are rejected. Test mode cannot save, even with a complete draft.
  Drafts can be edited in a familiar review dialog. Existing repositories
  validate relationships, totals, inventory and subscription limits.
- A session/revision unique constraint and the same shop-locked transaction
  protect confirmation and record creation together. Repeated or concurrent
  confirmations return the existing record rather than another bill/payment.

## Dependencies installed

| Package | Pinned version | Role |
| --- | --- | --- |
| `agora-agents` | `3.0.0-alpha.4` | Current documented Platform-compatible server SDK |
| `agora-rtc-sdk-ng` | `4.24.9` | Browser RTC audio |
| `agora-token` | `2.0.7` | Official token builder, also used by the server SDK |
| `agora-rtm` | `2.3.0` | Signaling lifecycle and messages |
| `agora-agent-client-toolkit` | `2.10.0` | Transcript, state, metrics and interruption events |

The Platform-compatible server SDK is a preview release intentionally pinned to
its documented version. No replacement database or authentication framework was added.

## Database migration and privacy

`005_voice_sessions.sql` adds four tables without changing business tables:

- `dukaan_voice_settings`: non-secret platform voice preferences.
- `dukaan_voice_agents`: project/configuration fingerprints and cached test-agent IDs.
- `dukaan_voice_sessions`: scoped ownership, lifecycle, request idempotency and encrypted context.
- `dukaan_voice_actions`: immutable confirmation revision / resulting-record references.

The migration was applied locally with `pnpm db:migrate`; earlier migration
checksums remained intact. No existing shop records were deleted or reset.

Raw microphone audio is not saved to the database or filesystem. Short audio
blobs live in browser memory/request bodies and are sent to the selected
provider. Recent context is encrypted with the existing AES-GCM credential key,
limited to recent turns and protected by both user and shop ownership checks.
Stopping clears transcript/draft context and tool capabilities. New starts also
clear expired contexts. Confirmation references remain for idempotency. Sample
URLs are released when the test view unmounts.

RTC voice time is reserved against the existing plan before native start and
reconciled to bounded elapsed session duration on confirmed stop. Native setup
records one `agora-session` AI unit; executed business tools are metered through
the existing LLM service wrapper. This is not a claim to know Agora's hidden
per-turn/token billing. Browser ASR retains the application's existing byte-based
usage estimate. Abandoned native sessions retain a conservative reservation and
are bounded by provider idle/max-duration limits.

## Configuration and Console setup

### Required private values

| Variable | Needed for |
| --- | --- |
| `AGORA_APP_ID` | Agora project identifier; only this public identifier reaches the RTC client |
| `AGORA_APP_CERTIFICATE` | Server-side RTC/RTM and ConvoAI token generation |
| `AGORA_CUSTOMER_ID` | Optional REST Basic authentication; supply with the secret |
| `AGORA_CUSTOMER_SECRET` | Optional REST Basic authentication; never public |
| `SARVAM_API_KEY` | Sarvam ASR/TTS and optional Sarvam chat |
| `APP_OPENAI_API_KEY`, `APP_GEMINI_API_KEY` or `APP_ANTHROPIC_API_KEY` | Whichever external LLM you select instead of Sarvam |

Existing `BETTER_AUTH_SECRET` and `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` must
remain stable. Models, voices, language detection, interruption, sample rate,
pace and session timeouts are stored as non-secret voice preferences. No new
public-secret environment variables were added. `.env.example` contains blank
credential fields only; `.env.local` and credential files remain ignored.

### Agora Console

1. Open https://console.agora.io and select the intended project.
2. Enable RTC and an App Certificate, Signaling and access to **Conversational AI
   Platform Preview**. An older Engine-only setup is not sufficient evidence of
   Platform access.
3. Enter the matching project App ID and active App Certificate in the existing
   Agora transport provider editor. Do not enter a temporary token as the certificate.
4. Optionally create RESTful API keys from the account menu and save both the
   Customer ID and Customer Secret. The adapter supports either official REST
   authentication method. RTC still requires the correct project certificate.
5. Enable the Agora transport integration. Choose it as default if it should be
   the platform preference. Dedicated tests may select an enabled transport.
6. Use **Test Agora account**. A key/account success is not proof of an agent
   join or audio exchange.

### Sarvam and LLM setup

1. Create an API subscription key at https://dashboard.sarvam.ai with the required
   account credits and ASR/TTS access. Save it through the existing Sarvam provider
   form rather than chat, source or documentation.
2. Add/review independent Sarvam STT and TTS integrations. The initial ASR is
   `saaras:v4`, `hi-IN`; native TTS is `bulbul:v3` with the documented native voice.
3. Configure an LLM integration and its key. Either select an existing default
   OpenAI/Gemini/Anthropic provider, or select Sarvam's compatible chat adapter.
   The current Sarvam V1 endpoint supports `sarvam-105b` and
   `sarvam-105b-conversations`; **`sarvam-m` is deprecated**. Existing saved model
   values are not silently rewritten. See
   https://docs.sarvam.ai/api-reference/chat/chat-completions-v1 and
   https://docs.sarvam.ai/api/token-factory/chat-completions.
4. In the real-time voice settings choose the ASR, LLM, TTS, voices and timeouts.
   Save settings, then provision/reuse a test agent once credentials work.
5. For standalone synthesis compare Shubh, Ashutosh, Priya and Suhani using
   Bulbul v3. For v4 compare persona IDs such as `ashutosh_hi_conversational`,
   `ritu_hi_customer_utility`, `roopa_hi_companion`, `shubh_enhi_companion` and
   `ishita_enhi_customer`. A v3 short name is not a v4 persona.
6. Treat the native voice list as Agora's documented contract, not a guarantee
   that all standalone voices work natively. The current Agora and Sarvam voice
   documentation differs; verify the chosen native pairing with the account.
   V4 remains an independent standalone/fallback test, not a claimed native model.

The Sarvam chat adapter uses the official OpenAI-compatible endpoint with a BYOK
credential and `style: openai`; it is not presented as an Agora-certified native
Sarvam LLM. Its streaming/tool acceptance still needs live verification.

### Start locally

From an already configured checkout:

```sh
pnpm install --frozen-lockfile
pnpm db:setup
pnpm db:seed
pnpm build
pnpm start
```

Use the existing MySQL/MariaDB database `dukaan_voice_ai_db` on local TCP port
`3307`. Fresh-clone database/account setup is in [SETUP.md](SETUP.md).

Open http://localhost:3000, sign in with a shop account, then open
http://localhost:3000/voice-test. The Superadmin page is
http://localhost:3000/superadmin.

Native **test mode** can test RTC without a shop callback. Native **shop mode**
requires a publicly reachable HTTPS origin so Agora can call the scoped tool
endpoint. For a local HTTPS tunnel, set `NEXT_PUBLIC_SITE_URL` to that actual
origin, restart and sign in through that origin; do not leave auth origins or
secure-cookie settings mismatched. Browser fallback remains available locally.

## API guide

| Method / route | Authentication and purpose |
| --- | --- |
| `GET /app-api/voice/agent/configure` | Superadmin; read non-secret voice settings |
| `POST /app-api/voice/agent/configure` | Superadmin; `{ settings, provision? }`; save settings and optionally provision/reuse a test agent |
| `POST /app-api/voice/test/agora` | Superadmin; verify account access, not RTC audio |
| `POST /app-api/voice/test/sarvam` | Shop or Superadmin; JSON standalone TTS request, or multipart ASR sample |
| `POST /app-api/voice/session/start` | Shop; `{ requestId, transport, mode, language, ...allowed voice/ASR overrides }` |
| `POST /app-api/voice/session/stop` | Owning shop user; `{ sessionId }` |
| `GET /app-api/voice/session/status` | Shop; readiness, or scoped status with `?sessionId=` |
| `POST /app-api/voice/session/refresh-token` | Owning user; active RTC session only; renew agent and client tokens |
| `POST /app-api/voice/conversation/audio` | Owning user; multipart ASR or JSON `{ sessionId, text }` speech |
| `POST /app-api/voice/conversation/turn` | Owning user; `{ sessionId, turnId, text }`; contextual read/draft, never a financial write |
| `POST /app-api/voice/conversation/confirm` | Owning user in shop mode; `{ sessionId, revision, confirmation, edits? }`; validated idempotent write |
| `POST /app-api/voice/tools/:sessionId` | Session-bound opaque service capability; scoped read/draft tool, no confirmation authority |

Do not persist browser RTC tokens or put them in URLs/logs. The tool callback
capability is separate from app login and cannot access another session or tenant.

## Real Hindi conversation test

1. Save valid provider credentials and verify account access first.
2. Sign in as a shopkeeper and open **Voice AI Test**. Start in **Voice test** mode.
3. Select Agora, Hindi, Sarvam `saaras:v4`, `hi-IN`, a configured LLM and native
   `bulbul:v3` voice. Allow the browser microphone and speaker.
4. Confirm that the UI observes the **expected agent UID** and receives remote
   audio, not merely that the REST call succeeded. Speak and verify live user
   transcripts and an audible Hindi reply.
5. Interrupt by speaking while the agent responds. Verify the remote interruption
   event and a response to the latest utterance. The local playback button alone
   is not evidence of remote interruption.
6. Compare standalone voice samples with the same welcome text. Then test:
   `दो किलो rice add कर दो`, product names, `₹1,250`, `आधा किलो`, packets and
   English product names inside Hindi sentences. Record what the listener hears.
7. Switch ASR detection to `unknown` for a separate Hindi/Hinglish test. Compare
   against fixed `hi-IN` without assuming the outputs are identical.
8. Once test mode works, use a reachable HTTPS deployment/tunnel and **Shop
   assistant** mode. Use a disposable test shop and real test catalog data.
9. Say `रमेश के नाम से बिल बना दो`, then request two kilograms of rice at ₹60/kg
   and one kilogram of sugar at ₹45/kg. Verify a ₹165 draft and preserved customer.
10. Before confirmation, verify no bill exists. Say `नहीं` and verify no write.
    Then explicitly confirm `हाँ` or use the review dialog. Confirm the backend
    receipt and exactly one resulting bill. Repeating confirmation must not create another.
11. Repeat payment/expense/stock drafts and verify tenant isolation and rollback
    on insufficient stock. Existing manual forms remain available.
12. Simulate a network interruption, observe reconnection, token renewal and
    resumed transcript/audio. End the session and verify the agent leaves.

No raw audio needs to be saved for this checklist. Keep any exported test notes
private and avoid recording customer information unnecessarily.

## Actual verification on 14 November 2026

- TypeScript and optimized production build passed. `/`, `/superadmin` and
  `/voice-test` are static in the production route table; protected APIs are dynamic.
- **60 focused checks passed:** existing 38 plus 20 voice backend/contracts and
  2 voice UI rendering checks. Sarvam responses and SDK lifecycle HTTP are mocked
  in contract tests; financial/context tests use real MySQL with rollback.
- **52 running-app HTTP checks passed** without live provider audio: existing
  shop workflows plus voice readiness, session idempotency, read-only mode,
  confirmation validation and two concurrent confirmations producing one bill.
  Temporary shop records, sessions and action references were cleaned up.
- `/`, `/superadmin`, `/voice-test` and `/manifest.webmanifest` returned HTTP 200.
  Anonymous voice status/settings returned HTTP 401.
- The real Agora account request reached the official Platform endpoint but
  returned **HTTP 401 / `InvalidToken`**. No agent creation, RTC join or audio
  exchange is claimed as verified.
- Sarvam and LLM credentials were missing. Live Sarvam authentication, Hindi/
  Hinglish ASR, TTS quality and voice comparisons could not run.
- Browser access host remains unavailable. Real microphone, speaker, mobile
  geometry, focus interaction, barge-in and network reconnect could not be tested.
- `figma make verify-deploy` was attempted but the Figma CLI is absent. This is
  local production verification, not a Figma Publish or public deployment.

### Test matrix

| Requested check | Recorded status |
| --- | --- |
| Sarvam authentication | Blocked: no key configured |
| Hindi ASR | Request contract tested; live pending |
| Hinglish ASR | Native-script response preservation tested with a fixture; live pending |
| Hindi TTS | Request/response decoding tested; live pending |
| Multiple Hindi voices | Model/voice allowlists tested; listening comparison pending |
| Agora agent creation | Official SDK HTTP contract tested; live blocked by authentication |
| Agora RTC start | Lifecycle/token contracts tested; live join pending |
| Browser microphone | Implemented; real permission/device check pending |
| Speaker audio | Implemented; real listening check pending |
| Live transcripts | Toolkit wiring implemented; live events pending |
| Speech interruption | Native policy configured; real barge-in pending |
| Session stop | Browser session HTTP and SDK stop contract passed; real agent leave pending |
| Network reconnect | SDK handling and renewal wired; real network test pending |
| Provider failure / fallback | Sanitized errors and fallback paths checked; device fallback pending |
| Tenant isolation | Real MySQL and authenticated HTTP checks passed |
| Bill confirmation | ₹165 structured multi-turn draft and guarded save passed |
| Duplicate prevention | Replayed and concurrent confirmation checks passed |

Run focused checks with:

```sh
pnpm test:voice
pnpm test:voice-ui
pnpm typecheck
pnpm build
# With the app running; creates and cleans up only temporary test-shop records:
node --conditions=react-server --import tsx scripts/verify-shop-modules.ts
```

The previously documented successful Deepgram synthetic test is separate from
this Agora/Sarvam implementation and is not used as proof that this pipeline works.

### Verify production delivery — pending external tooling

Keep this delivery item pending until real browser testing and Figma production
verification are available. Credentials, native model acceptance and observed
RTC/audio exchange are separate gates; passing source/contracts/builds does not
replace them.

### Backend-confirmed spoken receipts

After an explicit confirmation succeeds, the client requests a separate TTS
receipt from the authenticated backend. RTC playback is lowered locally during
that receipt and restored when it ends. This uses the selected standalone TTS
voice, which can differ from the native agent voice; it does not call an
unsupported Platform manual-speech API. Failed playback leaves the saved text
receipt visible. Live listening remains pending.

## File inventory

<details>
<summary>Created files</summary>

- `docs/REALTIME_VOICE.md`
- `migrations/005_voice_sessions.sql`
- `src/app/(frontend)/app-api/voice/agent/configure/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/audio/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/confirm/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/turn/route.ts`
- `src/app/(frontend)/app-api/voice/session/refresh-token/route.ts`
- `src/app/(frontend)/app-api/voice/session/start/route.ts`
- `src/app/(frontend)/app-api/voice/session/status/route.ts`
- `src/app/(frontend)/app-api/voice/session/stop/route.ts`
- `src/app/(frontend)/app-api/voice/test/agora/route.ts`
- `src/app/(frontend)/app-api/voice/test/sarvam/route.ts`
- `src/app/(frontend)/app-api/voice/tools/[sessionId]/route.ts`
- `src/app/(frontend)/voice-test/page.tsx`
- `src/components/voice/DraftReview.tsx`
- `src/components/voice/VoiceAITest.tsx`
- `src/components/voice/VoiceProviderSettings.tsx`
- `src/components/voice/browser-recorder.ts`
- `src/components/voice/rtc-client.ts`
- `src/lib/voice/agora.ts`
- `src/lib/voice/catalog.ts`
- `src/lib/voice/commands.ts`
- `src/lib/voice/conversation.ts`
- `src/lib/voice/draft-edits.ts`
- `src/lib/voice/http.ts`
- `src/lib/voice/prompt.ts`
- `src/lib/voice/repository.ts`
- `src/lib/voice/sarvam.ts`
- `src/lib/voice/sessions.ts`
- `src/lib/voice/settings.ts`
- `tests/voice-ui.test.tsx`
- `tests/voice.test.ts`

</details>

<details>
<summary>Modified files</summary>

- `.env.example`
- `README.md`
- `docs/API.md`
- `docs/SETUP.md`
- `package.json`
- `pnpm-lock.yaml`
- `scripts/verify-shop-modules.ts`
- `src/app/(frontend)/app-api/platform/test/route.ts`
- `src/components/SuperadminApp.tsx`
- `src/components/shop/VoiceModule.tsx`
- `src/lib/integration-catalog.ts`
- `src/lib/provider-catalog.ts`
- `src/lib/provider-manager.ts`

</details>

### Authentication recovery

The saved project credentials were rechecked against the official Preview agents
list endpoint. Fresh tokens sent by the SDK, and both quoted and unquoted token
header forms, all returned HTTP 401 `InvalidToken`. REST customer credentials
were not configured. This confirms an upstream authentication rejection; changing
the local 422 response to success would conceal the failure.

Use **Configure Agora credentials** beside the real-time voice settings, or
**Update Agora credentials** beneath the authentication error. Both open the
existing encrypted provider editor with Agora selected. Replace the matching
project App ID and active App Certificate from Agora Console, or supply both
REST customer credentials. Saved database values override environment values;
blank inputs preserve the saved value. Never paste a temporary RTC token into
the certificate field. Save, then test account access again. RTC audio still
requires a separate successful live session.

Follow-up diagnosis found that the saved App ID and App Certificate were
identical. The server now rejects that configuration locally with
`AGORA_DUPLICATE_CREDENTIALS`, including partial credential updates, before
writing replacements or making an external request. Replace the certificate
with the active certificate from the same Console project. Failed connection
tests now also refresh the card status and timestamp immediately.

### Readiness before voice requests

The shop voice screen now reads credential availability and per-capability
service enablement independently. Agora start is disabled while transport,
selected ASR, TTS, or understanding prerequisites are unavailable. Sarvam
standalone sample generation requires both a saved key and enabled TTS. The
screen lists missing setup, links to administrator setup, and refreshes readiness
without replacing the user's current ASR/transport choices. Browser fallback can
use a configured ASR with the limited parser and device speech when optional LLM
or provider TTS is absent. Server-side access and enablement checks remain in
place; the UI does not enable services or invent missing credentials.

## Follow-up live verification — 14 November 2026

After the user saved the Sarvam key, missing TTS/LLM service entries were enabled
through the existing audited store. The separate STT entry was restored after it
was changed to TTS during setup. Existing enabled defaults were preserved.

- Agora account access: passed with the current saved project credentials.
- Standalone Bulbul v3/Shubh Hindi synthesis: passed; returned 98,348 audio bytes.
- Saaras v4 Hindi ASR of that synthetic audio: passed; nonempty Hindi transcript.
- Sarvam 105b conversations intent: passed for a generic Hindi sales question.
  A real compatibility bug was fixed: `customer: null` now becomes `{name:null}`;
  malformed customer types are still rejected and mutation confirmation is mandatory.
- No microphone recording or actual shop data was used in these provider tests.
- Agora provisioning: blocked. `custom` was rejected as an unsupported LLM vendor;
  the corrected OpenAI-compatible vendor with the explicit Sarvam URL reached
  endpoint validation, which rejected `/pipeline/llm/url` as not approved.
  The app now returns `AGORA_ENDPOINT_NOT_APPROVED` with recovery instructions,
  without echoing provider error bodies. Configure an approved LLM or obtain
  Agora endpoint approval. Browser fallback uses Sarvam directly.
- Provider cards were updated with the actual standalone service checks and
  credential verification. These statuses do not claim native RTC audio works.

Earlier missing-key/401 observations above are historical and superseded by
these results. Real browser microphone/speaker exchange, native agent start,
barge-in and reconnect testing remain pending.
