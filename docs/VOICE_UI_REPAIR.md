# Voice and shopkeeper design repair

Requested 14 November 2026. Preserve existing MySQL records and transactional APIs.

## Work

- Restore the original Home cards, icon actions and Voice microphone/waveform using existing design tokens.
- Bring stock, customer, report, expense and invoice forms/popups into the same design.
- Correct mixed Hindi/English transcription selection and recording/playback state cleanup.
- Expand deterministic shop-command support without inventing an LLM or silently saving financial records.
- Give unsupported commands a helpful spoken response instead of a configuration exception.
- Verify production delivery: local checks completed below; browser preview and Figma Publish verification remain pending because those tools are unavailable.

## Investigation

The saved configuration has speech recognition but no default language model. The previous narrow fallback rejected normal greetings, expenses, payments and stock adjustments with HTTP 503. The app also mapped Hinglish to Hindi-only transcription, and the replacement UI did not reuse the original waveform, icon cards or popup layout.

## Delivered design

- Home reuses the original sales card, microphone banner, coloured icon actions, metrics and customer-avatar bill rows. Add stock and record expense open the shared editor popup directly.
- Voice reuses the original soft background, assistant badge, animated waveform, microphone/pause control and compact sample commands. Status details are expandable, and replies retain text plus playback.
- Stock, customers and expenses share the original green/neutral palette, rounded cards, consistent fields, empty states and clear primary actions. Reports use matching metric cards and a real-data sales chart. Settings use grouped icon rows.
- All shared popups use a mobile bottom sheet or centered desktop dialog, independent scrolling, labelled headings, keyboard focus containment, Escape close and restored focus. Financial voice drafts open in these dialogs and can be reopened before confirmation.

## Voice behaviour

- Hinglish uses Deepgram `language=multi`; Hindi uses `hi`; English retains `en-IN`. Playback receives its own supported locale. See https://developers.deepgram.com/docs/nova-3-language-prompting.
- The local shop-command interpreter supports greetings/help; today, week, month and yesterday summaries; named stock; bill drafts with explicit item quantities; expense drafts and received-payment drafts. Common Hindi grocery names can match English catalog names.
- Missing or ambiguous amounts remain blank. Prices come from matching catalog records or manual review. Unsupported commands return a helpful response instead of a configuration error; they do not save data.
- Microphone requests cannot be duplicated, recording has an independent maximum timer, and empty transcription cannot leave the interface processing forever. New recordings stop prior playback.

## Verification on 14 November 2026

- TypeScript and optimized production build passed. `/` and `/superadmin` are static in the route table; authenticated APIs remain dynamic.
- All 38 focused regression checks passed: 12 shop/voice, 9 MySQL, 8 provider, 6 integration, 1 provider UI and 2 authentication-request checks.
- All 35 live application HTTP checks passed, covering shop CRUD, payments, reports, invoice PDFs, backup safety, integration readiness and expanded voice commands. Only temporary test-shop records were removed.
- With explicit user approval, a 2.3-second computer-generated phrase, “Hello Dukaan. What are today’s sales?”, passed through the app’s transcription endpoint to saved Deepgram credentials in multilingual mode. It returned HTTP 200 and became a safe sales-report command. No microphone or real shop audio was used, and no secret was printed.
- The first synthetic fixture was empty because the sandbox could not access the local speech service. The app rejected it correctly. Regenerating through the local speech service produced valid audio; the full rerun passed.
- The final build is running at http://localhost:3000. `/`, `/superadmin` and `/manifest.webmanifest` returned HTTP 200.

### Verify production delivery — pending external tooling

The browser access host is unavailable, so visual/mobile/focus interaction and a real microphone flow could not be inspected. `figma make verify-deploy` was attempted and failed because `figma` is not installed here. Local verification is not a Figma Publish result.

Open-ended conversational AI still requires an enabled default LLM and its credentials. Shop commands do not impersonate an external language model. Browser speech playback depends on installed voices and browser audio permission; text replies remain available.
