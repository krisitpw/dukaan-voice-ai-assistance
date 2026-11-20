# Independent Dukaan AI voice engines

This guide replaces the earlier combined Agora/Sarvam pipeline. Existing MySQL,
Better Auth, subscriptions, encrypted provider credentials, shop repositories,
drafts and confirmation receipts remain in use.

## Architecture

```mermaid
flowchart LR
  M[Microphone] --> S[Sarvam session]
  S --> AS[Saaras ASR]
  AS --> LS[Sarvam conversations LLM]
  LS --> TS[Bulbul REST / HTTP stream]
  TS --> SP[Speaker]
  M --> A[Agora RTC session]
  A --> AA[Agora ARES managed Hindi ASR]
  AA --> LA[Agora-managed OpenAI]
  LA --> TA[Murf Falcon Hindi TTS via Agora BYOK]
  TA --> SP
  LS --> C[Validated internal commands]
  LA --> C
  C --> D[Scoped drafts and shared context]
  D --> F[Explicit authenticated confirmation]
  F --> DB[Existing transactional MySQL services]
```

No Sarvam key, URL, ASR, LLM or TTS is sent to Agora. Agora has no generic custom
LLM URL in this implementation. Sarvam requests use only `api.sarvam.ai` and the
Sarvam credential namespace. The engine is recorded in each new session's JSON
snapshot, separately from its internal transport. The shared business boundary
is `executeVoiceCommand()` and the existing confirmation transaction.

## Reused and corrected work

- Reused: Sarvam REST ASR/TTS, AES-256-GCM credential storage, RTC/RTM client,
  Agora token generation, session ownership, shop locks, reviewed drafts,
  catalog price/unit handling, confirmation and action-revision uniqueness.
- Replaced: mixed provider settings, Sarvam inside an Agora pipeline, and the
  transport selector that implied Agora could carry a Sarvam engine.
- Added: independent configurations, engine selector, two real sample panels,
  Sarvam HTTP streaming, bounded provider retry, explicit cross-engine rejection,
  safe switching, admin sections, metadata logs and usage/performance views.
- Existing manual shop workflows and provider integrations remain available.

## Official contracts checked 14 November 2026

- [Sarvam ASR REST](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe):
  `POST /speech-to-text`, multipart audio, Saaras v4 recommended; v3 also exposed.
  Hindi, code-mixed speech and separate automatic detection are supported.
- [Sarvam chat V1](https://docs.sarvam.ai/api-reference/chat/chat-completions-v1):
  `POST /v1/chat/completions`, `sarvam-105b-conversations` for conversational
  workloads; `sarvam-105b` is the alternative. Context and JSON output are used.
- [Sarvam TTS REST](https://docs.sarvam.ai/api-reference/text-to-speech/convert):
  `POST /text-to-speech` returns base64 audio. Bulbul v3 is the stable starting
  model; v4-flash personas are a separate selectable catalog.
- [Sarvam HTTP streaming](https://docs.sarvam.ai/api-reference/text-to-speech/convert-stream):
  `POST /text-to-speech/stream` returns binary audio. The app requests MP3 and
  forwards the stream server-side. It does not expose a key in a WebSocket URL.
- [Agora ARES](https://docs.agora.io/en/ai/platform/models/asr/ares): Agora-managed
  Hindi ASR using `vendor: ares`, `credential.mode: managed`, and `language: hi-IN`.
- [Agora Murf](https://docs.agora.io/en/ai/platform/models/tts/murf): Murf Falcon
  Hindi TTS by secret reference through Agora BYOK.
- [Agora managed mode](https://docs.agora.io/en/ai/platform/build/managed-mode):
  the LLM uses an Agora-managed supported OpenAI model with no app-side OpenAI key.
- [Agora agent creation](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/create-agent),
  [session start](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/start-session),
  [authentication](https://docs.agora.io/en/api-reference/api-ref/conversational-ai/platform/authentication).

A live Sarvam request rejected `reasoning_effort: none` despite its presence in
published documentation. The engine omits that optional field. Contracts are
validated at runtime; upstream bodies, keys and authorization headers are not
returned in errors.

## Settings and credentials

Open **Superadmin → AI Voice Engines**. Tabs separate Sarvam, Agora, comparison,
voice testing, conversation logs, and usage/performance.

| Engine | Encrypted credentials | Independent nonsecret settings |
| --- | --- | --- |
| Sarvam AI | `SARVAM_API_KEY` | ASR and LLM models, Bulbul model/voice, Hindi/English/auto recognition, pace, sample rate, streaming, pause/session limits |
| Agora | `AGORA_APP_ID`, `AGORA_APP_CERTIFICATE`; optional paired `AGORA_CUSTOMER_ID` / `AGORA_CUSTOMER_SECRET` | ARES Hindi ASR, managed LLM and Murf Hindi TTS, speech/session limits and interruption policy |

Use the existing secure provider form. Secrets remain write-only in
`dukaan_provider_secrets`; no keys are copied into engine settings or sessions.
No new environment variable is required. Existing auth/database/encryption
variables remain as documented in [SETUP.md](SETUP.md). Environment files stay
ignored. Saved provider credentials take precedence over environment values.

Sarvam requires separate enabled STT, LLM and TTS integration entries. Saving the
API key does not enable a capability. Standalone sample generation needs only
the key and TTS enablement, independently of conversational readiness.

Agora requires an enabled Agora integration, matching project credentials and
access/credits for the managed Conversational AI stages. ARES needs no separate
STT account or key. Standalone Deepgram or OpenAI keys are neither required nor
read by its managed agent. Murf is the only TTS provider in the Agora pipeline;
its key is stored encrypted and copied to an Agora secret set server-side.
Account access, agent creation, session status and actual RTC audio are distinct checks.

## Data and migration

The additive migration `007_agora_ares_asr.sql` updates a saved Agora ASR default
from Deepgram to ARES. Migration `008_agora_murf_tts.sql` selects Murf Falcon and
removes obsolete Deepgram model/OpenAI voice settings. Existing unrelated records
and provider credentials are preserved.

Two independent settings rows, `sarvam` and `agora`, are added to
`dukaan_voice_settings`; the historical `platform` row is retained for legacy
manual functionality. New sessions snapshot `config.engine`, `engineSettings`,
server-only compatibility settings, request fingerprint and language. Request
replays cannot silently change engine or options. Agent caching fingerprints the
actual managed configuration and project certificate, so changed prompts/models
cannot reuse an incompatible cached agent.

Legacy mixed sessions cannot be resumed or mutated through the new engine flow;
they can still be stopped. Engine switching first stops the old session. Pending RTC startup is abortable, with checks before microphone creation/publication and cleanup after delayed joins; old callbacks cannot overwrite the next session. Sample players pause when a live session starts. A failed
stop keeps the selection on the old engine for retry. Drafts/history are not
copied to the next engine. Context is encrypted and cleared on stop/expiry;
raw microphone audio is not persisted. Metadata logs contain engine, lifecycle,
mode, timestamps and client-observed performance, not decrypted transcripts.
Service usage events retain sanitized errors and measured server latency.
Client-reported metrics do not determine quota or financial permissions.

## Endpoints

All paths below begin with `/app-api/voice`.

| Endpoint | Permission and purpose |
| --- | --- |
| `GET /engines` | Superadmin: independent configurations/readiness, no secret values |
| `POST /engines` | Superadmin: `{engine, settings}`; Agora-only `provision:true` |
| `GET /engines/logs?page=1` | Superadmin: paginated session metadata and 30-day service usage/errors |
| `GET /session/status` | Shop session: independent engine readiness |
| `POST /session/start` | Shop session: `{engine,requestId,mode,language}`; immutable engine snapshot |
| `GET /session/status?sessionId=...` | Owner: state/draft; agent presence is not fabricated |
| `POST /session/stop` | Owner: idempotent engine stop, usage reconciliation/context cleanup |
| `POST /session/refresh-token` | Owner: Agora only; renew remote and RTC/RTM client tokens |
| `POST /session/metrics` | Owner: validated client-observed numeric performance only |
| `POST /conversation/audio` | Owner: Sarvam only, multipart ASR or JSON TTS, stream where selected |
| `POST /conversation/turn` | Owner: Sarvam LLM and shared command interface only |
| `POST /conversation/confirm` | Owner: both engines, explicit confirmation and revision receipt |
| `POST /tools/:sessionId` | Agora-only session-bound capability: scoped read/draft tools; never confirmation authority |
| `POST /test/sarvam` | Superadmin or enabled shop service: standalone Sarvam ASR/TTS |
| `POST /test/agora` | Superadmin: actual Agora account access check |

The prior `/agent/configure` path aliases the independent admin settings API and
requires the new engine-specific body. No raw SQL tool or arbitrary provider URL
is accepted. Native Agora shop tools require a publicly reachable HTTPS app
origin. Local Sarvam shop actions and Agora test mode do not need that callback.

## Local start and independent testing

```sh
pnpm install --frozen-lockfile
pnpm db:setup
pnpm db:seed
pnpm build
pnpm start
```

Use the existing `dukaan_voice_ai_db` on XAMPP TCP port `3307`. Open
http://localhost:3000/voice-test with a shop account. Test mode is the default.
The admin screen is http://localhost:3000/superadmin.

1. Select **Sarvam AI**. Confirm only its settings/readiness are shown.
2. Start, allow the real microphone, speak Hindi and then Hinglish. Check the
   actual transcript, reply, audio, first-response timing and service errors.
3. Interrupt during a reply. The browser aborts local TTS/HTTP playback and
   retains the latest turn; acoustic echo cancellation is requested. This is
   local interruption of a recorded-turn pipeline, not Sarvam WebSocket duplex.
4. End and select **Agora**. Confirm the previous session is stopped and no
   history, draft, RTC token or provider key is transferred.
5. Start and allow the microphone. Require observed agent presence and actual
   audio receipt/playback, not just a successful REST response. Speak the same
   questions, interrupt, mute/unmute, drop/recover network and end the session.
6. Switch back to Sarvam and verify a new session/context. If stopping fails,
   resolve/retry the stop before switching.
7. Use the two comparison panels with each identical supplied sentence. Generate
   real Sarvam clips with different voices; join Agora to hear its matching
   greeting. Assess accent, rupees, Hinglish/product names, clarity and latency.
8. Use shop mode for the Ramesh → 2 kg rice + 1 kg sugar draft. Verify actual
   catalog prices, ask for missing values, edit, reject and explicitly confirm.
   Repeat confirmation and verify exactly one receipt/bill. Agora shop mode
   additionally needs the configured public HTTPS callback.

Focused checks:

```sh
pnpm test:voice
pnpm test:voice-ui
pnpm test:providers
pnpm typecheck
pnpm build
# Running-app checks with temporary fixtures, no external provider requests:
node --conditions=react-server --import tsx scripts/verify-independent-voice.ts
# Explicit live-provider opt-in; may consume credits; synthetic fixture data only:
VOICE_LIVE=1 node --conditions=react-server --import tsx scripts/verify-independent-voice.ts
```

The older complete shop verification script also requires `VOICE_LIVE=1` because
its intent routes can invoke enabled live providers. It must no longer claim a
provider-free run when those integrations are enabled.

## Verification and limitations

- Typecheck and optimized production builds passed. `/`, `/superadmin` and
  `/voice-test` are static routes; protected APIs are dynamic.
- **66 focused checks passed** across MySQL, providers, integrations, shop UI, voice contracts/business rules and independent engine UI checks.
- Independent Agora managed saved-agent creation passed with Sarvam network
  access explicitly blocked.
- A final isolated browser check cancelled a pending Agora startup, switched to
  Sarvam, started/stopped recording, and observed **zero live microphone tracks**,
  an available Start button and no runtime errors afterward. The input device
  was synthetic; this does not verify human audio.
- **10 provider-free HTTP checks passed**, followed by the live lifecycle run.
- **18 authenticated HTTP checks passed** for separate readiness, engine/transport
  rejection, private admin access, session replay, both engine switches, stopped
  task cleanup and no cross-engine interpretation/speech. The live command exits
  with code 2 to report the unresolved native RTC blocker, not a green audio gate.
- Live Sarvam multi-turn fixture testing retained Ramesh, used actual catalog
  prices to produce a ₹165 draft, blocked test-mode confirmation and delivered a
  real binary speech stream. Temporary shop fixtures were isolated and cleaned.
- An isolated Chrome test with generated microphone input passed the full
  Sarvam capture → ASR → LLM → streamed audio → browser playback-event flow after
  the MIME fix. This is a synthetic device test, not human microphone/speaker
  verification. Public home/admin/voice routes returned HTTP 200 with no page
  runtime errors. Both desktop and 390px mobile screens had no horizontal overflow.
- Sarvam Bulbul v3 Shubh, Priya and Suhani each returned actual Hindi audio.
  Bulbul v4-flash `shubh_enhi_companion` also returned actual audio.
- Synthetic Hinglish audio produced nonempty Saaras v4 Hindi and auto-detected
  transcripts; auto detection returned `hi-IN`. No real microphone was used.
- The official Sarvam MP3 streaming endpoint returned 12 chunks / 62,208 bytes
  for the rupee comparison sample. Transport chunks do not measure human quality.
- The connected browser host is unavailable, but isolated headless Chrome
  rendered desktop and 390px mobile voice screens without runtime errors or
  horizontal overflow. Screenshots were inspected locally. Physical microphone
  capture, human listening quality, acoustic barge-in and actual network-drop
  reconnect remain unverified.
- The synthetic browser microphone test exposed a real MIME compatibility bug:
  Chrome sends `audio/webm;codecs=opus`; Sarvam rejects that exact MIME string.
  The adapter now forwards the unchanged bytes with base MIME `audio/webm`.
  A regression test verifies both MIME normalization and byte preservation.
- Agora start requests were accepted, then the remote task reported
  `FAILED: agent exits with reason: RTC connection error`. Numeric and string
  UID probes both reproduced it, although certificate-signed REST authentication
  passed. Agent creation and initial RUNNING status are not proof of audio.
  Check the project's RTC enablement, certificate and network with Agora.
- Already-ended native tasks now stop idempotently. Failed launches record zero
  successful reserved usage. Renewal after a terminal failure is refused.
- **Authenticated admin browser QA passed after explicit user approval.** A
  generated temporary local Superadmin signed in through the real login API.
  Protected engine settings/log APIs returned HTTP 200. Separate Sarvam and
  Agora forms, engine comparison, voice testing, real metadata logs and usage
  panels rendered correctly. Mobile layout had no horizontal overflow and no
  browser runtime errors were observed. Provider settings were not changed and
  credential values were not displayed. The temporary account, auth account,
  sessions and its test audit records were deleted; zero matching rows in all
  five tables was verified. The earlier read-only fixture preview is superseded
  by these authenticated checks.
- Native Agora managed stages use Agora credits; entitlement/quota failures
  remain possible even after agent creation.
- Sarvam is a short recorded-turn ASR pipeline with progressive TTS. It does not
  claim a persistent duplex WebSocket session or incremental LLM token playback.
- Agora comparison audio is heard through the actual RTC agent; it is not
  replaced with a Sarvam clip or a fake prerecorded sample.
- Conversation logs deliberately retain operational metadata rather than a
  permanent transcript archive. Native tool history does not replace RTC
  transcript observation in the browser.
- Verify production delivery remains pending: the browser host is unavailable
  and `figma make verify-deploy` is unavailable in this local checkout (command not found).

## Files created

- `src/lib/voice/engines.ts`
- `src/lib/voice/engine-settings.ts`
- `src/lib/voice/engine-status.ts`
- `src/lib/voice/assistant.ts`
- `src/components/voice/stream-playback.ts`
- `src/app/(frontend)/app-api/voice/engines/route.ts`
- `src/app/(frontend)/app-api/voice/engines/logs/route.ts`
- `src/app/(frontend)/app-api/voice/session/metrics/route.ts`
- `scripts/verify-independent-voice.ts`
- `docs/INDEPENDENT_VOICE_ENGINES.md`

## Files modified

- `src/lib/voice/{agora,catalog,conversation,repository,sarvam,sessions}.ts`
- `src/components/voice/{VoiceAITest,VoiceProviderSettings}.tsx`
- `src/components/voice/rtc-client.ts`
- `src/components/SuperadminApp.tsx`
- `src/components/shop/VoiceModule.tsx`
- `src/app/(frontend)/app-api/voice/agent/configure/route.ts`
- `src/app/(frontend)/app-api/voice/session/status/route.ts`
- `src/app/(frontend)/app-api/voice/conversation/audio/route.ts`
- `src/app/(frontend)/app-api/voice/tools/[sessionId]/route.ts`
- `tests/voice.test.ts`, `tests/voice-ui.test.tsx`
- `scripts/verify-shop-modules.ts`
- `README.md`, `docs/API.md`, `docs/SETUP.md`, `docs/REALTIME_VOICE.md`

The unused mixed-engine `src/lib/voice/readiness.ts` helper was removed; it has no remaining production imports.

No dependency or new DDL migration was added for this correction. The existing
Agora SDKs, Sarvam REST adapters, browser MediaRecorder/MediaSource and MySQL
store are reused. Private environment files and diagnostic scripts remain ignored.
