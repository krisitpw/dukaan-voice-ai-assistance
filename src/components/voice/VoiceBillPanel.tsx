'use client'

import type { Draft } from '@/lib/voice/repository'
import type { BillDraftItem, BillEditorValues } from '../shop/InvoiceModules'
import { BillEditor, calculateBillTotals } from '../shop/InvoiceModules'
import { Icon } from '../shop/ShopIcon'
import { money } from '@/lib/shop-utils'
import { useRef, useState } from 'react'
import { useDraftAutosave } from './useDraftAutosave'
import { incompleteDraftMessage } from '@/lib/voice/draft-feedback'

export default function VoiceBillPanel({
  draft,
  sessionId,
  active,
  busy,
  onCancel,
  onSave,
  canSave = true,
  onDraftSave,
  onDraftPending,
  onDraftFlushReady,
}: {
  draft: Draft | null
  sessionId?: string
  active: boolean
  busy: boolean
  onCancel: () => void
  onSave: (values?: BillEditorValues, revision?: number) => Promise<void>
  onDraftSave?: (edits: Record<string, unknown>, revision: number) => Promise<Draft>
  onDraftPending?: (pending: boolean) => void
  onDraftFlushReady?: (flush: (() => Promise<unknown>) | null) => void
  canSave?: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [editingSnapshot, setEditingSnapshot] = useState<Draft | null>(null)
  const [editingKey, setEditingKey] = useState(0)
  const editingRevision = useRef(0)
  const autosave = useDraftAutosave(
    canSave ? onDraftSave : undefined,
    (saved) => {
      editingRevision.current = saved.revision
      setEditingSnapshot(saved)
    },
    onDraftPending,
    onDraftFlushReady,
  )
  const billDraft = draft?.resource === 'bills' ? draft : null
  const displayed = editing && editingSnapshot ? editingSnapshot : billDraft
  const beginEditing = () => {
    if (billDraft) {
      setEditingSnapshot(structuredClone(billDraft))
      editingRevision.current = billDraft.revision
      setEditingKey((value) => value + 1)
      setEditing(true)
    }
  }
  const items = Array.isArray(displayed?.data.items)
    ? (displayed.data.items as BillDraftItem[])
    : []
  const customer = displayed?.data.customer
  const initialCustomerId =
    typeof customer === 'string'
      ? customer
      : customer && typeof customer === 'object' && 'id' in customer
        ? String(customer.id)
        : ''
  const totals = calculateBillTotals(items, Number(billDraft?.data.discount || 0))
  const customerName = String(
    billDraft?.data.customerName ||
      (billDraft?.data.customerDetails as BillEditorValues['customerDetails'])?.name ||
      'Walk-in customer',
  )

  return (
    <aside className="voice-bill-panel" aria-label="Create bill">
      <header className="voice-bill-header">
        <span className="voice-bill-icon">
          <Icon name="bill" size={21} />
        </span>
        <div>
          <h2>बिल बनाना</h2>
        </div>
        <span className={`voice-bill-badge ${billDraft ? 'is-active' : ''}`}>
          <Icon name="spark" size={13} />
          {billDraft ? 'AI से बन रहा है' : active ? 'Listening' : 'Ready'}
        </span>
        {(active || billDraft) && (
          <button
            type="button"
            className="voice-bill-close"
            aria-label="Cancel billing task"
            onClick={onCancel}
            disabled={busy}
          >
            ×
          </button>
        )}
      </header>

      {billDraft ? (
        <div className="voice-bill-editor-wrap">
          <p className="mb-3 text-xs leading-5 text-slate-600">
            बिल ड्राफ्ट सुरक्षित है। रिकॉर्ड सेव करने के लिए “सेव” या “हाँ” कहें, या सेव बटन दबाएँ।
          </p>
          {billDraft.operation === 'replace_bill' && (
            <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              {billDraft.summary}
            </p>
          )}
          {editing ? (
            <>
              {editingSnapshot?.revision !== billDraft.revision && (
                <div
                  role="alert"
                  className="mb-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900"
                >
                  नई बात से बिल बदला है। आपके लिखे बदलाव अभी सुरक्षित हैं।{' '}
                  <button
                    type="button"
                    className="mt-2 block font-bold underline"
                    onClick={() => {
                      autosave.discard()
                      beginEditing()
                    }}
                  >
                    लिखे बदलाव छोड़कर नया बिल देखें
                  </button>
                </div>
              )}
              <button
                type="button"
                className="voice-bill-edit-toggle"
                onClick={() =>
                  void autosave
                    .flush()
                    .then(() => setEditing(false))
                    .catch(() => {})
                }
              >
                वापस बिल देखें
              </button>
              <BillEditor
                key={`${sessionId || 'voice'}:${editingKey}`}
                initialItems={items}
                initialCustomer={String(displayed?.data.customerName || '')}
                initialCustomerId={initialCustomerId}
                initialWalkIn={
                  !initialCustomerId &&
                  !displayed?.data.customerName &&
                  !displayed?.data.customerDetails
                }
                initialCustomerDetails={
                  displayed?.data.customerDetails as BillEditorValues['customerDetails']
                }
                initialDiscount={Number(displayed?.data.discount || 0)}
                initialPaymentMethod={String(displayed?.data.paymentMethod || 'cash')}
                initialPaymentStatus={String(displayed?.data.paymentStatus || 'due')}
                aiGenerated
                voicePanel
                disabled={!canSave || busy}
                submitLabel="बिल सेव करें"
                onDraftChange={(values) => {
                  onDraftPending?.(true)
                  if (editingSnapshot?.revision === billDraft.revision)
                    autosave.schedule(values, editingRevision.current)
                }}
                onVoiceSubmit={async (values) => {
                  if (!canSave) throw new Error('बातचीत बंद है। ड्राफ्ट रद्द करके नई बातचीत शुरू करें।')
                  if (editingSnapshot?.revision !== billDraft.revision)
                    throw new Error('बिल बदल गया है। नया बिल जाँचें; आपके लिखे बदलाव सुरक्षित हैं।')
                  const saved = await autosave.flush()
                  await onSave(values, saved?.revision || editingRevision.current)
                }}
              />
            </>
          ) : (
            <>
              <div className="voice-bill-customer">
                <span>ग्राहक (Customer)</span>
                <button
                  type="button"
                  onClick={beginEditing}
                  className="flex min-h-10 w-full items-center gap-2 rounded-lg border bg-slate-50 px-3 text-left text-sm"
                  aria-label="Edit bill customer"
                >
                  <Icon name="user" size={16} />
                  {customerName}
                  <span className="ml-auto">
                    <Icon name="chevron" size={14} />
                  </span>
                </button>
              </div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3 className="voice-bill-items-title !mb-0">बिल आइटम्स</h3>
                <button
                  type="button"
                  className="flex min-h-9 items-center gap-1 rounded-lg border border-green-200 px-2 text-xs font-semibold text-green-700 hover:bg-green-50"
                  onClick={beginEditing}
                >
                  <Icon name="plus" size={14} /> आइटम जोड़ें
                </button>
              </div>
              <div className="voice-bill-items">
                {items.map((item, index) => (
                  <article className="voice-bill-preview-item" key={`${item.name}-${index}`}>
                    <span className="voice-bill-preview-icon">
                      <Icon name="box" size={20} />
                    </span>
                    <div>
                      <strong>{item.name || 'Item'}</strong>
                      <small>
                        {item.quantity} {item.unit} × {money(Number(item.unitPrice || 0))}
                      </small>
                    </div>
                    <b>{money(totals.lineTotals[index] || 0)}</b>
                    <span className="ai-added-badge">AI द्वारा जोड़ा गया</span>
                  </article>
                ))}
                {!items.length && (
                  <p className="voice-bill-summary">बिल में आइटम जोड़ने के लिए Edit दबाएँ।</p>
                )}
              </div>
              <div className="voice-bill-preview-totals">
                <p>
                  <span>उप-योग (Subtotal)</span>
                  <b>{money(totals.subtotal)}</b>
                </p>
                <p>
                  <button
                    type="button"
                    className="flex items-center gap-1.5"
                    onClick={beginEditing}
                    aria-label="Edit bill discount"
                  >
                    छूट (Discount) <Icon name="edit" size={13} />
                  </button>
                  <b>{money(totals.discount)}</b>
                </p>
                <p className="grand-total">
                  <span>कुल राशि (Grand Total)</span>
                  <b>{money(totals.total)}</b>
                </p>
              </div>
              <div className="voice-bill-actions">
                <button type="button" className="voice-bill-edit-toggle" onClick={beginEditing}>
                  <Icon name="edit" size={16} /> बिल एडिट करें
                </button>
                <button
                  type="button"
                  className="voice-bill-save"
                  onClick={() =>
                    void autosave
                      .flush()
                      .then((saved) => onSave(undefined, saved?.revision || billDraft.revision))
                      .catch(() => {})
                  }
                  disabled={busy || !canSave || billDraft.missing.length > 0}
                >
                  <Icon name="check" size={16} /> बिल सेव करें
                </button>
              </div>
              {billDraft.missing.length > 0 && (
                <p className="voice-bill-missing">{incompleteDraftMessage(billDraft)}</p>
              )}
            </>
          )}
          {autosave.status && (
            <p role="status" className="mt-3 text-xs leading-5 text-slate-600">
              {autosave.status}
            </p>
          )}
          {autosave.error && (
            <p role="alert" className="mt-3 text-xs leading-5 text-red-700">
              {autosave.error}
            </p>
          )}
        </div>
      ) : (
        <div className="voice-bill-empty">
          <span className="voice-bill-empty-icon">
            <Icon name="bill" size={25} />
          </span>
          <h3>{active ? 'बिल तैयार हो रहा है…' : 'अभी कोई बिल नहीं'}</h3>
          <p>आपका बिल यहाँ दिखाई देगा</p>
        </div>
      )}
    </aside>
  )
}
