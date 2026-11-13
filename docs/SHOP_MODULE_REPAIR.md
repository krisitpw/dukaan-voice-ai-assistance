# Shopkeeper and integration repair delivery

Completed locally on 14 November 2026. Existing MySQL shop records and accounts
were preserved. The application shell, protected API paths and tenant model were
extended rather than replaced.

> Follow-up: `VOICE_UI_REPAIR.md` supersedes the earlier voice-mode and UI findings below, with restored original design, expanded shop commands, 38 regression checks, 35 HTTP checks and approved live synthetic transcription.

## Functional changes

| Module | Implemented behaviour |
| --- | --- |
| Voice | Microphone recording stops after speech pauses, after a no-speech timeout, or at the recording limit. Requests have timeouts and visible errors. Typed commands, text responses, playback, language preferences and editable confirmation forms are available. Mutation drafts never save automatically. Catalog unit conversions prevent grams being interpreted as kilograms. |
| Current voice configuration | Only Deepgram STT is enabled. No default LLM or TTS integration is configured. Explicit basic mode supports today's report, named-product stock queries and opening a bill draft, using actual shop records. Free-form interpretation requires a configured LLM. Browser speech synthesis is used if TTS is absent. This is not presented as a simulated AI provider. |
| Stock | Add and edit products; search names/SKUs/barcodes; server-side low/out-of-stock filters; pagination; transactional restock/adjustment history and protected deletion. |
| Customers | Add and edit customer details/consent; view tenant-scoped ledger; record received payments/refunds against bills or opening balance. Outstanding balances include opening credit and unallocated payments. |
| Expenses | Add/edit/delete expenses with categories, dates and methods. Period filters use real records; failed saves preserve form contents. |
| Reports | IST date ranges, cancelled-bill exclusion, sales/expenses/dues, daily data and CSV export. Net after expenses is labelled accurately, without invented growth percentages. CSV text is protected against formula interpretation. |
| Bills and invoices | Manual bill entry works independently of AI. Selected-bill IDs are preserved. Numbers are assigned transactionally from the shop prefix; cancellation returns linked stock once. PDFs use actual shop details, support Hindi text and paginate long invoices. Native sharing sends the PDF file rather than an authenticated URL customers cannot open. |
| Language/account | Saved name/language preferences, subscription information, retry/error states and verified-phone linking. |
| WhatsApp shop panel | Readiness and plan checks, opted-in customer selection, reviewed text sending and shop-scoped delivery status. Meta acceptance is distinguished from delivery. Free-form messaging remains subject to Meta's customer-service window. |
| Invoice settings | Shop identity, phone, address, GSTIN and numbering prefix persist and appear on invoices. No tax is silently added. |
| Device storage | Account/shop-scoped read-only cache preference, voice playback preference and local-cache clearing. Existing server records are never cleared by the device action. |
| Backup/restore | Private version-2 snapshot export, preview and transactional restore into the same empty shop. Existing records are never overwritten. Restore validates IDs, relationships, totals, payments and current plan limits; stock snapshots are restored without replaying stock deductions. Only the owner can restore. |
| Privacy/security | Actual microphone-permission check and account locking by signing out, using the existing session framework. |
| WhatsApp admin | Dedicated token, number-ID, optional account-ID, verification-token and app-secret fields. Encrypted write-only storage with environment fallback, callback URL guidance and account-access tests. Incoming events require a valid HMAC-SHA256 signature and matching phone/message identifiers. |
| Firebase admin | Dedicated private service-account and public web-config JSON fields; matching-project and key validation; encrypted write-only storage; provider enablement and Admin-access checks. No AI model selector. Credential rotation creates a matching Firebase SDK app. |
| OTP login | reCAPTCHA lifecycle cleanup, resend cooldown, editable-number reset, six-digit validation, actionable Firebase errors, verified phone linking and recent-token checks. Disabled accounts/shops are rejected. Password/phone cookie switching no longer leaves the previous identity taking precedence. |

## Verification

- TypeScript and optimized production build passed. `/` and `/superadmin` are
  static in the production route table; authenticated APIs run on request.
- 34 focused regression checks passed: 9 MySQL, 6 integration, 8 provider,
  8 shop/voice UI-contract, 1 provider form and 2 authentication-request checks.
- The MySQL suite covers tenant isolation, stock rollback, payments/refunds,
  cancellation, numbering, restore consistency and prevention of overwrites.
- All 27 production HTTP module checks passed, covering product search/filter/count, restocking,
  editing, customer/payment ledgers, expenses, reports/CSV, account settings,
  voice readiness, backup safety, invoice PDFs and integration readiness.
- The final build is running locally; `/`, `/superadmin` and
  `/manifest.webmanifest` returned HTTP 200.
- With explicit user authorization, the saved Deepgram key passed live
  authentication against its official `/v1/auth/token` endpoint. No audio was
  sent. Hindi requests now map the app's `hi-IN` locale to Deepgram's supported
  `hi` code, with regression coverage. See
  https://developers.deepgram.com/docs/models-languages-overview.
- A 70-item Hindi/English invoice generated a valid four-page PDF.
- Synthetic credential tests run in rolled-back transactions. Temporary HTTP
  shop accounts and only their records are cleaned up after verification.

## Actual external limits

- Full conversational interpretation still requires an enabled/default LLM and
  its credentials; adding a speech-recognition key alone does not supply one.
- Real Firebase SMS requires an enabled Phone provider, SMS policy, authorized
  hosted domain and valid project credentials. Firebase does not support
  localhost as a hosted phone-auth domain. Its Admin connection test does not
  prove SMS delivery. Follow https://firebase.google.com/docs/auth/web/phone-auth.
- WhatsApp delivery needs valid credentials, customer consent, an eligible
  messaging window and a publicly reachable HTTPS webhook. No real WhatsApp
  messages or SMS were sent during automated verification.
- The browser automation host is unavailable. Automated visual, microphone and
  real OTP interaction testing could not be performed. Figma's verify-deploy CLI
  is also unavailable; local production evidence is not a Figma Publish.
