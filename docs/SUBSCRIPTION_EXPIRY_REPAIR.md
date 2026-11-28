# Subscription expiry repair

## Confirmed root cause

A read-only check found Rajesh Kirana Store's original trial starts at 2026-11-13T20:49:14.761Z and ends at 2026-11-27T20:49:14.761Z (14 days). The current Free Trial catalogue duration is 30 days. Plan edits do not update existing subscription dates. Reports correctly enforce the assigned dates and return 402 after expiry. The account UI loses expired metadata because getEntitlement returns only valid subscriptions, then renders plan-null limits as zero.

## Repair contract

Keep entitlement enforcement, plan limits and payment/stock/customer data unchanged. Correct only the identified existing trial to 30 days from its original start (2026-12-13T20:49:14.761Z, 14 December 2026 02:19 IST), keeping the start/usage window, payment fields and row identity. Use a shop-locked, expected-value checked, administrator-audited maintenance operation; never shorten a later expiry, reactivate cancelled/unpaid records, reset usage, modify other shops or automatically renew on reads/plan edits. Perform the live write only after regression verification.

Expose additive expired/inactive/missing subscription metadata for account display, without treating it as an entitlement. Show previous-period usage without zero-denominator meters when inactive. Add plan-editor copy that existing assigned dates are preserved. No schema migration or Payload data operation is involved.

Framework skills are unavailable; use installed Next.js client-component documentation, existing MySQLStore/subscription/admin/audit patterns and package types. Preserve all preceding uncommitted UI/PDF/customer work. Production delivery and device checks remain pending until verified or explicitly reported unavailable.

## Implemented changes

- `src/lib/subscription-status.ts` and `src/lib/subscriptions.ts`: additive display-only metadata distinguishes active, expired, inactive, upcoming and missing assignments. `getEntitlement` and `requireFeature` remain strict; expired metadata never grants access.
- `src/app/(frontend)/app-api/account/route.ts`: returns `subscriptionOverview` and scopes inactive usage to the displayed assignment's original period, rather than presenting lifetime usage against a missing plan.
- `src/components/SubscriptionStatusPanel.tsx` and `src/components/ShopAccount.tsx`: displays actual expiry in IST, renewal guidance and previous-period usage without fabricated zero-denominator meters. Valid plans retain actual allowance/progress information. Existing account/name/language/phone settings remain.
- `src/components/SuperadminApp.tsx`: plan-editor copy explains that catalogue changes apply to new activations and preserve existing assigned dates.
- `src/components/shop/DashboardModules.tsx`: clears the previous error on retry, so restored report access can dismiss the stale expiry banner.
- `src/lib/subscription-maintenance.ts` and `scripts/repair-subscription-duration.ts`: explicit local administrator maintenance with read-only preview, stored active-administrator validation, original subscription lookup, shop locking, expected expiry/duration checks, extend-only behavior and atomic audit. Normal subscription reads/writes use existing authorization; administrator-profile revalidation follows the same dedicated internal lookup used by requireSuperadmin. The operation is not exposed to shop users or called automatically during reads. Audit metadata identifies it as explicit local maintenance, not a browser action.
- `tests/subscription-repair.test.ts`, `tests/subscription-ui.test.tsx`, `tests/voice-http.test.ts` and package scripts: authorization, idempotence, rollback, preserved period/payment fields, no-shortening/cancelled/unpaid safeguards, expiry boundaries, account display and real isolated HTTP report recovery.

No schema migration, automatic renewal, quota reset, new subscription row or entitlement bypass was added. The original expired trial remains the same record, with its original start and payment fields.

## Verification

207 unique Node cases passed across suites: memory/state/recovery/PDF/validation 88, UI/origins 52, RTC/toolkit lifecycle 3, structured command understanding 1, SQL/provider/HTTP/Agora 63. The five new subscription cases all pass. The final isolated HTTP case contains 152 acceptance checks, including report HTTP 402 before correction and HTTP 200 after correction, preserved usage of 10 requests, idempotent repeat and one audit event. Agora's 97 assertions remain included in the case counts. Initial fixture lookup and administrator-profile lookup failures were corrected before any live write; the final focused HTTP/Agora rerun passed. SQL suite results were combined without counting reruns twice.

Typecheck, changed-file formatting, diff whitespace checks and production build pass. `/`, `/superadmin` and `/voice-test` remain static. Commands: grouped Node/tsx suites, `pnpm test:disposable`, final `pnpm test:disposable --http-only`, `pnpm test:voice-transcripts`, `pnpm test:voice-command-understanding`, `pnpm typecheck`, `pnpm build`, Oxfmt and `git diff --check`. Disposable databases/test servers were removed, providers were mocked, and generated benchmark reports were restored. Earlier UI/PDF/customer changes were preserved.

## Applied live correction

After the user-authorized scoped database operation, Rajesh Kirana Store's trial now ends at **14 December 2026, 02:19 IST**. Original start remains **14 November 2026, 02:19 IST**; status remains trial and payment remains waived. The correction has exactly one administrator maintenance audit event. A read-only follow-up confirmed active entitlement, a readable report summary through the existing report service and unchanged Developer shop expiry. No real provider request or message was sent. The maintenance operation only writes the targeted subscription expiry and its audit record; invoice/customer/payment/stock data is untouched.

Refresh the shop app or use Retry to reload the corrected entitlement and report data. Live verification used the report service and entitlement gate; it does not claim an authenticated browser/public-ngrok HTTP test.

## Remaining delivery limits

Browser inventory returned `browser access host is unavailable`, so physical-device/account-dialog rendering is not verified. `figma make verify-deploy` returned `figma: command not found`; Make production delivery remains pending. No publish, Git commit or push was performed. The catalogue's duration still does not silently modify other assigned subscriptions; this is intentional access-control behavior, now explained in the administrator UI.
