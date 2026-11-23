import { commandSchema, type ShopCommand } from './commands'
import { basicCommand } from '../basic-commands'
import { parseVoicePrice } from './quantity'
import { calculateBillAmounts } from '../bill-calculations'
import { quantityInUnit, money } from '../shop-utils'
import { voiceTrigger } from './triggers'
import type { Conversation } from './repository'
import type { VoiceIntent } from '../voice-contract'

export function textCommand(text: string, context?: Conversation): ShopCommand {
  return (
    parseTextCommand(text, context) ||
    commandSchema.parse({
      action: 'chat',
      response:
        'यह बात स्पष्ट नहीं हुई। बिल, ग्राहक, सामान, खर्च, बिक्री या कोई पेज खोलने का छोटा निर्देश बताइए।',
    })
  )
}
export function parseTextCommand(text: string, context?: Conversation): ShopCommand | null {
  const trigger = voiceTrigger(text)
  if (trigger) return trigger
  const question = text.normalize('NFKC').trim()
  if (
    /^(?:किसके नाम से|किस ग्राहक के नाम से|किस ग्राहक का|kiske naam se|kis customer ke naam).*?(?:बिल|bill)/i.test(
      question,
    ) ||
    /\b(?:who|whose|which customer)\b.*\bbill\b|\bbill\b.*\b(?:made|created|saved) for\b/i.test(
      question,
    )
  )
    return commandSchema.parse({
      action: 'get_bill_summary',
      query: /बनाया|बनाए|banaya|made|created|saved|last/i.test(question) ? 'last' : undefined,
    })
  const followup = billRateFollowup(text, context)
  if (followup) return followup
  const intent =
    basicCommand(text) ||
    (context?.draft?.resource === 'bills' ? basicCommand(`naya bill banao ${text}`) : null)
  if (!intent && context?.pendingEdit && !/(?:\bdon'?t\b|\bdo not\b|\bmat\b|मत|नहीं)/i.test(text))
    return commandSchema.parse({
      action: 'edit_record',
      resource: context.pendingEdit.resource,
      query: text.trim(),
    })
  if (!intent) return null
  if (intent.intent === 'create_bill' && !intent.items.length && context?.draft) return null
  return intentCommand(intent)
}
export function intentCommand(intent: VoiceIntent): ShopCommand {
  switch (intent.intent) {
    case 'create_bill':
      return commandSchema.parse({
        action: 'draft_bill',
        customerName: intent.customer.name || undefined,
        items: intent.items,
      })
    case 'query_report':
      return commandSchema.parse({ action: 'report', period: intent.reportPeriod })
    case 'query_stock':
      return commandSchema.parse({ action: 'search_product', query: intent.items[0]?.name || '' })
    case 'add_expense':
      return commandSchema.parse({
        action: 'draft_expense',
        amount: intent.amount,
        query: intent.notes || undefined,
      })
    case 'record_payment':
      return commandSchema.parse({
        action: 'draft_payment',
        amount: intent.amount,
        customerName: intent.customer.name || undefined,
      })
    case 'adjust_stock':
      return commandSchema.parse({ action: 'draft_stock', items: intent.items })
    default:
      return commandSchema.parse({
        action: 'chat',
        response: intent.notes || 'कृपया एक स्पष्ट दुकान कमांड बताइए।',
      })
  }
}

/** A rate-only follow-up may edit one clear bill line; it never invents a product. */
function billRateFollowup(raw: string, context?: Conversation): ShopCommand | null {
  if (context?.draft && context.draft.resource !== 'bills') return null
  const text = raw
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .trim()
    .replace(/[!?।]+$/g, '')
    .replace(/([^\d])\.$/, '$1')
  if (/(?:\bnot\b|\bdon't\b|\bmat\b|मत|नहीं|नही)/i.test(text)) return null
  const units: Record<string, string> = {
    kg: 'kg',
    kilo: 'kg',
    किलो: 'kg',
    किलोग्राम: 'kg',
    g: 'g',
    gram: 'g',
    ग्राम: 'g',
    l: 'l',
    litre: 'l',
    liter: 'l',
    लीटर: 'l',
    ml: 'ml',
    मिलीलीटर: 'ml',
    piece: 'piece',
    पीस: 'piece',
    packet: 'pack',
    pack: 'pack',
    box: 'box',
  }
  const currency = '(?:रुपये?|रूपये?|रुपए|rupees?|rupaye|rupay|rs\\.?|₹)'
  const unit =
    '(kg|kilo|किलो|किलोग्राम|g|gram|ग्राम|l|litre|liter|लीटर|ml|मिलीलीटर|piece|पीस|packet|pack|box)'
  const suffix = '(?:\\s*(?:per|प्रति|/)?)?\\s*' + unit + '?'
  const match =
    text.match(
      new RegExp(
        '^(?:rate|price|दाम|कीमत)?\\s*(.+?)\\s*' + currency + suffix + '(?:\\s*(?:hai|है))?$',
        'i',
      ),
    ) || text.match(new RegExp('^' + currency + '\\s*(.+?)' + suffix + '(?:\\s*(?:hai|है))?$', 'i'))
  if (!match) return null
  const price = parseVoicePrice(match[1])
  const chat = (response: string) => commandSchema.parse({ action: 'chat', response })
  if (price === null && !/^[+\-\d.,\s]+$/.test(match[1])) return null
  if (price === null) return chat('कीमत स्पष्ट नहीं हुई। जैसे “40 रुपये किलो” बताइए। आपका ड्राफ्ट सुरक्षित है।')
  const items =
    context?.draft?.resource === 'bills'
      ? ((context.draft.data.items || []) as Array<{
          name: string
          unit: string
          unitPrice?: number | string | null
        }>)
      : []
  const incomplete = items.filter((item) => item.unitPrice == null || item.unitPrice === '')
  const item = items.length === 1 ? items[0] : incomplete.length === 1 ? incomplete[0] : undefined
  if (!item)
    return chat(
      items.length
        ? `${money(price)} किस सामान का दाम है? सामान का नाम बताइए। आपका ड्राफ्ट सुरक्षित है।`
        : `${money(price)} का दाम समझा। किस सामान का बिल बनाना है और कितनी मात्रा चाहिए?`,
    )
  const spokenUnit = match[2] ? units[match[2].toLowerCase()] : item.unit
  const factor = quantityInUnit(1, item.unit, spokenUnit)
  if (factor == null || factor === '')
    return chat(`कीमत की इकाई ${item.unit} से मेल नहीं खाती। सही इकाई बताइए।`)
  const unitPrice = calculateBillAmounts([{ quantity: factor, unitPrice: price }]).total
  return commandSchema.parse({
    action: 'update_bill_item',
    query: item.name,
    items: [{ name: item.name, unit: item.unit, unitPrice }],
  })
}
