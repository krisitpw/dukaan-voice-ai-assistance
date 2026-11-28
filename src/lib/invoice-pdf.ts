import 'server-only'
import 'regenerator-runtime/runtime.js'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { PDFDocument, rgb, type PDFFont, type PDFPage, type RGB } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import {
  pushGraphicsState,
  popGraphicsState,
  setTextRenderingMode,
  TextRenderingMode,
  setLineWidth,
  setStrokingRgbColor,
} from 'pdf-lib'
import type { Bill, Shop } from '@/payload-types'

const A4 = { width: 595.28, height: 841.89, margin: 26, bottom: 66 }
const C = {
  green: rgb(0.035, 0.49, 0.19),
  brand: rgb(0.09, 0.68, 0.18),
  mint: rgb(0.89, 0.97, 0.92),
  ink: rgb(0.06, 0.07, 0.065),
  muted: rgb(0.3, 0.34, 0.31),
  border: rgb(0.52, 0.55, 0.53),
  header: rgb(0.975, 0.98, 0.976),
}
let fontBytes: Promise<Buffer> | undefined
const clean = (value: unknown) =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
const currency = (value: number | null | undefined) =>
  value == null
    ? 'Not available'
    : `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** Grapheme wrapping preserves Hindi clusters, including words longer than a column. */
export function wrapInvoiceText(
  value: string,
  width: number,
  size: number,
  font: Pick<PDFFont, 'widthOfTextAtSize'>,
) {
  const lines: string[] = []
  for (const paragraph of clean(value).split('\n')) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next
        continue
      }
      if (line) lines.push(line)
      line = ''
      for (const part of new Intl.Segmenter('hi', { granularity: 'grapheme' }).segment(word)) {
        if (line && font.widthOfTextAtSize(line + part.segment, size) > width) {
          lines.push(line)
          line = ''
        }
        line += part.segment
      }
    }
    lines.push(line)
  }
  return lines.length ? lines : ['']
}

function rounded(
  page: PDFPage,
  x: number,
  top: number,
  w: number,
  h: number,
  radius: number,
  color: RGB,
) {
  const r = radius
  page.drawSvgPath(
    `M${r} 0 H${w - r} Q${w} 0 ${w} ${r} V${h - r} Q${w} ${h} ${w - r} ${h} H${r} Q0 ${h} 0 ${h - r} V${r} Q0 0 ${r} 0 Z`,
    { x, y: top, color },
  )
}

type InvoiceIcon = 'store' | 'user' | 'phone' | 'gst' | 'calendar' | 'payment' | 'invoice'
function icon(
  page: PDFPage,
  kind: InvoiceIcon,
  x: number,
  top: number,
  size = 12,
  color = C.green,
) {
  const line = (a: number, b: number, c: number, d: number) =>
    page.drawLine({
      start: { x: x + (a * size) / 24, y: top - (b * size) / 24 },
      end: { x: x + (c * size) / 24, y: top - (d * size) / 24 },
      color,
      thickness: size / 10,
    })
  const rect = (a: number, b: number, w: number, h: number) =>
    page.drawRectangle({
      x: x + (a * size) / 24,
      y: top - ((b + h) * size) / 24,
      width: (w * size) / 24,
      height: (h * size) / 24,
      borderColor: color,
      borderWidth: size / 10,
    })
  if (kind === 'store') {
    line(3, 9, 6, 3)
    line(6, 3, 18, 3)
    line(18, 3, 21, 9)
    line(3, 9, 21, 9)
    rect(5, 10, 14, 11)
    rect(10, 15, 4, 6)
    for (const a of [5, 10, 15]) line(a, 9, a, 12)
  } else if (kind === 'user') {
    page.drawCircle({ x: x + size / 2, y: top - size * 0.27, size: size * 0.2, color })
    page.drawEllipse({
      x: x + size / 2,
      y: top - size * 0.78,
      xScale: size * 0.35,
      yScale: size * 0.22,
      color,
    })
  } else if (kind === 'phone') {
    line(6, 3, 3, 7)
    line(3, 7, 8, 16)
    line(8, 16, 17, 21)
    line(17, 21, 21, 17)
    line(21, 17, 16, 13)
    line(16, 13, 13, 16)
    line(13, 16, 8, 11)
    line(8, 11, 10, 8)
    line(10, 8, 6, 3)
  } else if (kind === 'gst') {
    page.drawCircle({
      x: x + size / 2,
      y: top - size / 2,
      size: size * 0.37,
      borderColor: color,
      borderWidth: size / 10,
    })
    line(7, 12, 17, 12)
    line(12, 7, 12, 17)
  } else if (kind === 'calendar' || kind === 'invoice') {
    rect(4, 5, 16, 17)
    line(8, 2, 8, 8)
    line(16, 2, 16, 8)
    line(4, 10, 20, 10)
    line(8, 14, 16, 14)
    line(8, 18, 16, 18)
  } else {
    rect(2, 5, 20, 14)
    line(2, 10, 22, 10)
    line(15, 15, 18, 15)
  }
}

function watermark(page: PDFPage) {
  page.drawEllipse({ x: 520, y: 738, xScale: 73, yScale: 77, color: C.mint, opacity: 0.45 })
  page.drawEllipse({ x: 548, y: 765, xScale: 68, yScale: 56, color: rgb(1, 1, 1), opacity: 0.7 })
  const stroke = rgb(0.68, 0.91, 0.76)
  const line = (a: number, b: number, c: number, d: number) =>
    page.drawLine({
      start: { x: a, y: b },
      end: { x: c, y: d },
      color: stroke,
      thickness: 5,
      opacity: 0.45,
    })
  line(492, 700, 504, 696)
  line(504, 696, 515, 657)
  line(511, 684, 557, 684)
  line(557, 684, 550, 660)
  line(550, 660, 515, 660)
  for (const x of [522, 538]) line(x, 681, x + 2, 662)
  line(516, 672, 552, 672)
  for (const x of [522, 547])
    page.drawCircle({ x, y: 647, size: 5, borderColor: stroke, borderWidth: 3, opacity: 0.45 })
}

/** Shared by download, Web Share and reviewed WhatsApp delivery. No bill/payment writes. */
export async function invoicePDF(bill: Bill, shop: Shop) {
  const pdf = await PDFDocument.create()
  fontBytes ||= readFile(path.join(process.cwd(), 'public/fonts/NotoSansDevanagari.ttf'))
  const bytes = await fontBytes
  // Default-instance subsetting preserves Hindi outlines. fontkit variation subsetting
  // corrupts some Latin outlines; a light fill-and-stroke emphasis avoids that path.
  pdf.registerFontkit(fontkit)
  const regular = await pdf.embedFont(bytes, { subset: true })
  const bold = await pdf.embedFont(bytes, { subset: true })
  const right = A4.width - A4.margin,
    width = right - A4.margin
  let page: PDFPage,
    y = 0
  const draw = (
    value: string,
    x: number,
    baseline: number,
    size = 10,
    font = regular,
    color = C.ink,
  ) => {
    if (font === bold)
      page.pushOperators(
        pushGraphicsState(),
        setLineWidth(0.22),
        setStrokingRgbColor(color.red, color.green, color.blue),
        setTextRenderingMode(TextRenderingMode.FillAndOutline),
      )
    page.drawText(clean(value), { x, y: baseline, size, font, color })
    if (font === bold) page.pushOperators(popGraphicsState())
  }
  const fitted = (
    value: string,
    x: number,
    baseline: number,
    maxWidth: number,
    size = 10,
    font = regular,
    align: 'left' | 'right' = 'left',
  ) => {
    const measured = font.widthOfTextAtSize(clean(value), size)
    const scaled = measured > maxWidth ? (size * maxWidth) / measured : size
    draw(
      value,
      align === 'right' ? x + maxWidth - font.widthOfTextAtSize(clean(value), scaled) : x,
      baseline,
      scaled,
      font,
    )
  }
  const newPage = (continued = false) => {
    page = pdf.addPage([A4.width, A4.height])
    page.drawRectangle({
      x: 0.6,
      y: 0.6,
      width: A4.width - 1.2,
      height: A4.height - 1.2,
      borderColor: rgb(0.75, 0.77, 0.75),
      borderWidth: 0.5,
    })
    if (continued) {
      fitted(`Invoice #${bill.invoiceNumber} - continued`, A4.margin, 800, width, 11, bold)
      y = 775
    }
  }
  newPage()
  watermark(page!)
  rounded(page!, 26, 813, 45, 45, 12, C.brand)
  icon(page!, 'store', 35, 804, 27, rgb(1, 1, 1))
  draw('Dukaan AI', 84, 786, 25, bold)
  draw('Smart Shop. Smart Business.', 85, 767, 10, regular, C.green)
  rounded(page!, 357, 806, right - 357, 32, 16, C.mint)
  icon(page!, 'invoice', 370, 798, 16)
  fitted(`Invoice #${bill.invoiceNumber}`, 394, 785, right - 404, 11, bold)

  let leftY = 722,
    rightY = 722
  const info = (
    side: 'left' | 'right',
    kind: InvoiceIcon,
    value: string,
    size = 10,
    strong = false,
  ) => {
    const x = side === 'left' ? 26 : 292,
      available = side === 'left' ? 218 : right - 312
    let at = side === 'left' ? leftY : rightY
    icon(page!, kind, x, at + 11, 13)
    for (const line of wrapInvoiceText(value, available, size, strong ? bold : regular)) {
      draw(line, x + 20, at, size, strong ? bold : regular)
      at -= size * 1.5
    }
    at -= 7
    if (side === 'left') leftY = at
    else rightY = at
  }
  info('left', 'user', shop.name, 13, true)
  if (shop.address) info('left', 'store', shop.address)
  if (shop.phone) info('left', 'phone', shop.phone)
  if (shop.gstin) info('left', 'gst', `GSTIN: ${shop.gstin}`)
  const date = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(new Date(bill.createdAt))
  info('right', 'calendar', `Date: ${date} IST`, 9)
  const customer = typeof bill.customer === 'object' && bill.customer ? bill.customer : null
  info('right', 'user', `Customer: ${customer?.name || bill.customerName || 'Walk-in customer'}`)
  if (customer?.phone) info('right', 'phone', customer.phone, 9)
  if (customer?.address) info('right', 'store', customer.address, 9)
  info('right', 'payment', `Payment: ${bill.paymentMethod} · ${bill.paymentStatus}`, 9)
  const infoBottom = Math.min(leftY, rightY) + 5
  page!.drawLine({
    start: { x: 277, y: 737 },
    end: { x: 277, y: infoBottom },
    color: C.border,
    thickness: 0.5,
  })
  y = Math.min(584, infoBottom - 32)

  const columns = [
    { x: 26, width: 263, label: 'Item', align: 'left' as const },
    { x: 289, width: 86, label: 'Quantity', align: 'right' as const },
    { x: 375, width: 90, label: 'Rate', align: 'right' as const },
    { x: 465, width: right - 465, label: 'Amount', align: 'right' as const },
  ]
  const heading = () => {
    page!.drawRectangle({
      x: 26,
      y: y - 30,
      width,
      height: 30,
      color: C.header,
      borderColor: C.border,
      borderWidth: 0.6,
    })
    for (const column of columns)
      fitted(column.label, column.x + 11, y - 20, column.width - 22, 12, bold, column.align)
    y -= 30
  }
  if (y < 180) {
    newPage(true)
  }
  heading()
  for (const [itemIndex, item] of bill.items.entries()) {
    // Use persisted line totals; never change financial calculations in a visual renderer.
    const values = [
      item.name,
      `${item.quantity} ${item.unit}`,
      currency(item.unitPrice),
      currency(item.total),
    ]
    const cells = columns.map((column, index) => ({
      ...column,
      lines: wrapInvoiceText(values[index], column.width - 22, 11, regular),
    }))
    let offset = 0
    const lineCount = Math.max(...cells.map((cell) => cell.lines.length))
    // Keep the final ordinary row with the totals instead of a nearly empty totals page.
    const finalBlock = Math.max(32, lineCount * 16 + 16) + 132
    if (itemIndex === bill.items.length - 1 && finalBlock <= 679 && y - finalBlock < A4.bottom) {
      newPage(true)
      heading()
    }
    while (offset < lineCount) {
      const remaining = lineCount - offset
      const rowHeight = Math.max(32, remaining * 16 + 16)
      if (y - rowHeight < A4.bottom && y < 740) {
        newPage(true)
        heading()
      }
      const count = Math.min(remaining, Math.max(1, Math.floor((y - A4.bottom - 16) / 16)))
      const h = Math.max(32, count * 16 + 16)
      page!.drawRectangle({
        x: 26,
        y: y - h,
        width,
        height: h,
        borderColor: C.border,
        borderWidth: 0.6,
      })
      for (const cell of cells)
        cell.lines
          .slice(offset, offset + count)
          .forEach((line, index) =>
            fitted(
              line,
              cell.x + 11,
              y - 21 - index * 16,
              cell.width - 22,
              11,
              regular,
              cell.align,
            ),
          )
      y -= h
      offset += count
      if (offset < lineCount) {
        newPage(true)
        heading()
      }
    }
  }
  if (y - 132 < A4.bottom) {
    newPage(true)
  }
  y -= 18
  const totalsX = 345,
    totalsWidth = right - totalsX,
    totalsHeight = 112
  page!.drawRectangle({
    x: totalsX,
    y: y - totalsHeight,
    width: totalsWidth,
    height: totalsHeight,
    borderColor: C.border,
    borderWidth: 0.6,
  })
  const totals = [
    ['Subtotal:', currency(bill.subtotal)],
    ['Discount:', currency(bill.discount)],
    ['Total:', currency(bill.total)],
    ['Balance Due:', currency(bill.balanceDue)],
  ]
  totals.forEach(([label, value], index) => {
    const top = y - index * 28,
      strong = index === 2
    if (strong)
      page!.drawRectangle({
        x: totalsX + 0.5,
        y: top - 28,
        width: totalsWidth - 1,
        height: 28,
        color: C.header,
      })
    if (index >= 2)
      page!.drawLine({
        start: { x: totalsX, y: top },
        end: { x: right, y: top },
        color: C.border,
        thickness: 0.5,
      })
    draw(label, totalsX + 12, top - 19, strong ? 13 : 11, strong ? bold : regular)
    fitted(
      value,
      totalsX + 106,
      top - 19,
      totalsWidth - 118,
      strong ? 13 : 11,
      strong ? bold : regular,
      'right',
    )
  })
  draw('Thank you for shopping with us.', 26, 40, 11)
  const pages = pdf.getPages()
  pages.forEach((current, index) =>
    current.drawText(`${index + 1} / ${pages.length}`, {
      x: right - 32,
      y: 21,
      size: 8,
      font: regular,
      color: C.muted,
    }),
  )
  pdf.setTitle(`Invoice ${bill.invoiceNumber}`)
  pdf.setAuthor('Dukaan AI')
  pdf.setSubject('Retail invoice')
  return pdf.save()
}
