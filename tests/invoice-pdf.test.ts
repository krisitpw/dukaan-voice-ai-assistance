// No DB or provider calls: inspect the actual generated PDF's Unicode maps and drawing operators.
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import fontkit from '@pdf-lib/fontkit'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { invoicePDF, wrapInvoiceText } from '../src/lib/invoice-pdf'
import type { Customer } from '../src/payload-types'
import { invoiceBill, invoiceShop } from './invoice-pdf-fixtures'

async function inspect(bytes: Uint8Array) {
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
  const doc = await PDFDocument.load(bytes)
  const face = fontkit.create(await readFile('public/fonts/NotoSansDevanagari.ttf'))
  const pages = doc.getPages().map((page) => {
    assert(Math.abs(page.getWidth() - 595.28) < 0.01)
    assert(Math.abs(page.getHeight() - 841.89) < 0.01)
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict)
    const maps = new Map<string, Map<string, string>>()
    for (const [key, ref] of fonts.entries()) {
      const font = doc.context.lookup(ref, PDFDict)
      const stream = font.lookup(PDFName.of('ToUnicode'))
      assert(stream instanceof PDFRawStream)
      const cmap = Buffer.from(decodePDFRawStream(stream).decode()).toString()
      const map = new Map<string, string>()
      for (const match of cmap.matchAll(/<([\da-f]{4})>\s*<([\da-f]+)>/gi))
        map.set(match[1].toUpperCase(), Buffer.from(match[2], 'hex').swap16().toString('utf16le'))
      maps.set(key.toString(), map)
    }
    const contents = page.node.Contents()!
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
    const operators = streams
      .map((ref) =>
        Buffer.from(
          decodePDFRawStream(doc.context.lookup(ref) as PDFRawStream).decode(),
        ).toString(),
      )
      .join('\n')
    const texts: { text: string; x: number; y: number; size: number }[] = []
    for (const block of operators.matchAll(/BT\s([\s\S]*?)ET/g)) {
      const font = /\/(\S+)\s+([\d.]+)\s+Tf/.exec(block[1])!
      const pos = /1 0 0 1 ([\d.-]+) ([\d.-]+) Tm/.exec(block[1])!
      const hex = /<([\da-f]+)>\s*Tj/i.exec(block[1])?.[1] || ''
      const map = maps.get('/' + font[1])!
      const text = (hex.match(/.{4}/g) || [])
        .map((code) => map.get(code.toUpperCase()) || '')
        .join('')
      const x = Number(pos[1]),
        y = Number(pos[2]),
        size = Number(font[2])
      assert(x >= 26 && x < 570, `Text x outside margins: ${x}`)
      assert(y >= 20 && y <= 813, `Text y outside margins: ${y}`)
      const advance =
        (face.layout(text).positions.reduce((sum, position) => sum + position.xAdvance, 0) * size) /
        face.unitsPerEm
      assert(x + advance <= 569.6, `Text extends beyond right margin: ${text}`)
      texts.push({ text, x, y, size })
    }
    return texts
  })
  return {
    doc,
    pages,
    text: pages
      .flat()
      .map((entry) => entry.text)
      .join('\n'),
  }
}
test('reference invoice contains brand, real shop/bill metadata, Hindi, quantities and persisted amounts', async () => {
  const result = await inspect(await invoicePDF(invoiceBill, invoiceShop))
  assert.equal(result.pages.length, 1)
  for (const text of [
    'Dukaan AI',
    'Smart Shop. Smart Business.',
    'Invoice #DKN-000008',
    'Sample Kirana Store',
    'Maruti Kunj, Gurugram',
    '+91 90000 00001',
    'GSTIN: 27AAAAA0000A1Z5',
    '25/11/2026',
    '10:34:25 pm IST',
    'Customer: Walk-in customer',
    'Payment: cash · due',
    '5 kg',
    '₹90.00',
    '₹450.00',
    '₹0.00',
    'Thank you for shopping with us.',
  ])
    assert(result.text.includes(text), text)
  assert.match(result.text, /बासमती/)
  assert.equal(result.pages[0].filter((entry) => entry.text === 'Total:').length, 1)
  const total = result.pages[0].find((entry) => entry.text === 'Total:')!
  assert(total.x > 300)
  const item = result.pages[0].find((entry) => entry.text.includes('बासमती'))!
  assert(total.y < item.y)
})
test('partial payment uses stored balance without deriving it from status or total', async () => {
  const result = await inspect(
    await invoicePDF(
      {
        ...invoiceBill,
        paymentStatus: 'partial',
        balanceDue: 123.45,
        discount: 12.34,
        total: 437.66,
      },
      invoiceShop,
    ),
  )
  assert.match(result.text, /₹123.45/)
  assert.match(result.text, /₹437.66/)
  assert.match(result.text, /₹12.34/)
  assert.match(result.text, /partial/)
  const missing = await inspect(
    await invoicePDF(
      { ...invoiceBill, balanceDue: null },
      { ...invoiceShop, address: null, gstin: null },
    ),
  )
  assert.match(missing.text, /Not available/)
  assert.doesNotMatch(missing.text, /undefined|null|GSTIN:/)
})
test('long bilingual rows wrap, large invoices repeat headings, totals and footer stay together', async () => {
  const items = Array.from({ length: 90 }, (_, i) => ({
    ...invoiceBill.items[0],
    name: `${i + 1}. Premium बासमती rice family grocery pack with long English description`,
    quantity: 1.25,
    total: 112.5,
  }))
  const result = await inspect(
    await invoicePDF(
      { ...invoiceBill, items, subtotal: 10125, total: 10000, discount: 125, balanceDue: 3275.5 },
      invoiceShop,
    ),
  )
  assert(result.pages.length > 2)
  for (let i = 1; i < result.pages.length; i++) {
    const text = result.pages[i].map((entry) => entry.text).join('\n')
    assert.match(text, /Invoice #DKN-000008 - continued/)
    if (!text.includes('Subtotal:'))
      for (const label of ['Item', 'Quantity', 'Rate', 'Amount']) assert(text.includes(label))
  }
  const final = result.pages.at(-1)!
  for (const label of [
    'Subtotal:',
    'Discount:',
    'Total:',
    'Balance Due:',
    'Thank you for shopping with us.',
    '₹3,275.50',
  ])
    assert(
      final.some((entry) => entry.text.includes(label)),
      label,
    )
  assert.equal(result.text.split('Thank you for shopping with us.').length - 1, 1)
  assert.match(result.text, /90\./)
  assert.match(result.text, /1.25 kg/)
})
test('unbroken mixed-script names split on graphemes and stay inside measured column widths', () => {
  const font = { widthOfTextAtSize: (value: string, size: number) => [...value].length * size }
  const text = 'अक्षर'.repeat(40) + 'English'.repeat(20)
  const lines = wrapInvoiceText(text, 100, 5, font)
  assert(lines.length > 3)
  for (const line of lines) assert(font.widthOfTextAtSize(line, 5) <= 100)
  assert.equal(lines.join(''), text)
})

test('populated customer and maximum-length shop details wrap without inventing branding or tax amounts', async () => {
  const result = await inspect(
    await invoicePDF(
      {
        ...invoiceBill,
        customer: {
          id: 'customer',
          name: 'ग्राहक Customer',
          phone: '+919000000002',
          address: 'Long address '.repeat(35),
        } as Customer,
      },
      {
        ...invoiceShop,
        name: 'A long neighbourhood grocery and household supplies shop '.repeat(3).slice(0, 160),
        address: 'Local market address '.repeat(23).slice(0, 500),
      },
    ),
  )
  assert.match(result.text, /Customer:/)
  assert.match(result.text, /9000000002/)
  assert.doesNotMatch(result.text, /Tax amount|GST amount/)
})
