# Agora connection recovery and saved-bill questions

## Screenshot diagnosis

The POST to `web-2.statscollector.sd-rtn.com/events/messages` failed with
`ERR_ADDRESS_UNREACHABLE`. This is a provider telemetry destination, rather than
the billing endpoint. Agora documents this specific error as a log-upload failure
that does not affect the call:
https://agoraio.zendesk.com/hc/en-us/articles/34283786189460-Receiving-errors-on-stats-collector-in-the-console-log-for-Web-SDK

A closed WebSocket candidate alone does not establish a complete RTC failure.
The screenshot cannot identify the firewall, DNS, VPN, browser extension or network
route responsible for the unreachable host. This change does not claim to repair
that external network path or suppress all SDK telemetry requests.

The screenshot also shows a separate application bug: “किसके नाम से बिल बनाया?”
was interpreted as a new bill request. It now reads the saved invoice instead.

## Changes

- Apply the public RTC logging controls before importing secondary SDKs. Set the
  documented RTM `logUpload: false` and toolkit `enableAgoraMetrics: false` options.
  No private SDK parameters, console filters, proxy substitutions or SDK patches.
- Combine actual RTC and RTM MESSAGE link states when reporting readiness. A media
  connection alone cannot report the conversation connected while messaging is down.
- Show a recoverable error on terminal transport loss. Retry leaves the browser
  transport and resumes the existing authenticated server session. It preserves
  the draft and reuses the existing usage reservation.
- Add the read-only `get_bill_summary` command and a managed-agent instruction.
  Hindi, Hinglish and English bill-customer questions read the invoice referenced
  by server session history through the existing tenant-scoped billing store.
  They do not create a draft, save a bill, or accept a client-supplied invoice ID.
- Preserve Agora RTC → ARES → managed LLM → validated actions → Murf. Preserve
  confirmation, tenant access checks and the preceding Wispr module removal.

## Verification

128 Node test cases passed across the action (22), transcript/transport (3),
recovery (6), voice UI (14), command understanding (1), quantity (7), shop UI (12),
MySQL (10), voice service (31), integrations (6), provider (13), HTTP (1) and
managed Agora command (2) suites.

The first HTTP run exposed a case-sensitive test expectation (`Ramesh` versus
the persisted `ramesh`). After correcting the expectation, the HTTP suites passed:
69 HTTP acceptance checks and 77 managed Agora checks. Provider HTTP is mocked;
these checks do not measure real speech recognition or provider latency.
Database tests used a random disposable database and removed it afterward.
Application records were not migrated or modified.

`pnpm typecheck`, `pnpm build`, targeted `oxfmt --check` and `git diff --check`
passed. No lint script is configured. The installed Node version is 24.15.0;
the package declares >=24.22.1 and pnpm reports that existing mismatch.

The production route table reports `/`, `/superadmin`, and `/voice-test` static.
All three returned HTTP 200 from a temporary production server on a free port;
POST to the retired dictation route returned 404. The existing dev server was
left running.

Verify production delivery remains pending: the Figma CLI is unavailable, so
`figma make verify-deploy` could not run. The browser host is also unavailable.
Physical microphone/playback, real transport interruption and reconnection,
and network reachability on the original device remain unverified.

## Reference fallback

The unavailable framework skills were not loaded. Used the repository-authorized
fallback: existing session/resume and billing patterns, installed Next.js
`node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-client.md`,
and installed TypeScript definitions for RTC 4.24.9, RTM 2.3.0, and toolkit 2.10.0.
Official public references:

- https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/iagorartc.html
- https://api-ref.agora.io/en/video-sdk/web/4.x/interfaces/iagorartcclient.html
- https://docs.agora.io/en/api-reference/api-ref/signaling/web

No schema, credentials, authentication or collection access rules changed.
