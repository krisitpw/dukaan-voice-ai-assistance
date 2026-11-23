# Wispr-compatible dictation module removed

The separate Voice Dictation mode, command textarea, input-mode selector, external Wispr instructions, dedicated `/app-api/dictation/turn` route and `src/lib/voice/dictation.ts` service have been removed. The old usage document was deleted; prior engineering reports are marked historical.

The embedded screen now directly uses Live AI Voice. The existing avatar/reply bubble, bottom-center Voice action, mute/unmute and Close controls remain. Agora RTC/ARES/managed OpenAI/Murf, the independent Sarvam testing engine, manual bill forms, billing services, decimal parsing, shared commands, confirmation and reviewed invoice delivery remain intact.

No database schema or records were deleted. Previously stored text-only contexts cannot be loaded as live sessions or confirmed through the remaining endpoints. Their encrypted records are retained under the existing retention policy. No credentials or dependencies were changed; this integration never installed a Wispr SDK.

## Verification

Dedicated dictation-only tests were removed with the deleted implementation. Shared command/quantity/confirmation tests remain. The existing authenticated HTTP acceptance flow now starts an Agora localhost session through the real lifecycle service with mocked provider boundaries, then exercises the existing live-turn endpoint instead of the deleted dictation endpoint. It explicitly verifies that POST to the removed route returns 404.

| Executed suite | Passed | Failed |
| --- | ---: | ---: |
| Voice UI, including absence of mode/form | 14 | 0 |
| Shared voice actions and confirmation | 21 | 0 |
| Recovery and retired-context rejection | 6 | 0 |
| RTC/transcript transport | 3 | 0 |
| Quantity/decimal parsing | 7 | 0 |
| Shared command understanding | 1 | 0 |
| Shop UI/manual workflows | 12 | 0 |
| Disposable MySQL invariants | 10 | 0 |
| Disposable voice/provider contracts | 31 | 0 |
| Disposable integrations | 6 | 0 |
| Disposable provider configuration | 13 | 0 |
| Authenticated live-turn HTTP flow | 1 | 0 |
| Agora without Sarvam | 2 | 0 |
| **Total Node test cases** | **127** | **0** |

The HTTP flow contains 67 acceptance checks, and the Agora-only flow contains 75. They are checks inside the listed test cases, not additional Node cases. Actual authentication, bill persistence, stock changes/rollback, fractional quantities and reviewed delivery use disposable MariaDB. External Agora/Meta responses are mocked. Temporary test databases/servers were removed; application business data was not used as a fixture.

Initial checks exposed stale generated route types and fixture assumptions about the removed endpoint's totals response and transaction helper. Those were corrected before the final green checks. TypeScript, production build, formatting and whitespace checks passed. The build has no dictation route. A temporary local production server served `/`, `/superadmin` and `/voice-test` with HTTP 200 and returned HTTP 404 for POST to the removed endpoint, then stopped.

Framework changes use the explicitly authorized AGENTS.md fallback, installed Next.js documentation/types and existing client/service patterns. No unavailable skill was claimed loaded. Production/browser/audio verification remains distinct from these local checks. The browser host and Figma CLI are unavailable, and no lint script/linter is configured, so those checks could not be completed.

- [x] Remove dedicated frontend/backend feature and update regression coverage.
- [x] Verify local build and type safety.
- [ ] Verify production delivery and physical browser/audio behavior.
