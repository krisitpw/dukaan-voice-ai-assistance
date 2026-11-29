<div align="center">

<img src="public/dukaan-icon.svg" width="76" height="76" alt="Dukaan AI logo" />

# Dukaan AI

### Your shop. Your language. One assistant.

A voice-enabled shop management app for Indian retailers, with billing, inventory, customer accounts, expenses and reports in one workspace.

**Hindi · Hinglish · English**

![Next.js](https://img.shields.io/badge/Next.js-16.4-111827?style=flat-square&logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149ECA?style=flat-square&logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-typed-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL_%2F_MariaDB-local_backend-4479A1?style=flat-square&logo=mysql&logoColor=white)

[Features](#features) · [Dialog guide](#dialog-guide) · [Quick start](#quick-start) · [Voice commands](#voice-commands) · [Integrations](#integrations) · [Verification](#verification)

</div>

---

> **Current runtime:** a standalone Next.js application with a MySQL/MariaDB backend and Better Auth. The original Figma/Payload definitions are retained as references; archived Payload routes under `legacy/` are outside the active app. The application administration portal is **`/superadmin`**.

## Features

### Shopkeeper workspace

| Module                  | What you can do                                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🏠 **Home**             | See today's actual sales and expenses, open recent bills, use the voice assistant and launch quick actions.                                                                           |
| 🎙️ **Voice assistant**  | Record or type Hindi, Hinglish or English commands; read and replay responses; review bill, expense, payment and stock drafts before saving.                                          |
| 🧾 **Bills & invoices** | Create catalog or custom-item bills, apply a discount, mark payment due or paid, open the selected invoice, download a Hindi/English PDF and use native file sharing where supported. |
| 📦 **Stock**            | Add/edit products, search by name/SKU/barcode, filter low or empty stock, and record stock additions or adjustments. Referenced sale history prevents unsafe deletion.                |
| 👥 **Customers**        | Add/edit customer details, manage WhatsApp consent, view bills and account balances, and record payments or refunds.                                                                  |
| 💸 **Expenses**         | Add/edit/delete expenses with categories, dates and payment methods; filter the current day, last seven days or last thirty days.                                                     |
| 📊 **Reports**          | View sales, expenses, dues, bill counts, average bill, a daily sales chart and CSV export using Indian Standard Time.                                                                 |
| ⚙️ **Settings**         | Update profile/language, link a verified phone, edit invoice details, control read-only offline caching and spoken replies, manage backups and check microphone permission.           |

**Financial behaviour:** bill totals and numbering are calculated on the server. Catalog sales reduce stock transactionally. Insufficient stock rolls back the bill. Payments/refunds reconcile balances; cancelling a bill returns linked stock once. Net after expenses means sales minus recorded expenses, rather than a cost-of-goods profit calculation.

### Platform administration

The separate **Superadmin** workspace provides:

- **Overview & shopkeepers:** date-filtered summaries, growth charts, shop/plan/status search, detail tabs, account status controls and reviewed shopkeeper provisioning.
- **Plans & subscriptions:** plan pricing, durations, limits, feature access and audited subscription assignment, extension and cancellation.
- **AI providers:** provider-specific credential forms, service/model selection, default selection and connection testing.
- **WhatsApp & Firebase:** dedicated integration forms with the relevant fields instead of an AI model selector.
- **Usage & audit:** service usage records, connection results and platform change history.
- **System settings:** registration and platform settings.

Shop and platform accounts use separate authentication tables and cookies. Public registration creates shop accounts only. Superadmin accounts do not automatically receive access to private shop business records.

The console has a separate `/superadmin/login` page, mobile navigation and URL-backed module/detail navigation. Shopkeeper setup uses expiring Better Auth account-setup links; it does not expose a permanent password. See the [Superadmin redesign and operation details](docs/SUPERADMIN_REDESIGN.md).

## Dialog guide

The shop dialogs share rounded surfaces, green accents and consistent fields. They appear as a **bottom sheet on mobile** and a **centered dialog on desktop**, with scrolling, labelled headings, Escape dismissal, keyboard focus containment and focus restoration.

| Dialog / panel                        | Open it from                                                | Working actions and behaviour                                                                                                              |
| ------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Create bill**                       | Home → New bill; Bills → New bill                           | Choose customer, catalog/custom items, quantities, prices, discount and payment status. Confirm to create the invoice.                     |
| **Add / edit product**                | Home → Add stock; Stock → Add product / Edit                | Save product identity, unit, prices, stock, low-stock threshold and active status.                                                         |
| **Adjust stock**                      | Stock → Add / adjust stock                                  | Choose add/remove, enter quantity and reason, then confirm a recorded stock movement.                                                      |
| **Add / edit customer**               | Customers → Add customer / Edit customer                    | Save contact details, opening balance, notes and WhatsApp consent.                                                                         |
| **Customer ledger**                   | Customers → select a customer                               | View balance, bills and payments; open the payment/refund form or a bill.                                                                  |
| **Payment / refund form**             | Customer ledger → Record payment / refund                   | Select a bill or account balance, amount, direction, method and optional reference. Confirm a ledger record.                               |
| **Add / edit expense**                | Home → Record expense; Expenses → Add expense / Edit        | Review description, amount, category, date and payment method before saving.                                                               |
| **Voice review dialogs**              | Voice → a supported bill, stock, expense or payment command | Inspect/edit the draft. Closing the dialog does not save it; **Review draft** reopens it.                                                  |
| **Language & account**                | Settings → Language & account                               | Edit name/language, inspect subscription details and link a verified phone when Firebase is configured.                                    |
| **Invoice settings**                  | Settings → Invoice settings                                 | Save shop name, phone, address, GSTIN and numbering prefix. GSTIN is displayed; tax is not added automatically.                            |
| **WhatsApp**                          | Settings → WhatsApp                                         | Inspect readiness, choose an opted-in customer, review a text message and inspect delivery status. Requires configuration and plan access. |
| **Local storage & voice**             | Settings → Local storage & voice                            | Toggle this device's read-only cache or spoken responses; clear the current account's cached records.                                      |
| **Backup & restore**                  | Settings → Backup & restore                                 | Export a private snapshot, preview a restore and restore only into the same empty shop as its owner. Existing records are not overwritten. |
| **Privacy & security**                | Settings → Privacy & security                               | Check microphone access or lock the app by signing out.                                                                                    |
| **Provider configuration / test**     | Superadmin → AI providers → Configure / Test connection     | Save write-only credentials, check the service/model pairing and test the configured provider.                                             |
| **WhatsApp / Firebase configuration** | Superadmin → WhatsApp / Authentication → Configure          | Save the service-specific configuration and run an account-access check. Access checks alone do not prove message or SMS delivery.         |

**Code pointers:** [Home & bills](src/components/shop/DashboardModules.tsx) · [Voice](src/components/shop/VoiceModule.tsx) · [Stock, customers & expenses](src/components/shop/BusinessModules.tsx) · [Reports](src/components/shop/ReportsModule.tsx) · [Invoices](src/components/shop/InvoiceModules.tsx) · [Settings](src/components/shop/SettingsModule.tsx) · [Shared dialogs & fields](src/components/shop/client.tsx)

## Quick start

### Docker: start with one command

With Docker Engine/Desktop and Docker Compose running, use:

```sh
docker compose up --build -d
```

Open **[http://localhost:3000](http://localhost:3000)** for the Dukaan AI app, or
**[http://localhost:3000/superadmin/login](http://localhost:3000/superadmin/login)**
for platform login. Compose maps **host port 3000 to app port 3000** and runs the
production Next.js server, not a default web-server page. Register a shop account
to use a new installation; no administrator password is included.

The stack generates private database/auth/encryption credentials on first start,
waits for MariaDB readiness, then runs the existing checksum-checked migrations
and idempotent trial/settings seed. It creates a **separate Docker database**;
it does not connect to or import the host's XAMPP database or `.env.local`.
MariaDB uses internal port 3306 and is not published on the host.

If port 3000 is already occupied, choose a matching port and public origin:

```sh
PORT=3001 APP_PUBLIC_URL=http://localhost:3001 docker compose up --build -d
```

Reuse these overrides on subsequent `up`/build commands, or save the public
`PORT` and `APP_PUBLIC_URL` settings in an ignored `.env` file for Compose.

For a public HTTPS host, set `APP_PUBLIC_URL` to that origin when building and
starting; public Next.js settings are compiled into the build. Rebuild after
changing the origin. Configure third-party providers privately through Superadmin.
To create the first administrator, use the private standard-input helper below
with `docker compose exec -T app pnpm --silent db:superadmin` in place of its
local `pnpm --silent db:superadmin` command.

```sh
docker compose ps
docker compose logs --tail=100 app
docker compose stop
# Start again, preserving database records and credentials:
docker compose up -d
```

Keep all three named volumes (`db_data`, `db_credentials`, `app_runtime`) together
when backing up/restoring the stack. Ordinary stop/down preserves volumes; do not
use `docker compose down -v` on an installation whose data you need. Missing or
mismatched credential volumes cause startup to fail rather than silently rotate
keys. Local secrets, PDFs, uploads, dependency folders and development/test build
caches are excluded from the Docker build context.

The native setup below remains available without Docker. Compose readiness follows
the [Docker startup-order guidance](https://docs.docker.com/compose/how-tos/startup-order/)
and the official [MariaDB healthcheck](https://mariadb.com/docs/server/server-management/automated-mariadb-deployment-and-administration/docker-and-mariadb/using-healthcheck-sh).

**Docker verification — 29 November 2026:** clean image build passed using the
pinned toolchain; fresh migrations/seed completed and both app/database became
healthy. An isolated test stack used host port 3001 to preserve the existing
port-3000 development server. All four public pages returned Dukaan markup, 17
static assets loaded, and three signed-out protected APIs returned 401. A synthetic
account registered and logged in; its account/session and the generated credentials
survived a container restart. The 170 unit/UI tests and typecheck also passed.
These checks did not contact external providers or modify XAMPP business records.

### 1. Prerequisites

| Requirement         | Project configuration                                            |
| ------------------- | ---------------------------------------------------------------- |
| Node.js             | `24.22.1` in `.mise.toml`; package engine requires `>=24.22.1`   |
| pnpm                | `10.34.3` in `.mise.toml`; use the committed lockfile            |
| Database            | MySQL or MariaDB, such as local XAMPP                            |
| Local database port | `3307`                                                           |
| Local database name | `dukaan_voice_ai_db`                                             |
| Browser             | A current browser; microphone access requires HTTPS or localhost |

Use `mise install` if you already manage tools with mise, or provide the matching Node.js and pnpm versions through your existing tool manager.

### 2. Clone and install

```sh
git clone https://github.com/krisitpw/dukaan-voice-ai-assistance.git
cd dukaan-voice-ai-assistance
pnpm install --frozen-lockfile
cp .env.example .env.local
```

### 3. Prepare XAMPP and MySQL

1. Start **MySQL** in XAMPP and confirm it listens on **3307**.
2. Open your local **phpMyAdmin** instance.
3. Create an empty database named **`dukaan_voice_ai_db`**, using `utf8mb4`.
4. Set the following values in the ignored `.env.local` file:

```dotenv
PORT=3000
NEXT_PUBLIC_SITE_URL=http://localhost:3000

MYSQL_HOST=127.0.0.1
MYSQL_PORT=3307
MYSQL_DATABASE=dukaan_voice_ai_db
MYSQL_USER=root
MYSQL_PASSWORD=
MYSQL_USE_SOCKET=false
```

This root account with a blank password is the intended **local XAMPP configuration**. Use a dedicated database account and a private password on another host. The database port is separate from the Apache/phpMyAdmin HTTP port.

TCP is the default. For an intentional socket connection, set `MYSQL_USE_SOCKET=true` and provide the matching `MYSQL_SOCKET` path from your installation.

### 4. Initialize the app

```sh
pnpm db:setup
pnpm db:seed
```

- `db:setup` generates private `BETTER_AUTH_SECRET` and `PROVIDER_CREDENTIALS_ENCRYPTION_KEY` values when missing, checks Better Auth schemas and applies versioned domain migrations.
- Keep both generated secrets stable. Retain the credential-encryption key securely so saved provider credentials remain readable after moving or restoring the database.
- `db:seed` adds initial platform settings and a **14-day trial plan**, if absent. It does not create demo shopkeepers, products, customers or bills.
- New shop registrations receive the trial: 30 voice minutes, 100 AI requests, 100 products, 100 bills and reports enabled. WhatsApp is disabled on that seeded plan.
- Applied migration checksums are verified. Add a new migration rather than modifying one that has already run.

For an **existing installation**, back up the intended database, verify the effective `MYSQL_*` target and run `pnpm db:migrate` during the deployment process. This update includes `011_platform_indexes.sql`, an additive index migration. Do not rerun setup/seed or reset business data to update application code. Retain the existing authentication and provider-encryption secrets.

### 5. Run locally

**Development**

```sh
pnpm dev
```

**Production build**

```sh
pnpm build
pnpm start
```

| Entry point                     | URL                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------- |
| Shopkeeper app and registration | [http://localhost:3000](http://localhost:3000)                                   |
| Superadmin console              | [http://localhost:3000/superadmin](http://localhost:3000/superadmin)             |
| Superadmin login                | [http://localhost:3000/superadmin/login](http://localhost:3000/superadmin/login) |

Use one app server per port. To change the listening port, run, for example, `PORT=3001 pnpm dev` and update `NEXT_PUBLIC_SITE_URL` to the same origin. The shell scripts read `PORT` from their environment and default to `3000`.

### 6. Create a superadmin privately

A fresh clone contains **no default administrator password or account data**. The database bootstrap is separate from public shop signup.

`pnpm db:superadmin` reads a JSON object containing `email`, `password` and optional `name` from standard input. One way to supply it without putting a password in shell history is this optional **Python 3** helper, run from an interactive terminal:

```sh
python3 -c 'import getpass, json; print(json.dumps({
    "email": getpass.getpass("Superadmin email (hidden input): "),
    "password": getpass.getpass("Choose a private superadmin password: "),
    "name": "Platform Administrator"
}))' | pnpm --silent db:superadmin
```

The command uses Better Auth password hashing and refuses to overwrite an existing administrator. If your database already has the administrator account, sign in with its existing credentials instead.

## Voice commands

```mermaid
flowchart LR
    A[Microphone recording] --> B[Configured speech provider]
    B --> C[Transcript]
    T[Typed command] --> C
    C --> D{Interpretation}
    D --> E[Configured LLM]
    D --> F[Built-in shop commands when no LLM is enabled]
    E --> G{Read or change?}
    F --> G
    G -->|Read| H[Shop report or stock response]
    G -->|Change| I[Editable review dialog]
    I -->|User confirms| J[Validated shop API]
    J --> K[(MySQL)]
    H --> L[Text and optional speech playback]
```

### Try these phrases

| Say or type                                    | Result                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `Namaste` / `नमस्ते`                             | A greeting and an explanation of supported shop actions                                             |
| `Aaj ki bikri kitni hai?`                      | Today's recorded sales and expenses                                                                 |
| `This week sales`                              | A summary for the last seven days                                                                   |
| `Yesterday sales`                              | The previous day's summary                                                                          |
| `Chini ka stock kitna hai?`                    | Matching product stock; common Hindi grocery aliases can match an English catalog                   |
| `Naya bill banao`                              | A blank bill draft for review                                                                       |
| `Ram ka bill banao 2 kg chawal aur 1 kg chini` | A bill draft with explicit items/quantities; matching catalog prices or manual review supply prices |
| `200 rupees delivery ka kharcha`               | An expense draft for ₹200                                                                           |
| `Ram ne 500 rupees diye`                       | A received-payment draft; verify the customer and bill/account allocation                           |
| `500 ग्राम चीनी स्टॉक में जोड़ो`                    | A stock-change draft, with unit conversion when compatible with the selected catalog product        |

**Two interpretation modes**

- **Configured LLM:** uses your enabled default AI-understanding provider for supported retail intents.
- **Built-in shop commands:** a limited, deterministic interpreter used when no default LLM is enabled. It supports the phrases above and related patterns, returns helpful guidance for unsupported requests and does not provide open-ended conversation.

Microphone input still needs a speech-recognition provider. A speech-recognition key alone does not configure an LLM. Provider-backed TTS is optional; the app can use browser speech synthesis when no TTS service is configured. Playback also depends on browser permissions, installed voices and the device preference.

Recording stops after a speech pause, a no-speech timeout or the 45-second maximum, and can also be stopped manually. This separate recorded-turn flow uses the explicitly configured standalone STT provider; Agora voice sessions use Agora-managed ARES and do not use Deepgram. Missing or ambiguous financial values stay open for review. Intent interpretation alone does not save business records.

### Ordinary bills and safe retries

New shop voice sessions can save a complete, unambiguous **new catalogue bill** once when the customer is already known and every quantity and price is explicit. For example, `Ramesh ke liye 2 kilo chini add karo, 50 rupaye kilo` saves a ₹100 bill when the customer/product resolve and stock, subscription and other validations pass. The client reports success only after the transaction commits. Hindi and English equivalents use the same validation boundary.

Incomplete commands, custom items, existing/typed draft edits, new-customer details, payments and cancellation retain review. Test sessions cannot write business records, and older sessions without the automatic-save flag retain their previous review behavior. Provider callback retries replay the existing saved action rather than creating another invoice.

The bill editor supports existing, new and walk-in customers. New-customer name/mobile and optional details stay in the draft; customer creation/reuse and invoice linking occur together only on a successful save. Manual saves use a request ID to replay retries safely. Cancellation reverses only recorded net stock sales once; paid/partially paid bills or bills with payments remain protected by the existing accounting rules.

## Independent voice engines

The existing app now includes **Voice AI Test** at `/voice-test` and
separate Superadmin settings for **Sarvam AI** and **Agora**, alongside the original
manual and browser voice workflows.

- Separate engine credentials, configuration, sessions and audio pipelines.
- Real RTC/RTM client integration, scoped sessions, token renewal, live event handling
  and observed connection/audio/latency indicators.
- Standalone Sarvam `saaras:v4` ASR and Bulbul v3/v4 voice comparison.
- Contextual business drafts, transaction-backed idempotent saves and explicit confirmation for reviewed or consequential operations.
- Test mode that cannot create bills, payments, expenses or stock movements.

**Independent engines:** Sarvam runs its own Saaras → Sarvam LLM → Bulbul
pipeline. The required Agora setup uses Agora-managed ARES for Hindi recognition,
Agora-managed OpenAI for understanding, and Murf Falcon for Hindi speech. It has
no Deepgram credential or activation dependency. No Sarvam credentials or provider endpoints are sent to Agora. The engine
selector stops an active session before switching; both engines share the same
validated drafts, shop services and save/confirmation boundaries.

**Verification:** independent managed Agora agent creation and standalone Sarvam
Hindi/Hinglish ASR, multiple Hindi TTS voices and HTTP streaming passed. A synthetic Chrome microphone-to-playback flow passed for Sarvam; human microphone/speaker and network interruption checks remain unverified. Agora accepted managed session requests but later reported an RTC connection error.

See the **[independent engine setup, APIs, files and test report](docs/INDEPENDENT_VOICE_ENGINES.md)**.

## Integrations

### AI providers

Open **Superadmin → AI providers → Configure**, choose a supported service, review the model, enter credentials and save. Enable the integration and select a default for each required capability, then test it.

The names below are the **model defaults implemented in this repository**, not a claim that every provider/model has been tested or remains available for every account.

| Provider                                    | Implemented services                          | Server environment variable      | Repository model defaults                             |
| ------------------------------------------- | --------------------------------------------- | -------------------------------- | ----------------------------------------------------- |
| Deepgram (optional standalone feature only) | Speech to text                                | Optional `DEEPGRAM_API_KEY`      | `nova-3`                                              |
| Agora ARES                                  | Managed Hindi speech recognition              | No separate key; uses Agora      | Built-in                                              |
| Murf AI                                     | Hindi text to speech                          | Encrypted Superadmin integration | `FALCON`                                              |
| OpenAI                                      | Speech to text, understanding, text to speech | `APP_OPENAI_API_KEY`             | `whisper-1`, `gpt-4o-mini`, `gpt-4o-mini-tts`         |
| Sarvam AI                                   | Speech to text, understanding, text to speech | `SARVAM_API_KEY`                 | `saaras:v4`, `sarvam-105b-conversations`, `bulbul:v3` |
| Google Gemini                               | Understanding                                 | `APP_GEMINI_API_KEY`             | `gemini-2.0-flash`                                    |
| Anthropic                                   | Understanding                                 | `APP_ANTHROPIC_API_KEY`          | `claude-3-5-haiku-latest`                             |
| Google Text-to-Speech                       | Text to speech                                | `GOOGLE_TTS_API_KEY`             | Provider voice configuration                          |

Agora RTC/RTM testing is available at `/voice-test`. Configure `AGORA_APP_ID` and `AGORA_APP_CERTIFICATE`, with an optional paired `AGORA_CUSTOMER_ID` / `AGORA_CUSTOMER_SECRET` for REST authentication. The original recorded-turn workflow remains available. See the real-time guide for current live-test blockers.

Saved provider credentials are **write-only** and encrypted with **AES-256-GCM**. Blank fields preserve existing credentials; server environment values are a fallback. Rotating a key clears earlier test results. Credential verification proves account/key access; a successful service test is a separate result.

### Firebase phone OTP

1. Create/configure a Firebase project and web app.
2. In Firebase Authentication, enable **Phone** sign-in, configure SMS policies/billing as required and authorize the hosted app domain.
3. In **Superadmin → Authentication**, save `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_WEB_CONFIG_JSON` for the same project, enable the integration and select it as default.
4. Run the Admin-access test, then test the actual reCAPTCHA/SMS flow on an authorized hosted domain.

Only allowlisted public Firebase web configuration reaches the browser. The service-account key stays on the server. The app validates recent verified phone tokens, supports verified-phone linking and handles resend cooldowns. Firebase's Admin-access test does not prove SMS delivery. The hosted phone-auth flow requires a supported domain; localhost is not supported as a hosted phone-auth domain for this setup.

### WhatsApp Business

Use **Superadmin → WhatsApp → Configure**:

| Field                           | Purpose                                             |
| ------------------------------- | --------------------------------------------------- |
| `WHATSAPP_ACCESS_TOKEN`         | Meta token with the required WhatsApp permissions   |
| `WHATSAPP_PHONE_NUMBER_ID`      | Meta phone-number ID, not the display phone number  |
| `WHATSAPP_BUSINESS_ACCOUNT_ID`  | Optional business account identifier                |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Token shared with Meta during callback verification |
| `WHATSAPP_APP_SECRET`           | Verifies incoming webhook signatures                |
| `WHATSAPP_GRAPH_API_VERSION`    | Optional server-side Graph API version override     |

Enable/default the integration, grant WhatsApp through the shop's plan and configure the publicly reachable HTTPS callback:

```text
https://YOUR_APP_DOMAIN/app-api/whatsapp/webhook
```

The shop panel sends reviewed text only to opted-in customers. Meta messaging permissions and the customer-service window still apply. Account access, Meta acceptance and final delivery are different states. Incoming delivery events require valid signatures and matching phone/message identifiers. No automated template-campaign feature is claimed.

Saved invoices can be reviewed and sent as private PDFs to the linked, opted-in customer's normalized mobile number. Media-upload failures allow a fresh reviewed retry; uncertain message submissions block resending until reconciled. An accepted request is not shown as delivered: signed provider webhooks supply delivery/read status. No real customer messages are sent by the automated regression suite.

### Password recovery email

Set private `RESEND_API_KEY` and `AUTH_EMAIL_FROM` server values, configure an appropriate sender with Resend and test delivery. Without this configuration, password recovery returns an explicit setup error.

## Security and data boundaries

- `.env.local`, private keys, credentials files, dependencies, local caches and database backups are excluded from Git. `.env.example` contains configuration names and blank secret fields only.
- Keep secrets out of source, screenshots, issues and public client environment variables. Set private values through the integration form or the server environment.
- Tenant ownership is derived from the authenticated shop account; clients cannot assign an arbitrary shop ID.
- Business endpoints validate submitted fields. Financial totals, payment balances and stock movements are enforced on the server.
- Better Auth manages email/password credentials and signed sessions. Firebase handles verified phone authentication when configured.
- Offline storage is an account/shop-scoped **read-only cache**. It does not queue offline financial writes.
- Backup format v2 preserves financial fields and timestamps. Restore is owner-only, validated, transactional, plan-limited and restricted to the same empty shop.
- Migration SQL in `migrations/` is application schema, not a database export. Provider secrets and local account data are not part of this repository.

## Architecture

```mermaid
flowchart TB
    S[Shopkeeper app /] --> API[Protected app-api routes]
    P[Superadmin /superadmin] --> PA[Protected platform routes]
    API --> AUTH[Shop authentication / verified phone]
    PA --> ADMIN[Separate platform authentication]
    API --> STORE[Validated MySQL store]
    PA --> STORE
    STORE --> DB[(MySQL / MariaDB)]
    API --> SERVICES[Server-only AI, Firebase, WhatsApp and email integrations]
    PA --> SECRETS[Encrypted provider configuration]
    SECRETS --> DB
```

| Layer          | Implementation                                                                |
| -------------- | ----------------------------------------------------------------------------- |
| App framework  | Next.js App Router, React 19, TypeScript                                      |
| Interface      | Tailwind CSS v4, shared shop components, original green/neutral design tokens |
| Persistence    | `mysql2`, validated repositories, versioned SQL migrations                    |
| Authentication | Better Auth with separate shop/platform realms; optional Firebase phone auth  |
| Validation     | Zod and server-side domain checks                                             |
| PDF invoices   | `pdf-lib`, fontkit and a bundled OFL-licensed Noto Devanagari font            |
| Offline shell  | Web manifest, service worker and scoped IndexedDB cache                       |

<details>
<summary><strong>Project structure</strong></summary>

```text
src/
├── app/(frontend)/
│   ├── page.tsx                 # Shopkeeper entry
│   ├── superadmin/page.tsx      # Platform administrator entry
│   └── app-api/                 # Auth, data, voice, reports and integrations
├── components/
│   ├── shop/                    # Home, Voice, stock, customers, reports, dialogs
│   ├── SuperadminApp.tsx        # Platform administration
│   └── ServiceIntegrationEditor.tsx
├── lib/
│   ├── mysql/                  # Database, auth and validated store
│   ├── basic-commands.ts        # Deterministic shop command parser
│   ├── provider-manager.ts      # Server-side AI requests
│   └── provider-credentials.ts  # Encrypted credential storage
├── collections/                # Retained original domain definitions
└── payload-types.ts            # Retained shared TypeScript contracts
migrations/                     # Versioned application schema
scripts/                        # Setup, seeding and verification
public/                         # Icons, fonts, manifest and service worker
tests/                          # Focused regression coverage
docs/                           # Setup, migration and repair evidence
legacy/                         # Archived Payload routes and references
```

</details>

### Main API groups

| Route group                                   | Responsibility                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------- |
| `/app-api/auth/*`                             | Shop registration, login, logout, identity, phone and password recovery       |
| `/app-api/account` · `/app-api/shop-settings` | Profile/language and shop/invoice settings                                    |
| `/app-api/data/:resource`                     | Scoped products, customers, bills, expenses, payments and inventory movements |
| `/app-api/customers/:id/ledger`               | Customer balances, bills and payments                                         |
| `/app-api/ai/*`                               | Service status, transcription, intent extraction and speech playback          |
| `/app-api/reports/summary`                    | Date-filtered summary and `format=csv` export                                 |
| `/app-api/invoices/:id/pdf`                   | Authenticated PDF generation                                                  |
| `/app-api/backup`                             | Private export and preview/restore                                            |
| `/app-api/whatsapp/*`                         | Messaging readiness, reviewed sending and signed callbacks                    |
| `/app-api/platform/*`                         | Separately authenticated administration and provider configuration            |

Errors use a structured `{ ok: false, error: { code, message } }` response. Active providers/models are selected from the platform configuration; shop requests do not choose arbitrary provider credentials.

## Verification

**Recorded local results — 29 November 2026**

| Check                      | Recorded result                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| TypeScript                 | Passed                                                                                                                                                                   |
| Optimized production build | Passed; `/`, `/superadmin`, `/superadmin/login` and `/voice-test` static, authenticated APIs dynamic                                                                     |
| Regression suite           | **251 passed**: 169 unit/UI tests and 82 disposable database/provider/HTTP tests                                                                                         |
| Authenticated HTTP suites  | 76 platform checks, 152 voice checks and 97 Agora assertions nested within the test counts above; external providers mocked                                              |
| Production HTTP            | All four public pages returned 200; 17 referenced static assets were nonempty; signed-out auth, bills and platform APIs returned 401                                     |
| Formatting                 | Targeted Oxfmt and `git diff --check` passed                                                                                                                             |
| Critical workflows         | Concurrent/repeated cancellation, save retry/replay, customer rollback/reuse/isolation, three-language ordinary voice saves and WhatsApp failure/webhook handling passed |

These are recorded local results, not CI badges or a public-deployment guarantee. Test accounts/records were temporary, and provider fixtures used synthetic values with rollback or mocked responses.

### Run the checks

Use the disposable runner for database-backed checks. It loads the connection settings from `.env.local`, creates a randomly named `dukaan_test_*` database, applies migrations there, uses a separate HTTP server/build directory, then removes only that temporary database. The configured database user needs permission to create/drop that disposable database. Never point individual database suites at a business database.

```sh
pnpm typecheck
pnpm test
pnpm build
```

`pnpm test:unit` runs only unit/UI suites; `pnpm test:disposable` runs database/provider/authenticated HTTP suites with mocked external transports. No separate lint script or Prisma schema is configured; this application uses mysql2 and SQL migrations.

With the app running, check the HTTP workflows:

```sh
node --conditions=react-server --import tsx scripts/verify-shop-modules.ts
```

The independent-engine metadata check uses a temporary shop and cleans it up without external provider calls. The full shop script now requires VOICE_LIVE=1 because enabled intent providers may receive synthetic fixture commands. The earlier 35-check run included an optional, separately approved Deepgram synthetic speech sample. The independent-engine metadata run makes no provider request. Live provider checks require VOICE_LIVE=1 and can incur charges.

### Verification limits

- Visual/mobile/focus interaction and a real browser microphone flow remain unverified because the browser automation host was unavailable.
- Live Firebase SMS and WhatsApp message delivery were not tested.
- Open-ended AI requires a configured LLM; a fresh clone does not include provider accounts or secrets.
- Figma `verify-deploy` could not run because that CLI was unavailable. No Figma Publish or hosted deployment is claimed.
- Earlier local checks used Node `24.15.0` and pnpm `9.15.0`, producing engine warnings. Use the pinned toolchain for a fresh setup.
- The recorded dependency audit contains 26 advisories (1 high, 17 moderate, 8 low). These repairs did not change dependency versions; remediation and live deployment gates remain release follow-ups. See the [dependency audit](docs/SUPERADMIN_DEPENDENCY_AUDIT.json).

### Development storage versus deployment size

The audited workspace was approximately **3.24 GiB**, mostly installed dependencies and Next.js development/build caches. Approved removal of an unused `.next-test` build reclaimed about **316 MiB**, leaving approximately **2.95 GiB**. Test output regenerates on the next disposable run; do not remove it while a test server is active.

The production `.next` build excluding development/cache output was about **19 MiB**, including roughly **5 MiB** of static bundles. This excludes runtime dependencies and is not a complete deployment archive. Preserve dependencies required by the host; exclude local test/development caches and private files from deployment. Shared package caches, business data, uploads and invoices were preserved. See the [full storage and workflow audit](docs/WORKFLOW_STORAGE_AUDIT.md) for measurements, changed files and remaining verification limits.

## Troubleshooting

| Symptom                                    | Check / action                                                                                                                 |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Database connection refused                | Start XAMPP MySQL, confirm TCP port `3307` and verify `MYSQL_HOST` / `MYSQL_PORT`.                                             |
| Unknown database                           | Create `dukaan_voice_ai_db` in phpMyAdmin before running setup.                                                                |
| Missing auth secret                        | Run `pnpm db:setup` from the project root with the intended `.env.local`.                                                      |
| Applied migration checksum error           | Restore the applied migration file and add a new migration for changes. Do not reset the database to bypass the check.         |
| Login fails after changing hosts/ports     | Match `NEXT_PUBLIC_SITE_URL` to the actual app origin and sign in again.                                                       |
| Speech works but free-form commands do not | Configure and enable a default **LLM**, in addition to the STT integration.                                                    |
| Microphone cannot start                    | Allow the site's microphone permission; use HTTPS or localhost; try typed commands to isolate recognition from interpretation. |
| Text response appears without audio        | Check the device's spoken-response preference, browser audio permission and installed voices, or configure TTS.                |
| Provider says configured but fails         | Review model/service compatibility, key permissions, account quota and provider-access/service test results.                   |
| Firebase OTP is unavailable                | Check Phone auth, authorized hosted domain, SMS policy and matching Firebase project configurations.                           |
| WhatsApp is blocked                        | Check plan access, provider enablement, token permissions, opted-in customer and the messaging window.                         |
| Password recovery reports setup missing    | Configure Resend and a valid sender address.                                                                                   |
| Restore is refused                         | Use a valid v2 snapshot for the same empty shop; existing records are preserved.                                               |
| Interface looks outdated after a build     | Refresh the browser to load the current production assets.                                                                     |

## Documentation

- [Workflow repairs, storage measurements and latest regression results](docs/WORKFLOW_STORAGE_AUDIT.md)
- [Superadmin redesign, provisioning and subscription operations](docs/SUPERADMIN_REDESIGN.md)
- [Application performance and dependency review](docs/APP_OPTIMIZATION_REVIEW.md)
- [Independent Sarvam AI and Agora setup and verification](docs/INDEPENDENT_VOICE_ENGINES.md)
- [Detailed local setup](docs/SETUP.md)
- [Latest Voice and UI repair evidence](docs/VOICE_UI_REPAIR.md)
- [Shopkeeper and integration behaviour](docs/SHOP_MODULE_REPAIR.md)
- [MySQL migration plan and history](docs/MYSQL_MIGRATION_PLAN.md)
- [API overview](docs/API.md) — earlier overview; use the route implementation for current request contracts.
- [Original app review](docs/APP_REVIEW.md) — historical findings, superseded by the repair documents above.
- [Archived Payload runtime](legacy/README.md)

The bundled Noto Devanagari font includes its [SIL Open Font License](public/fonts/OFL-NotoSansDevanagari.txt). No application-wide open-source license has been declared in this repository.

---

<div align="center">

**Dukaan AI · Made for Bharat**

Built around everyday shop workflows, with reviewed changes and real business records.

</div>
