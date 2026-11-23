# Voice response and control repair

> Historical implementation report: the Wispr-compatible dictation module was subsequently removed at the user’s request. See [the removal report](WISPR_REMOVAL.md) for current behavior; earlier dictation references below describe the previous version.

## Root causes

The embedded screen kept a fixed greeting above the avatar and displayed actual responses in a second card. Its floating microphone row duplicated the bottom navigation Voice icon. The bottom icon only navigated; it could not control the existing voice session. A rate-only final transcript such as `40 रुपये किलो।` was not interpreted as a follow-up to the bill draft, so localhost returned a generic clarification instead of updating the rate. Local backend responses also were not spoken through the connected Agora agent except at confirmation.

## Changes

- The existing avatar bubble now shows the actual latest assistant/backend reply. The separate response card is removed from the embedded screen.
- The floating microphone row is removed. The existing bottom-center Voice button starts the conversation or mutes/unmutes it when already on the Voice screen. From another module it first returns to Voice, without silently requesting microphone access. In dictation mode it focuses the text field.
- The live screen has explicit mute/unmute and Close controls beside the input-mode selector. The mic-off icon, accessible labels, pressed state and disabled states reflect the current session. Mute changes still call the existing RTC/recorder controls; rapid repeated toggles are guarded, and callbacks cannot update a closed/replaced session.
- Local command replies use the connected Agora toolkit's existing TTS pipeline to speak the validated backend response. No separate speech provider or direct Murf receipt endpoint was added.
- Hindi/English/Hinglish rate-only expressions update one clear line in the existing draft. Multiple possible products, missing products, malformed amounts and incompatible units ask for clarification without changing the draft. Compatible rate conversions use the existing decimal-safe calculation layer. Spoken `चालीस`/`chaalis` is supported.
- Updated line feedback names the product, quantity, rate and exact current total. Authentication, tenant isolation, draft revisions and explicit save confirmation remain unchanged.

## Files changed for this follow-up

- `src/components/DukaanApp.tsx`: connects the existing bottom navigation to the mounted voice screen.
- `src/components/voice/VoiceAITest.tsx`: one response surface, inline live controls and canonical local speech responses.
- `src/components/voice/voice-controls.ts`: typed client-only control handoff; no second session/service.
- `src/components/shop/ShopIcon.tsx`: mic-off icon.
- `src/lib/voice/text-command.ts`, `quantity.ts`, `commands.ts`: contextual rate interpretation and accurate draft feedback.
- `tests/voice-ui.test.tsx`, `voice-actions.test.ts`, `voice-transcripts.test.tsx`, `voice-http.test.ts`: control interaction, absence of duplicate UI, rate validation, RTC mute forwarding and persisted HTTP regressions.
- JSON test-result artifacts were refreshed by the existing isolated runner. Earlier uncommitted Agora/Murf work remains intact.

## Actual verification

| Suite | Passed | Failed |
| --- | ---: | ---: |
| Voice UI/control interaction | 14 | 0 |
| Shared voice actions/confirmation | 27 | 0 |
| RTC transcript/transport | 3 | 0 |
| Decimal/quantity | 7 | 0 |
| Command understanding | 1 | 0 |
| Recovery | 5 | 0 |
| Shop UI | 12 | 0 |
| MySQL invariants (disposable) | 10 | 0 |
| Voice/provider contracts (disposable) | 31 | 0 |
| Integrations (disposable) | 6 | 0 |
| Providers (disposable) | 13 | 0 |
| Authenticated HTTP (disposable) | 1 | 0 |
| Agora without Sarvam (disposable) | 2 | 0 |
| **Total Node test cases** | **132** | **0** |

The HTTP flow passed 66 acceptance checks, including a real scoped draft changing from ₹100 to ₹80 after `40 रुपये किलो।`, then back to ₹100, with no bill persisted before explicit confirmation. The Agora-only flow passed 75 checks. These checks are inside the Node cases, not additional cases. Test databases and their own servers were removed; application business data was not used as a fixture.

TypeScript, production build, Oxfmt and `git diff --check` passed. The build keeps `/`, `/superadmin` and `/voice-test` static. A temporary local production server returned 200 for all three routes and 404 for `/_not-found`, then stopped. An intermediate typecheck caught test-fixture typing errors, which were fixed; formatting issues in the final two test edits were also corrected before the final check.

`pnpm run lint` cannot run because no linter/script is configured. `figma make verify-deploy` cannot run because the CLI is unavailable. Browser inventory reports that its access host is unavailable, so actual screen geometry, physical microphone/mute behavior, Wispr insertion and audible Agora/Murf playback are not verified. Mocked RTC checks prove the mute/unmute API calls and protocol forwarding, not physical device operation.

- [x] Source changes, regression tests and local build.
- [ ] Verify production delivery and physical browser/audio behavior.

No framework skill was invented or claimed loaded. The authorized AGENTS.md fallback uses the installed Next.js 16.4.6 Client Component/route-handler documentation, React event types, Agora toolkit declarations and existing UI/service patterns. No credentials, schema or migrations were changed for this follow-up.
