# Bill Details UI audit and delivery

## Audit before editing

InvoiceModule already renders inside DukaanApp's global shell. Its shell explicitly excludes invoice/bill-detail screens from BottomNav, except during an active voice session. BottomNav compares the exact screen name, so neither invoice alias selects Bills. The Voice component is a persistent sibling of the keyed page; keep that architecture to avoid destroying sessions during navigation.

InvoiceModule owns authenticated bill/shop loading, the delivery-review modal, the existing PDF endpoint, native file sharing with download fallback, and confirmed bill cancellation through the existing PATCH route. Redesign the presentational view only; preserve these actions and their safeguards. The back header returns to Bills. No backend, schema, payment/stock calculation or delivery changes are needed.

## Plan and scope

Match the supplied card layout, green accents, invoice/date/status metadata, customer details, items, totals and two-column action grid. Use real bill/shop/customer values. There are no product-photo or shop-logo fields in the current model; use the existing vector icons, not invented image URLs. Labels follow the latest user request: Auto WhatsApp Invoice and Share Invoice. The former still opens the established recipient/consent/delivery review.

Reuse the single global navigation, map both invoice aliases to Bills, and retain safe-area/content spacing and active voice dock. No separate footer inside InvoiceModule. Framework skills are unavailable; fallback sources are installed Next.js use-client documentation, existing component/action patterns, generated Bill/Shop/Customer types and current CSS. Previous Voice-control and PDF changes remain preserved.

## Verify production delivery (pending)

- [x] UI/action/navigation regressions and full suites.
- [x] Typecheck, formatting and production build.
- [ ] Runtime/public route checks, Make verify-deploy, and browser checks at 320/360/375/390/430px plus tablet/desktop, subject to available tools.

## Implemented result

Bill Details now uses the reference's white/green card structure: back/title/subtitle header with the existing settings avatar, storefront branding and watermark, invoice number, explicit IST date/time, payment badge, customer contact strip, counted item list, subtotal/discount/total/balance panel and four balanced action buttons. Optional shop/customer fields are omitted when absent. Long text and amounts wrap, and small screens stack content/actions. Product thumbnails use the existing box icon because the current Product schema has no image field. No image URL, sample shop or product data was added to the application view.

Auto WhatsApp Invoice opens the same InvoiceDeliveryReview modal; recipient eligibility, consent and explicit delivery confirmation remain. Download PDF and Share Invoice still use the existing invoice PDF endpoint, with native sharing and the existing download fallback. Cancel Bill retains the same confirmation text and PATCH workflow. Already-cancelled bills show a disabled cancellation control. Pending actions disable repeat clicks and restore state in finally; user-dismissed share sheets remain silent.

There is one BottomNav in the signed-in global shell, including invoice views and other shop sections. Both invoice aliases derive Bills selection from the actual screen. The five existing navigation items retain order and callbacks. The Voice sibling remains mounted outside the keyed page; its active conversation dock and callbacks are preserved. Base app padding now includes the safe-area inset, with the existing larger active-voice allowance retained.

## Exact files changed for this task

- `src/components/shop/InvoiceModules.tsx`: retained data loading, refresh/error handling and delivery modal; integrated the new presentation and pending-action guard.
- `src/components/shop/BillDetailsView.tsx`: reference-led presentational bill view using persisted values and passed callbacks.
- `src/components/shop/invoice-file-actions.ts`: extracted the existing download/share/cancel browser workflows for direct regression testing.
- `src/components/DukaanApp.tsx`: Bill Details header, invoice-to-Bills active mapping and single persistent global footer.
- `src/components/shop/ShopIcon.tsx`: phone, address, cart and discount icons in the existing library.
- `src/app/(frontend)/styles.css`: selected navigation surface and safe-area content padding.
- `tests/bill-details.test.tsx`: bill data/structure, action callbacks, cancellation safeguards, PDF/share fallback and all five navigation destinations.
- `package.json`: reusable `test:bill-details` script.
- `docs/BILL_DETAILS_UI.md`: this audit/report.

No API route, database/schema, financial calculation, PDF generator or WhatsApp-delivery implementation was changed in this task. Prior uncommitted PDF and Voice-control work is preserved.

## Verification results

195 Node cases passed: memory/state/recovery/PDF/validation suites 84, UI/navigation/origin suites 44, RTC toolkit/lifecycle 3, structured command understanding 1, and disposable SQL/provider/HTTP/Agora suites 63. The new bill-details suite has five cases, including direct invocation of download/share/cancel with browser API mocks; UI callback checks do not claim physical-device interaction. Authenticated HTTP contains 96 acceptance checks and Agora 97 assertions within the case counts. Provider/WhatsApp requests were mocked; no real messages were sent. The disposable database was removed and nondeterministic generated benchmark reports restored. No application business records were mutated.

Commands: `pnpm typecheck`; grouped Node/tsx test commands for every existing suite plus `tests/bill-details.test.tsx`; `pnpm test:disposable`; `pnpm test:voice-transcripts`; `pnpm test:voice-command-understanding`; `pnpm build`; changed-file Oxfmt and `git diff --check`. Production route output keeps `/`, `/superadmin`, `/voice-test` static. No new routes were added.

Browser inventory returned `browser access host is unavailable`; no browser/mobile screenshot comparison was performed. Requested widths 320/360/375/390/430px, tablet/desktop, keyboard scrolling and real share-sheet behavior remain manual checks. Structural assertions and responsive classes are not visual verification. `figma make verify-deploy` returned `figma: command not found`; production/public visual delivery stays pending. No commit, push or publish was performed.

Manual follow-up: open a saved bill from Bills, verify the back/settings controls and selected Bills footer, then navigate all five sections while a voice session is active. Check long Hindi names, multiple items, partial balances and all four actions, including cancellation dismissal and WhatsApp review dismissal. Confirm final action buttons scroll clear of navigation and device safe areas at every requested width.
