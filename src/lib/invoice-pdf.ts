import 'server-only'
import 'regenerator-runtime/runtime.js'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, rgb, type PDFFont } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import type { Bill, Shop } from '@/payload-types'
let bytes: Promise<Buffer> | undefined
export async function invoicePDF(bill: Bill, shop: Shop) {
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  bytes ||= readFile(path.join(process.cwd(), 'public/fonts/NotoSansDevanagari.ttf'))
  const font = await pdf.embedFont(await bytes, { subset: true })
  let page = pdf.addPage([595, 842]),
    y = 792
  const wrap = (text: string, width: number, size: number) => {
    const lines: string[] = []
    for (const paragraph of text.split('\n')) {
      let line = ''
      for (const word of paragraph.split(/\s+/)) {
        if (font.widthOfTextAtSize(line + (line ? ' ' : '') + word, size) <= width) {
          line += (line ? ' ' : '') + word
          continue
        }
        if (line) lines.push(line)
        line = ''
        for (const part of new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(word)) {
          if (font.widthOfTextAtSize(line + part.segment, size) > width && line) {
            lines.push(line)
            line = ''
          }
          line += part.segment
        }
      }
      lines.push(line)
    }
    return lines
  }
  const ensure = (height: number) => {
    if (y - height < 55) {
      page = pdf.addPage([595, 842])
      y = 790
      page.drawText(`${bill.invoiceNumber} · continued`, { x: 46, y, size: 9, font })
      y -= 30
    }
  }
  const text = (value: string, size = 10, width = 503) => {
    for (const line of wrap(value, width, size)) {
      ensure(size * 1.6)
      page.drawText(line, { x: 46, y, size, font })
      y -= size * 1.6
    }
  }
  text(shop.name, 19)
  if (shop.address) text(shop.address, 9)
  if (shop.phone) text(`Phone: ${shop.phone}`, 9)
  if (shop.gstin) text(`GSTIN: ${shop.gstin}`, 9)
  y -= 12
  text(`Invoice: ${bill.invoiceNumber}`, 12)
  text(
    `Date: ${new Date(bill.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`,
    9,
  )
  text(
    `Customer: ${typeof bill.customer === 'object' && bill.customer ? bill.customer.name : bill.customerName || 'Walk-in customer'}`,
    10,
  )
  text(`Payment: ${bill.paymentMethod} · ${bill.paymentStatus}`, 9)
  y -= 12
  const headings = () => {
    ensure(35)
    for (const [value, x] of [
      ['Item', 46],
      ['Quantity', 300],
      ['Rate', 382],
      ['Amount', 470],
    ] as const)
      page.drawText(value, { x, y, size: 9, font })
    y -= 12
    page.drawLine({
      start: { x: 46, y },
      end: { x: 550, y },
      thickness: 0.5,
      color: rgb(0.8, 0.85, 0.82),
    })
    y -= 18
  }
  headings()
  for (const item of bill.items) {
    const columns = [
      { x: 46, width: 238, value: item.name },
      { x: 300, width: 72, value: `${item.quantity} ${item.unit}` },
      { x: 382, width: 80, value: Number(item.unitPrice).toFixed(2) },
      { x: 470, width: 80, value: Number(item.total || 0).toFixed(2) },
    ].map((column) => ({ ...column, lines: wrap(column.value, column.width, 9) }))
    const height = Math.max(...columns.map((column) => column.lines.length)) * 15 + 12
    if (y - height < 55) {
      ensure(height + 35)
      headings()
    }
    for (const column of columns)
      column.lines.forEach((line, index) =>
        page.drawText(line, { x: column.x, y: y - index * 15, size: 9, font }),
      )
    y -= height
  }
  ensure(130)
  y -= 8
  text(`Subtotal: Rs. ${Number(bill.subtotal || 0).toFixed(2)}`)
  text(`Discount: Rs. ${Number(bill.discount || 0).toFixed(2)}`)
  text(`Total: Rs. ${Number(bill.total || 0).toFixed(2)}`, 13)
  text(`Balance due: Rs. ${Number(bill.balanceDue || 0).toFixed(2)}`)
  y -= 12
  text('Thank you for shopping with us.', 10)
  return pdf.save()
}
