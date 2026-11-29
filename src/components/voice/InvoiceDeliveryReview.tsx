'use client'
import { useEffect, useRef, useState } from 'react'
import { shopAPI, Modal, ErrorBox, button, secondaryButton } from '../shop/client'
import { money } from '@/lib/shop-utils'
export default function InvoiceDeliveryReview({
  billId,
  onClose,
}: {
  billId: string
  onClose: () => void
}) {
  const [preview, setPreview] = useState<any>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const requestId = useRef<{ billId: string; id: string } | null>(null),
    currentBill = useRef(billId),
    alive = useRef(true),
    sending = useRef(false)
  currentBill.current = billId
  useEffect(() => {
    alive.current = true
    let current = true
    const controller = new AbortController()
    if (requestId.current?.billId !== billId)
      requestId.current = { billId, id: crypto.randomUUID() }
    setPreview(null)
    setError('')
    void shopAPI(
      '/app-api/whatsapp/invoice',
      { billId, requestId: requestId.current!.id },
      'POST',
      controller.signal,
    )
      .then((value) => {
        if (current) setPreview(value)
      })
      .catch((e) => {
        if (current && !controller.signal.aborted) setError(e.message)
      })
    return () => {
      alive.current = false
      current = false
      controller.abort()
    }
  }, [billId])
  async function refresh() {
    if (!preview) return
    try {
      const value = await shopAPI(`/app-api/whatsapp/invoice?id=${preview.deliveryId}`)
      if (alive.current && currentBill.current === billId)
        setPreview((old: any) => (old?.deliveryId === value.id ? { ...old, ...value } : old))
    } catch (e) {
      if (alive.current && currentBill.current === billId) setError((e as Error).message)
    }
  }
  async function send() {
    if (!preview || sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const value = await shopAPI(
        '/app-api/whatsapp/invoice',
        { deliveryId: preview.deliveryId, confirmation: 'send invoice' },
        'PUT',
      )
      if (alive.current && currentBill.current === billId)
        setPreview((old: any) => ({ ...old, ...value }))
    } catch (e) {
      if (alive.current && currentBill.current === billId) setError((e as Error).message)
    } finally {
      sending.current = false
      if (alive.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!['accepted', 'sent', 'sending'].includes(preview?.status)) return
    const timer = setInterval(() => void refresh(), 8000)
    return () => clearInterval(timer)
  }, [preview?.status, preview?.deliveryId])
  return (
    <Modal title="Review WhatsApp invoice" close={busy ? () => {} : onClose} closeDisabled={busy}>
      <div className="space-y-4">
        <ErrorBox error={error} />
        {!preview && !error && <p role="status">Checking saved invoice and recipient consent…</p>}
        {preview && (
          <>
            <p>
              {preview.invoiceNumber} · {money(Number(preview.total))}
            </p>
            <p>
              {preview.customerName} · {preview.recipient}
            </p>
            <p className="text-sm">{preview.message}</p>
            <p role="status" className="text-sm">
              Status: {preview.status}
            </p>
            {preview.errorCode && (
              <p role="alert" className="text-sm text-red-700">
                Delivery error: {preview.errorCode}
              </p>
            )}
            <p className="text-xs text-slate-500">
              A private PDF is uploaded directly to Meta. Accepted is not delivered. Meta may
              require an open customer-service window or approved template.
            </p>
            {preview.status === 'draft' ? (
              <button className={button} disabled={busy} onClick={() => void send()}>
                Confirm and send invoice
              </button>
            ) : (
              <button className={secondaryButton} disabled={busy} onClick={() => void refresh()}>
                Check delivery status
              </button>
            )}
          </>
        )}
        <button className={secondaryButton} disabled={busy} onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  )
}
