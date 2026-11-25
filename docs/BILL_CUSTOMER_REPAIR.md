# Bill customer save repair

## Root cause (before changes)

The screenshot's repeated 422 responses match `confirmDraft`'s `CUSTOMER_NOT_FOUND` guard: a name without a customer relationship is resolved against existing customers only. BillEditor offers a walk-in option and an optional name, but no mobile/details form or customer-creation path. Selecting a customer also does not synchronize the displayed name. Draft autosave marks unresolved names incomplete. Retrying cannot resolve these missing inputs. The screenshot's auth/Agora/browser-extension messages are separate from this explicit business-validation response; their live occurrence is not reproduced.

## Repair contract

Use explicit existing/new/walk-in customer choices. New customer details reuse the current customer field validation (required name/mobile, optional address/notes/opening balance). Preserve explicit walk-in bills and existing customers. Customer details are transient request/draft data, stored only in the existing customer record and bill relationship after explicit confirmation. Create/link the customer inside the existing shop-locked bill transaction, with rollback and voice idempotency. Preserve finalized-invoice immutability, paid-bill/payment/stock restrictions, access controls and all existing data. No database/Payload schema change or live data mutation.

## Documentation fallback and delivery

The requested framework skills are not installed. Fallback sources: installed Next.js `use-client.md`, installed Zod/MySQLStore types, existing schemas, customer-phone canonicalization, shop-lock, confirmation ledger and bill-editor patterns. Verify production delivery remains pending until route/build checks and available browser/Make production checks finish.

## Implemented behavior

- Manual bill entry defaults to new-customer fields with required name/mobile and optional address, notes and opening balance. Existing-customer selection displays the saved mobile; walk-in is an explicit alternative. Voice draft editing retains a previously selected walk-in.
- Incomplete nested customer details autosave into the encrypted draft without creating business records. The same final validation is applied at manual/voice save. Unknown customer fields are rejected.
- Both save paths resolve the customer inside the existing shop transaction. A matching canonical mobile/name reuses the existing customer without overwriting details; a different name or ambiguous mobile produces an actionable error. Final voice confirmation remains idempotent.
- Failure rolls back both the new customer and bill. Editing an unpaid existing bill keeps its atomic replacement workflow; finalized bill, payment and stock restrictions remain intact. Switching customer or walk-in clears stale pending customer details.
- Manual and voice bill controls use 16px mobile inputs and 44px minimum heights. Customer fields remain in the existing responsive form.

## Verification

181 Node cases pass: actions 39, voice UI 17, shop/provider UI 16, reliability 10, recovery/quantity/auth/Murf/feedback/WhatsApp 29, RTC 3, command understanding 1, origins 3, disposable database/provider/HTTP/Agora suites 63. The HTTP suite includes 89 checks and Agora 97 assertions; these are included in the Node case counts. New coverage verifies incomplete draft preservation, required mobile, field injection, duplicate/mobile mismatch, failed-bill rollback, customer addition to existing unpaid bills, explicit walk-in and one-time confirmation.

Typecheck and production build pass; requested public pages `/`, `/superadmin`, `/voice-test` remain static. Public ngrok checks pass for 29 JavaScript/CSS assets, manifest, font, public pages, HMR HTTP 101 and origin validation. Formatting and diff whitespace checks pass. Tests used a random disposable database that was removed; no live business data was changed.

Browser inventory reports `browser access host is unavailable`, so actual device geometry/keyboard/speech remain unverified. `figma make verify-deploy` reports `figma: command not found`; the Make production-delivery check remains pending. No production publish or Git push was performed. Previous uncommitted draft/ngrok fixes are preserved.

Manual follow-up: refresh the app, edit the shown draft, enter the customer's mobile under New customer (or select their existing record), and save. Check 320/360/390/412px screens, keyboard scrolling and the final Save button on a physical device. Paid invoice relationships and ledger history still require their existing protected workflow.
