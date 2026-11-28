# Invoice PDF redesign

## Audit and shared delivery path

The previous `invoicePDF` emitted a plain-text receipt using embedded Noto Sans Devanagari. Download PDF and Share invoice file both fetch `GET /app-api/invoices/[id]/pdf`; reviewed WhatsApp delivery calls the same generator before document upload. Only the generator needed a visual change. The route's authentication, tenant-scoped bill/shop reads, private/no-store cache headers, PDF content type and sanitized filename remain unchanged. Invoice persistence, stock, numbering, payments and WhatsApp consent/review/idempotency behavior are untouched.

## Data mapping

| Printed information         | Actual source / handling                                                                                                                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Store name                  | `shop.name`                                                                                                                                                                                                |
| Address / phone / GSTIN     | `shop.address`, `shop.phone`, `shop.gstin`; omit absent rows                                                                                                                                               |
| Shop logo                   | No logo field in the current Shop schema; local vector storefront icon                                                                                                                                     |
| Brand / tagline             | Dukaan AI / Smart Shop. Smart Business.                                                                                                                                                                    |
| Invoice number              | `bill.invoiceNumber`                                                                                                                                                                                       |
| Date/time                   | `bill.createdAt`, explicitly formatted in Asia/Kolkata with IST label                                                                                                                                      |
| Customer                    | Populated `bill.customer.name`, otherwise `bill.customerName`, otherwise established Walk-in customer fallback                                                                                             |
| Customer phone/address      | Populated `bill.customer.phone/address`, only when available                                                                                                                                               |
| Payment                     | `bill.paymentMethod` and `bill.paymentStatus` as descriptive strings                                                                                                                                       |
| Item / quantity / unit      | `bill.items[].name`, `.quantity`, `.unit`                                                                                                                                                                  |
| Rate / amount               | Persisted `.unitPrice` / `.total`, formatted in INR to two display decimals                                                                                                                                |
| Subtotal / discount / total | Persisted `bill.subtotal`, `.discount`, `.total`                                                                                                                                                           |
| Balance due                 | Persisted `bill.balanceDue`, including partial-payment balances; never derived from status                                                                                                                 |
| Amount paid                 | No separate public Bill field; not added to this reference layout. MySQL maintains private `initialPaid` plus allocated payments and persists the resulting balance. The renderer does not recalculate it. |
| Tax amount/rate             | No requested supported tax breakdown; GSTIN does not imply a tax calculation                                                                                                                               |
| Missing monetary data       | Explicit Not available; never fabricate a zero or paid amount                                                                                                                                              |

The actual runtime uses MySQLStore schemas, with generated Bill/Shop types. Payload schema/type files were inspected but not changed. The existing exact-decimal business calculation module is unchanged.

## Layout and typography

A4 portrait, thin perimeter/table borders, white background, local green vector storefront mark, subtle cart watermark and mint invoice badge. Store information and invoice/customer/payment details use two columns with a divider. The full-width item table has neutral headings, wrapped item names and right-aligned quantity/rate/amount columns. A bordered right-hand totals panel emphasizes Total. The final page has the thank-you footer; all pages have page numbering. Continuation pages identify the invoice and repeat table headings. Normal final rows stay with totals; unusually tall rows can be split at wrapped line boundaries.

Font bytes are cached and subset-embedded per document. Hindi wrapping uses grapheme segmentation. The bundled font supports Latin, Devanagari and the rupee symbol. An initial attempt to subset weight variations produced corrupted outlines under native PDFKit despite successful PDF creation. Visual QA caught this; the final renderer uses the working default font instance and a light fill-and-stroke treatment for emphasized headings. No new font, image, runtime dependency or external asset service was added. The bundled OFL license remains intact.

## Changed files

- `src/lib/invoice-pdf.ts`: shared renderer, text measurement, vector graphics and pagination.
- `tests/invoice-pdf.test.ts`: actual PDF signature, embedded Unicode text, positions, wrapping, financial values, optional fields, populated customers and pagination checks.
- `tests/invoice-pdf-fixtures.ts`: synthetic fixtures only.
- `tests/voice-http.test.ts`: authenticated download headers/signature, signed-out/cross-tenant rejection and mocked WhatsApp PDF attachment checks.
- `scripts/preview-invoice-pdf.ts`: reproducible synthetic single/multipage previews, with no database or provider access.
- `package.json`: `test:invoice-pdf` script.
- `.gitignore`: excludes synthetic preview/render output.
- `docs/INVOICE_PDF_REDESIGN.md`: this audit, mapping and validation report.

Previous uncommitted Voice bottom-control work was preserved. This task did not redesign the web invoice screen or alter delivery logic.

## Verification

- `pnpm test:invoice-pdf`: 5 passing PDF cases. Tests decode the PDF's actual embedded Unicode maps and text operators, verify A4 size and measured text bounds, and check persisted totals, partial balances, Hindi, long names, optional fields and repeated headings.
- `pnpm test:disposable`: 63 passing SQL/provider/HTTP/Agora cases (96 HTTP checks plus mocked upload assertions), run on a randomly named disposable database, including real PDF endpoint checks and mocked document upload. No production records or real WhatsApp messages are used.
- `pnpm typecheck`, `pnpm build`, changed-file Oxfmt and `git diff --check`.
- Generated the synthetic sample at `output/pdf/dukaan-invoice-preview.pdf` and an 80-item partial-payment invoice. Rendered using macOS PDFKit/AppKit because Poppler was unavailable. Inspected the single-page PNG and every page of the seven-page invoice after correcting the font issue. No clipped rows, broken Hindi, overlapping columns or corrupted outlines remained in those renders.

The reference image is landscape-shaped; its explicit brief requests A4 portrait. The PDF preserves the reference's visual arrangement adapted to that page size, rather than stretching the screenshot. Phone-specific share-sheet behavior and real WhatsApp delivery were not tested. No actual message was sent, no schema/data changes were made, and no publish/push was performed.
