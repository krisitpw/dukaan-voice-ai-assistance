'use client'
import type { Bill } from '@/payload-types'
import { download, shopAPI } from './client'
type Invoice = Pick<Bill, 'id' | 'invoiceNumber'>
export const downloadInvoice = (bill: Invoice) =>
  download(`/app-api/invoices/${bill.id}/pdf`, `${bill.invoiceNumber}.pdf`)
export async function shareInvoice(bill: Invoice) {
  const response = await fetch(`/app-api/invoices/${bill.id}/pdf`)
  if (!response.ok) throw new Error('Unable to load the invoice.')
  const file = new File([await response.blob()], `${bill.invoiceNumber}.pdf`, {
    type: 'application/pdf',
  })
  if (navigator.canShare?.({ files: [file] }))
    await navigator.share({ files: [file], title: bill.invoiceNumber })
  else await downloadInvoice(bill)
}
export async function cancelInvoice(bill: Invoice) {
  if (
    !confirm(
      'Cancel this bill and return its catalog items to stock? Existing payments remain in the audit history.',
    )
  )
    return false
  await shopAPI(`/app-api/data/bills/${bill.id}`, { paymentStatus: 'cancelled' }, 'PATCH')
  return true
}
