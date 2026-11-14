# Dukaan AI API

All application routes are under `/app-api`. Except registration, login, logout,
and WhatsApp webhook verification, routes require a Better Auth shop session in an HTTP-only signed cookie. Platform
authentication uses a separate Better Auth realm and cookie. The standalone
backend is MySQL/MariaDB; original Payload CMS routes are archived under `legacy`.

Errors use:

```json
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "…" } }
```

## Authentication

- `POST /app-api/auth/register` — `{ name, shopName, phone, email, password, language? }`
- `POST /app-api/auth/login` — `{ email, password }`
- `POST /app-api/auth/logout`
- `GET /app-api/auth/me`

## Business data

`products`, `customers`, `bills`, `expenses`, `payments`, and
`inventory-movements` are available through:

- `GET /app-api/data/:resource?page=1&limit=50`
- `POST /app-api/data/:resource`
- `GET /app-api/data/:resource/:id`
- `PATCH /app-api/data/:resource/:id`
- `DELETE /app-api/data/:resource/:id`

Financial records cannot be deleted or edited in place. Bill item and total changes require cancellation and a replacement bill; payment status changes use payment records. Cancelling a bill returns its linked product stock once. Partial payments and refunds reconcile the bill balance in the same transaction. Tenant ownership is derived from the
authenticated user, never accepted from request data. Bill totals are calculated
on the server. Product-linked bill lines create immutable inventory movements. Insufficient stock rejects and rolls back the entire bill. Standalone inventory movements update product stock in the same transaction.

## Voice AI

- `GET /app-api/ai/status` — configured/missing credential status
- `POST /app-api/ai/transcribe` — multipart `audio`, `provider`, `language`, `model?`
- `POST /app-api/ai/intent` — `{ text, provider, model? }`
- `POST /app-api/ai/speak` — `{ text, provider, language, model? }`, returns audio
- `POST /app-api/ai/test` — performs a real provider request

Intent extraction never writes data. Mutating intents return
`confirmationRequired: true`; the client must submit the final validated
business record separately.

## Reports, invoices, backup

- `GET /app-api/reports/summary?from=<ISO>&to=<ISO>`
- `GET /app-api/invoices/:billId/pdf`
- `GET /app-api/backup`

## WhatsApp

- `GET /app-api/whatsapp/status`
- `POST /app-api/whatsapp/send` — text, payment reminder, or public invoice URL
- `GET|POST /app-api/whatsapp/webhook` — Meta verification and delivery events

Provider failures are passed back as explicit configuration or provider errors;
the server never returns a simulated connected status.

## Real-time voice sessions

The new protected `/app-api/voice/*` routes cover session start/stop/status,
RTC token renewal, Superadmin configuration/tests, contextual browser turns
and an authenticated confirmation endpoint. Test mode cannot write business
records. Provider/model choices come from validated voice settings and allowed
test overrides. See [REALTIME_VOICE.md](REALTIME_VOICE.md#api-guide) for current
contracts and the session-bound Agora tool callback.

## Independent voice engines

The current engine-specific settings, credentials, endpoints, setup and tests are
documented in [INDEPENDENT_VOICE_ENGINES.md](INDEPENDENT_VOICE_ENGINES.md). Sarvam
and Agora never share a voice pipeline. The former combined setup is historical.

## Delete an integration entry

`DELETE /app-api/platform/integrations` accepts only `{ "id": "integration-id" }`.
It requires an active Superadmin session and the normal origin/rate-limit checks.
The entry deletion and audit event commit together. Shared encrypted provider keys
are preserved, including when deleting the last entry. No replacement default is
selected automatically; deleting an enabled default can leave its capability
unavailable until another enabled default is configured.

Sarvam STT, LLM and TTS entries share one saved API key. Keep one entry per needed
capability and remove duplicates through the card's **Delete integration** action.
