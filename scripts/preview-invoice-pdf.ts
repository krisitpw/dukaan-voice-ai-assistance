// Synthetic preview only: no database, provider or application environment access.
import { mkdir, writeFile } from 'node:fs/promises'
import { invoicePDF } from '../src/lib/invoice-pdf'
import { invoiceBill, invoiceShop } from '../tests/invoice-pdf-fixtures'
await mkdir('output/pdf', { recursive: true })
await mkdir('tmp/pdfs', { recursive: true })
await writeFile('output/pdf/dukaan-invoice-preview.pdf', await invoicePDF(invoiceBill, invoiceShop))
await writeFile(
  'tmp/pdfs/dukaan-invoice-multipage.pdf',
  await invoicePDF(
    {
      ...invoiceBill,
      items: Array.from({ length: 80 }, (_, i) => ({
        ...invoiceBill.items[0],
        name: `${i + 1}. Premium बासमती rice - long bilingual product description for family grocery pack`,
        quantity: 1.25,
        unit: 'kg',
        unitPrice: 90,
        total: 112.5,
      })),
      subtotal: 9000,
      discount: 250,
      total: 8750,
      balanceDue: 3275.5,
      paymentStatus: 'partial',
    },
    invoiceShop,
  ),
)
console.log('Generated synthetic single-page and multipage previews.')
