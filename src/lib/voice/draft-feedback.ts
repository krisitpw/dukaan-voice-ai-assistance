import type { Draft } from './repository'

/** Explain the current draft, rather than displaying an unspecified save error. */
export function incompleteDraftMessage(draft: Draft): string {
  if (!draft.missing.length) return ''
  if (draft.resource !== 'bills') return `सेव करने से पहले: ${draft.missing.join('। ')}`
  const details: string[] = []
  const items = Array.isArray(draft.data.items)
    ? (draft.data.items as Record<string, unknown>[])
    : []
  if (!items.length) details.push('बिल में कम से कम एक सामान और उसकी मात्रा बताइए')
  for (const [index, item] of items.entries()) {
    const name = String(item.name || `सामान ${index + 1}`)
    if (
      item.quantity == null ||
      item.quantity === '' ||
      !Number.isFinite(Number(item.quantity)) ||
      Number(item.quantity) <= 0
    )
      details.push(`${name} की मात्रा बताइए`)
    if (
      item.unitPrice == null ||
      item.unitPrice === '' ||
      !Number.isFinite(Number(item.unitPrice)) ||
      Number(item.unitPrice) < 0
    )
      details.push(`${name} की कीमत बताइए या सूची से सामान चुनें`)
  }
  if (draft.data.customerName && !draft.data.customer && !draft.data.customerDetails)
    details.push('मौजूदा ग्राहक चुनें, नए ग्राहक का नाम और मोबाइल भरें, या वॉक-इन चुनें')
  return `सेव करने से पहले: ${details.length ? details.join('। ') : 'बिल एडिट करके बाकी जानकारी पूरी करें'}।`
}
