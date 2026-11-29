# Application optimization and regression review

Started 29 November 2026. Preserve the existing MySQL application, business
workflows, authentication, provider settings, and application records.

## Scope and findings

- Baseline `pnpm typecheck` passes.
- Relationship hydration currently performs a query for every relationship on
  every list row. Batch these reads without changing depth, normalization,
  authorization, missing relationships, or output ordering.
- Rate-limit buckets never expire from memory. Reclaim expired entries and bound
  storage while retaining active limits and structured 429 responses.
- Shared list choices can retain an old error after a successful retry.
- The shared modal disables its close button while pending, but Escape still
  invokes the close callback. Apply the same pending guard to keyboard dismissal.
- Shared API calls assume every error body is JSON. Preserve useful status and
  retry messages when a gateway returns an HTML or empty error response.

## Implementation constraints and fallback sources

The requested framework skills are not installed in this session. No Payload
schema/content/auth changes are planned. Authorized fallback sources:

- `node_modules/next/dist/docs/01-app/01-getting-started/05-server-and-client-components.md`
- `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`
- Installed `mysql2/promise` TypeScript definitions and the existing transactional
  store, `tests/mysql.test.ts`, and shared client implementation.

## Verification plan

- Add focused regressions for batched hydration, limiter expiry/capacity, and
  shared request handling.
- Run existing pure/UI tests and database/HTTP checks only against a randomly
  named disposable `dukaan_test_*` database. Never migrate or seed the app DB.
- Run typecheck and production build, and inspect the public route table.
- [ ] Verify production delivery: run `figma make verify-deploy`, inspect its
      production route table, and visit every generated public route. If platform
      tooling is unavailable, leave this pending and report that limitation.
- Browser interaction and physical microphone/provider delivery require separate
  verification; synthetic checks alone do not establish those outcomes.

## Results

- Batched relationship hydration: a 30-bill list with customers takes **4 queries
  instead of 33** (count, bills, bill items, customers). This is a deterministic
  query-count regression, not a production latency benchmark. Larger relationship
  sets are split into batches of at most 500 IDs. Depth-zero reads, missing
  relations, nested depth, user field redaction, independent returned objects,
  and fresh reads are covered.
- Rate-limit storage now removes expired entries and caps active keys at 10,000.
  A full limiter rejects additional keys without resetting existing callers'
  limits. It remains process-local, so it is not a distributed rate limiter.
- Shared requests preserve structured API errors and HTTP status when an upstream
  response is HTML or empty. Invalid successful JSON responses get a retry message.
- Choice retries clear old errors. Pending dialogs now apply their existing close
  guard to Escape as well as the close button.
- **216 passing Node tests**: 98 server/pure tests, 55 UI/client tests, and 63
  database/provider/HTTP tests through `pnpm test:disposable`. The latter includes
  152 authenticated HTTP assertions and 97 mocked Agora assertions. Application
  records were not used as test targets; the random disposable DB was removed.
- `pnpm typecheck`, `pnpm build`, targeted formatting, and `git diff --check`
  passed. The build's route table reports `/`, `/superadmin`, and `/voice-test`
  as `○ (Static)`; authenticated API routes remain dynamic.
- A temporary localhost production server returned HTTP 200 for all three public
  pages and all 15 referenced JS/CSS assets. The missing-page check returned 404;
  anonymous shop/platform auth and product requests returned 401. Manifest and
  service-worker requests returned 200. The temporary server was stopped.
- Existing HTTP/Agora/performance JSON evidence files were refreshed by their
  existing test suites. Their timings describe this local disposable run only.

## Remaining verification limits

- Production delivery remains pending: `figma make verify-deploy` could not run
  because this shell has no `figma` executable. No deployment was performed.
- Browser inspection could not run: the computer-use tool reports
  `The browser access host is unavailable`. HTTP and rendered-markup tests do not
  establish interactive behavior, keyboard dismissal, or responsive visual QA.
- Real provider audio, physical microphone behavior, and live WhatsApp delivery
  were not exercised. Provider HTTP tests use mocks and send no real messages.
- The local toolchain reports Node 24.15.0 / pnpm 9.15.0; package metadata asks for
  Node >=24.22.1. The checks above passed, but the toolchain mismatch remains.

This review verifies the changes and the exercised workflows; it is not proof
that every possible application path is defect-free. No schema, application
data, environment settings, credentials, or provider configuration was changed.
