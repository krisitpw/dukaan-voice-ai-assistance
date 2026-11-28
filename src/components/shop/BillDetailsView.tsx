'use client'
import type { Bill, Shop } from '@/payload-types'
import { Icon, type IconName } from './ShopIcon'

export type InvoiceAction = 'download' | 'share' | 'cancel'
const amount = (value: number | null | undefined) =>
  value == null
    ? 'Not available'
    : `₹${Number(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const card =
  'min-w-0 overflow-hidden rounded-[22px] border border-[#e1e8e3] bg-white shadow-[0_2px_8px_rgba(8,124,56,0.025)]'
const labels = { paid: 'Paid', partial: 'Partially paid', due: 'Due', cancelled: 'Cancelled' }
function Info({
  icon,
  label,
  children,
}: {
  icon: IconName
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-[#087c38]">
        <Icon name={icon} size={25} />
      </span>
      <div className="min-w-0 break-words [overflow-wrap:anywhere]">
        <p className="text-xs font-medium text-[#46534b]">{label}</p>
        <div className="mt-1 text-sm font-bold leading-snug text-[#17291e] sm:text-base">
          {children}
        </div>
      </div>
    </div>
  )
}
export function BillDetailsView({
  bill,
  shop,
  pending,
  onWhatsApp,
  onDownload,
  onShare,
  onCancel,
}: {
  bill: Bill
  shop: Shop | null
  pending: InvoiceAction | null
  onWhatsApp: () => void
  onDownload: () => void
  onShare: () => void
  onCancel: () => void
}) {
  const customer = typeof bill.customer === 'object' && bill.customer ? bill.customer : null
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
  const status = labels[bill.paymentStatus]
  const buttonBase =
    'flex min-h-14 min-w-0 items-center justify-center gap-2 rounded-[18px] border px-3 py-3 text-center text-sm font-bold leading-snug transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087c38] disabled:cursor-wait disabled:opacity-50 sm:text-base'
  return (
    <div className="space-y-4" aria-label="Bill details">
      <article className={card} aria-label="Store and invoice information">
        <div className="relative isolate flex min-w-0 gap-3 overflow-hidden border-b border-[#e1e8e3] bg-gradient-to-br from-white via-white to-[#e8f8ee] p-4 sm:gap-4 sm:p-5">
          <span
            className="absolute -right-1 bottom-0 -z-10 text-green-300 opacity-35"
            aria-hidden="true"
          >
            <Icon name="store" size={115} />
          </span>
          <span className="grid size-16 shrink-0 place-items-center rounded-[19px] bg-gradient-to-br from-[#16a34a] to-[#087c38] text-white shadow-md sm:size-20">
            <Icon name="store" size={42} />
          </span>
          <div className="min-w-0 pr-5 [overflow-wrap:anywhere]">
            <h2 className="text-lg font-extrabold leading-tight text-[#101b14] sm:text-2xl">
              {shop?.name || 'Shop invoice'}
            </h2>
            {shop?.address && (
              <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[#46534b]">
                {shop.address}
              </p>
            )}
            {shop?.gstin && (
              <p className="mt-1 text-xs text-[#46534b] sm:text-sm">GSTIN: {shop.gstin}</p>
            )}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="grid min-w-0 grid-cols-1 gap-4 min-[360px]:grid-cols-2 sm:grid-cols-[1fr_1.5fr_auto]">
            <Info icon="bill" label="Invoice No.">
              {bill.invoiceNumber}
            </Info>
            <Info icon="calendar" label="Date & Time">
              <time dateTime={bill.createdAt}>
                {date} <span className="text-xs font-medium">IST</span>
              </time>
            </Info>
            <span
              role="status"
              aria-label={`Payment status: ${status}`}
              className={`justify-self-start rounded-full px-4 py-2 text-sm font-extrabold min-[360px]:col-span-2 sm:col-span-1 sm:self-center ${bill.paymentStatus === 'due' ? 'bg-[#fff0bf] text-[#854407]' : bill.paymentStatus === 'cancelled' ? 'bg-red-50 text-red-700' : bill.paymentStatus === 'partial' ? 'bg-amber-50 text-amber-800' : 'bg-green-50 text-[#087c38]'}`}
            >
              {status}
            </span>
          </div>
          <div className="mt-4 grid min-w-0 gap-4 rounded-[18px] bg-[#e8f8ee] p-4 min-[360px]:grid-cols-2">
            <Info icon="user" label="Customer">
              {customer?.name || bill.customerName || 'Walk-in customer'}
            </Info>
            {customer?.phone && (
              <Info icon="phone" label="Phone">
                {customer.phone}
              </Info>
            )}
            {customer?.address && (
              <div className="min-[360px]:col-span-2">
                <Info icon="location" label="Customer address">
                  {customer.address}
                </Info>
              </div>
            )}
          </div>
        </div>
      </article>
      <section className={card} aria-label="Invoice items">
        <h2 className="flex items-center gap-3 bg-[#e0f4e7] px-4 py-3 text-lg font-extrabold text-[#102b19]">
          <Icon name="cart" size={26} />
          Items ({bill.items.length})
        </h2>
        <ul className="divide-y divide-[#e1e8e3] px-4">
          {bill.items.map((item, index) => (
            <li key={item.id || index} className="flex min-w-0 items-center gap-3 py-4">
              <span
                className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#f0f5f1] text-[#087c38]"
                aria-hidden="true"
              >
                <Icon name="box" size={28} />
              </span>
              <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <h3 className="text-base font-bold leading-snug text-[#17291e]">{item.name}</h3>
                <p className="mt-1 text-sm text-[#526158]">
                  {item.quantity} {item.unit} × {amount(item.unitPrice)}
                </p>
              </div>
              <strong className="max-w-[38%] text-right text-sm tabular-nums text-[#102b19] [overflow-wrap:anywhere] sm:text-base">
                {amount(item.total)}
              </strong>
            </li>
          ))}
        </ul>
      </section>
      <section className={`${card} space-y-2 p-3 sm:p-4`} aria-label="Invoice totals">
        {(
          [
            ['Subtotal', bill.subtotal, 'bill'],
            ['Discount', bill.discount, 'tag'],
            ['Total', bill.total, 'rupee'],
            ['Balance Due', bill.balanceDue, 'wallet'],
          ] as const
        ).map(([label, value, icon]) => (
          <div
            key={label}
            className={`flex min-w-0 items-center justify-between gap-3 rounded-[16px] px-3 py-3 ${label === 'Total' ? 'bg-[#e0f6e7] text-lg font-extrabold text-[#075a27]' : 'text-sm text-[#17291e]'}`}
          >
            <span
              className={`flex min-w-0 items-center gap-3 ${label === 'Balance Due' ? 'font-bold' : ''}`}
            >
              <span className="shrink-0 text-[#087c38]">
                <Icon name={icon} size={25} />
              </span>
              {label}
            </span>
            <strong
              className={`max-w-[55%] text-right tabular-nums [overflow-wrap:anywhere] ${label === 'Balance Due' ? 'rounded-xl bg-[#e4faec] px-3 py-2 text-lg text-[#087c38]' : ''}`}
            >
              {amount(value)}
            </strong>
          </div>
        ))}
      </section>
      <div
        className="grid min-w-0 grid-cols-1 gap-3 pt-1 min-[360px]:grid-cols-2"
        aria-label="Invoice actions"
      >
        <button
          type="button"
          className={`${buttonBase} border-[#078c30] bg-gradient-to-br from-[#087c38] to-[#07652e] text-white`}
          onClick={onWhatsApp}
          disabled={pending !== null}
          aria-label="Auto WhatsApp Invoice"
        >
          <span className="shrink-0">
            <Icon name="whatsapp" size={25} />
          </span>
          Auto WhatsApp Invoice
        </button>
        <button
          type="button"
          className={`${buttonBase} border-[#078c30] bg-gradient-to-br from-[#087c38] to-[#07652e] text-white`}
          onClick={onDownload}
          disabled={pending !== null}
        >
          <span className="shrink-0">
            <Icon name="download" size={25} />
          </span>
          {pending === 'download' ? 'Downloading…' : 'Download PDF'}
        </button>
        <button
          type="button"
          className={`${buttonBase} border-[#e1e8e3] bg-white text-[#17291e] shadow-sm`}
          onClick={onShare}
          disabled={pending !== null}
        >
          <span className="shrink-0">
            <Icon name="share" size={25} />
          </span>
          {pending === 'share' ? 'Preparing…' : 'Share Invoice'}
        </button>
        <button
          type="button"
          className={`${buttonBase} border-red-200 bg-[#fff0f0] text-[#c71919]`}
          onClick={onCancel}
          disabled={pending !== null || bill.paymentStatus === 'cancelled'}
        >
          <span className="shrink-0">
            <Icon name="trash" size={25} />
          </span>
          {bill.paymentStatus === 'cancelled'
            ? 'Bill Cancelled'
            : pending === 'cancel'
              ? 'Cancelling…'
              : 'Cancel Bill'}
        </button>
      </div>
      <p className="text-center text-xs leading-relaxed text-[#64736a]" aria-live="polite">
        {pending ? 'Please wait…' : 'WhatsApp delivery is reviewed before sending.'}
      </p>
    </div>
  )
}
