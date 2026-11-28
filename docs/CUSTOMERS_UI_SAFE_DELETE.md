# Customers UI and safe-delete audit

## Source audit before editing

CustomersModule uses useList(customers, search, page). The hook requests 20 server-filtered rows, tracks loading/error/offline and aborts obsolete requests. Name/phone prefix search is implemented by the generic GET route; search already resets page to 1. Creation and editing share RecordEditor, which submits a field allowlist through POST/PATCH and preserves uncontrolled form values on failures. Successful writes close the editor and refresh the list. CustomerLedger loads the owned customer plus bills/payments through the existing ledger endpoint; payment/refund and onBill navigation already exist.

The current customer list has a separate ModuleIntro, a ledger-clickable information row and an Edit button, but no Delete control. Customers have name, phone, address, openingBalance, notes and whatsappOptIn, without active/archive status. Customer phone normalization is already in the server schema. The database has a nonunique shop/phone lookup index, not a uniqueness rule; retain those existing semantics rather than introducing a new constraint on existing data.

Generic DELETE hard-deletes through MySQLStore and writes its audit afterward. Foreign keys from bills, payments and invoice-delivery history use ON DELETE RESTRICT. There is no archive/restore lifecycle or soft-delete filtering. Keep the brief's conservative fallback: reject deletion of customers with history or nonzero opening balance, and permit deletion only of unreferenced zero-balance customers. Do not add an unrequested schema lifecycle, fake status or cascade. Clear server checks plus existing FKs protect history, and delete/audit must share the same shop-locked transaction.

## Scope and fallback sources

Remove only Customers ModuleIntro. Preserve search/add, loading/error/empty states, existing editor and ledger modals, pagination and global navigation. Use initials from actual names and a two-row customer card with Ledger/Edit/Delete. Confirm deletion explicitly, keep failures in the dialog and announce success. Clamp an emptied last page to a valid page without fetching all customers.

Framework skills are unavailable. Sources: installed Next.js use-client guide, generated Customer types, MySQL schema/store and migration definitions, generic data APIs, existing modal/focus management, list hook and editor patterns. No Payload data/schema change or live customer mutation is planned. Previous uncommitted UI/PDF work is preserved.

## Verify production delivery (pending)

- [x] Customer UI/delete/search/editor/ledger and full regression suites.
- [x] Typecheck, formatting, production build.
- [ ] Browser comparison at 320/360/375/390/430px and production verification, subject to tool availability.

## Implemented UI and behavior

The separate ModuleIntro is removed. Search and Add customer come first, followed by the compact Customers list section and reference-style cards. Avatars use grapheme-safe actual-name initials. Cards have name/phone above a divider, Ledger at left and Edit/Delete at right. No Active or Archived badge is shown because neither status exists in the model. Actions wrap and use 44px minimum targets. The main header and global navigation remain.

Add/Edit retain RecordEditor, supported fields, server normalization, WhatsApp consent, existing duplicate-phone semantics and failed-input preservation. The selected ID keys the editor; success closes it, announces the outcome and refreshes the list. A synchronous submit guard prevents duplicate requests before rerender. Customer HTML name/phone lengths match the existing server limits. The ledger retains bill navigation and payment/refund components; retry now clears the previous error before reloading.

Delete opens the existing accessible modal with the requested message and explicit Cancel/Delete customer actions. Pending delete disables both actions and dialog close. Errors stay in the dialog; success announces deletion, refreshes and moves an emptied final page back. A server-result page clamp handles concurrent removals. Only the successfully deleted record is removed from the current offline cache; deletion is unavailable while viewing offline data.

Server-side protection is enforced in MySQLStore.delete, not just the UI: shop/parent locks, owned record lookup, non-zero opening-balance protection, and indexed dependency checks for all historical bills, payments and invoice deliveries. Existing foreign keys remain the final restriction, including unexpected dependent records. Protected deletion returns HTTP 409 CUSTOMER_HAS_HISTORY and never changes financial records. Successful delete and its audit event share the existing authenticated shop transaction. DELETE is rate-limited like other writes. No archive/restore functionality, new status field or migration was introduced; history-bearing customers remain editable and their ledgers remain accessible.

Search remains paginated on the server. In addition to existing name/phone searches, indexed phone prefix variants handle local, +91-formatted and Devanagari-digit queries against canonical stored numbers, without loading every customer or normalizing every row in SQL.

## Exact files changed for this task

- `src/components/shop/BusinessModules.tsx`: customer list/modal workflow, page recovery, editor submission guard and ledger error reset.
- `src/components/shop/CustomerCard.tsx`: customer card, initials, delete dialog and page-after-delete helper.
- `src/components/shop/client.tsx`: optional disabled-close state for the existing Modal; other callers keep default behavior.
- `src/components/shop/ShopIcon.tsx`: book icon in the existing icon system.
- `src/lib/mysql/store.ts`: durable customer-delete dependency and balance protection.
- `src/app/(frontend)/app-api/data/[resource]/[id]/route.ts`: atomic delete/audit and write rate limit.
- `src/app/(frontend)/app-api/data/[resource]/route.ts` and `src/lib/customer-phone.ts`: indexed phone-prefix search variants.
- `src/lib/offline-store.ts`: removal of a deleted cached record.
- `tests/customers-ui.test.tsx`: customer presentation, callbacks, modal/pending states, editor prefill, page recovery and phone-prefix checks.
- `tests/voice-http.test.ts`: real authenticated CRUD/search/pagination/delete/ledger/audit isolation checks against disposable SQL.
- `package.json`: reusable `test:customers` script.
- `docs/CUSTOMERS_UI_SAFE_DELETE.md`: this audit/report.

## Verification results

202 unique Node cases passed: memory/state/recovery/PDF/validation suites 84, customer/bill/voice/shop/provider UI and origins 51, toolkit/RTC lifecycle 3, structured command understanding 1, and disposable SQL/provider/HTTP/Agora suites 63. The seven new customer UI cases all passed. A final focused disposable HTTP/Agora rerun also passed, including edited-customer ledger readback and absence of false delete-audit events. The final HTTP case contains 138 acceptance checks; Agora contains 97 assertions, included in the Node counts. The earlier nested-button test used an overly broad regex that matched sibling buttons; it was replaced by an actual tag-depth assertion before the passing run.

Real HTTP checks cover required fields, normalized phone, preserved duplicate-phone semantics, selected-ID editing, failed-edit preservation, name/local/international/Devanagari phone search, page boundaries, explicit deletion of unreferenced customers, cross-user rejection, protected bills/payments/positive and negative balances, protected customer invoice/ledger access, correct payment-only ledger balance and successful delete audit. Customer cancellation/UI callbacks are unit checks, not physical-device claims. Existing payment/refund, financial immutability and tenant tests pass.

Commands: `pnpm test:customers`; grouped Node/tsx commands for every existing memory/UI/PDF/origin suite; `pnpm test:voice-transcripts`; `pnpm test:voice-command-understanding`; `pnpm test:disposable`; final `pnpm test:disposable --http-only`; `pnpm typecheck`; `pnpm build`; changed-file Oxfmt and `git diff --check`. The random disposable databases and their test servers were removed. No live customers, invoices or payments were mutated. Providers were mocked; no real messages were sent. Nondeterministic generated benchmark reports were restored. `/`, `/superadmin` and `/voice-test` remain static in the build route table.

Browser inventory returned `browser access host is unavailable`. Therefore no screenshot comparison, actual 320/360/375/390/430px geometry, focus/keyboard or mobile tap verification is claimed. Responsive classes and rendered structure were checked only. `figma make verify-deploy` returned `figma: command not found`; production delivery remains pending. No commit, push or deployment was performed.

Manual follow-up: check the card layout at each requested width, add/edit a customer and search by local/canonical phone, open the correct ledger/bill, dismiss deletion without changes, delete an unreferenced test customer and verify page recovery, then attempt deletion of a customer with history and confirm their details/ledger remain accessible. An archive/restore lifecycle would be a separate coordinated schema and workflow change; it is not represented by a fake badge or hidden flag here.
