import { commandSchema, type ShopCommand } from './commands'
import { basicCommand } from '../basic-commands'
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
