# Voice bottom controls audit and delivery

## Audit before implementation

VoiceAITest owns the embedded top mute/close row and an extra hidden-screen floating banner. Its onControlsChange effect exports only primary/disabled/active/muted/label through VoiceNavControls. DukaanApp stores this object and BottomNav invokes primary only when Voice is already selected; other tabs navigate. The always-mounted Voice sibling retains RTC during navigation. CSS voice-wide-nav overrides normal navigation on Voice, causing inconsistent microphone appearance.

Reuse busy, muting, processing, toolExecuting, transportReconnecting, session, muted, observed clientConnected/microphone/agent, liveReady, speaking and error. RTC leave already stops/closes tracks, playback, listeners, renewal timer and connections. end(false) flushes typed edits and preserves the server draft. Reconnect and polling stay owned by VoiceAITest.

Modify VoiceAITest, voice-controls, DukaanApp, ShopIcon and the navigation CSS, plus UI/client-state regression tests. Keep RTC/backend/provider code unchanged. Risks: stale end closures, duplicate start/stop requests, overlay/content collisions and accidentally unmounting the voice component during navigation. Preserve mounted identity, use current callback refs, guard in-flight starts and reuse busy/finally for ending. Put a compact session dock within the existing navigation instead of squeezing seven targets into 320px.

The nextjs-docs skill is unavailable. Fallback: installed Next.js use-client documentation, installed React/Next types and existing component/lifecycle patterns. No Payload/data changes. The three reference screenshots are mentioned in the pasted request but were not attached to this turn; implementation follows its explicit green/icon/pill specifications.

## Delivery checklist

- [x] Implement and test controls/state mapping.
- [x] Typecheck, full existing suites, formatting and production build.
- [ ] Verify production delivery: requested public routes, Make verify-deploy and 320/375/390/430px browser checks (report unavailable tooling explicitly).

## Implementation

The existing five navigation items retain their order. Voice uses one green microphone surface on every section; its selected surface is light green. A single compact session dock belongs to BottomNav, immediately above the same fixed navigation. It displays live status, dedicated mute/unmute and a red stop icon. It remains accessible on other sections, including sections that ordinarily hide navigation while a real session is active. The hidden-screen floating banner and embedded top row are removed. Voice remains mounted as the same sibling when the keyed page changes.

The control contract projects starting, RTC connecting, waiting for assistant, listening, muted, processing, tool execution, speaking, reconnecting, failure and stopping from existing state. A spinner sits inside the microphone, muting has its own spinner, and speaking uses a speaker icon without a startup spinner. No new UI state variables were introduced. A ref closes the duplicate-start gap before React rerenders; existing mute/ending guards remain. Current-action refs prevent stale callback closures. End(false) still owns microphone/RTC/server cleanup and draft preservation; busy clears in finally and obsolete save-intent timers are canceled. The bottom navigation never performs provider or API work.

Targets are at least 44px, the dock uses a two-row arrangement rather than seven compressed navigation items, safe-area space is included in navigation height, and active content gains bottom padding. Controls expose accessible labels/current/pressed states, polite status announcements, focus rings, pending disabled states and reduced-motion rules.

## Exact files changed

- `src/components/voice/VoiceAITest.tsx`: callback handoff, derived state, duplicate-start guard, stop pending/reset and removal of duplicate control rows.
- `src/components/voice/voice-controls.ts`: extended callback contract and pure presentation-state projection.
- `src/components/DukaanApp.tsx`: integrated session dock, consistent Voice button and active-session navigation visibility.
- `src/components/shop/ShopIcon.tsx`: stop and speaker icons in the existing icon system.
- `src/app/(frontend)/styles.css`: consistent navigation styling, dock spacing, safe-area handling and motion rules.
- `tests/voice-ui.test.tsx`: retained existing coverage with updated top-row assertions; added control callback, spinner/disabled and section/cleanup tests.
- `tests/voice-client-state.test.ts`: added state projection, priority, failure and stopped-state tests.
- `docs/VOICE_BOTTOM_CONTROLS.md`: audit and verification evidence.

AIAvatar, LiveTranscript, RTC transport, backend commands, provider configuration and database schema were inspected and left unchanged.

## Verification and limitations

185 Node test cases passed: grouped memory/state/recovery/validation suites 79, voice/shop/provider UI and origin suites 39, real toolkit/RTC lifecycle regressions 3, structured command-understanding 1, and isolated SQL/provider/HTTP/Agora suites 63. UI alone is 20 cases; client-state projection is included in the grouped 79. The disposable HTTP suite includes 89 checks and the Agora suite 97 assertions; these are not extra Node cases. Providers are mocked; no real provider delivery or physical microphone result is claimed. The disposable database was removed; application business data was not changed. Nondeterministic generated benchmark JSON was restored to its original committed content.

Commands: `pnpm test:voice-ui`, `pnpm test:voice-reliability`, grouped `node --conditions=react-server --import tsx --test` memory suites, grouped `node --import tsx --test` UI/origin suites, `pnpm test:voice-transcripts`, `pnpm test:voice-command-understanding`, `pnpm test:disposable`, `pnpm typecheck`, `pnpm build`, changed-file `oxfmt --check` and `git diff --check`. Production route output keeps `/`, `/superadmin` and `/voice-test` static. Database tests ran in the authorized disposable runner after sandbox socket restrictions were accounted for.

Browser inventory returned `browser access host is unavailable`. Therefore 320/375/390/430px geometry, virtual-keyboard behavior, safe-area rendering and real speech/session interaction remain unverified. The CSS dimensions and rendered control/state structure were checked; these do not establish visual verification. `figma make verify-deploy` returned `figma: command not found`. A new public ngrok probe was requested but declined, so public route/protocol verification for this change remains pending. No publish or Git push was performed.

Manual device checklist: at each requested width, start and watch the in-button spinner through connection/assistant join, then test listening, mute/unmute, tool work, speaking and reconnect. Navigate Home/Bills/Stock/Reports and a customer/invoice view while speaking; ensure the same dock/session remains. Stop with an unfinished typed draft, confirm microphone release and idle controls, then recover the preserved draft. Check keyboard focus, screen-reader announcements, reduced motion and final content visibility above the dock.
