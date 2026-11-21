import { commandSchema, type ShopCommand } from './commands'
import { isExplicitConfirmation } from './catalog'
import type { VoiceScreen } from './navigation'
import { parseVoiceQuantity } from './quantity'

/** Conservative local triggers; unrecognized free speech stays with the configured model. */
export function voiceTrigger(raw: string): ShopCommand | null {
  const text = raw
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d)))
    .trim()
    .replace(/[.!?।]+$/g, '')
  if (/(?:\bdon'?t\b|\bdo not\b|\bmat\b|मत|नहीं)/i.test(text)) return null
  const make = (value: Record<string, unknown>) => commandSchema.parse(value)
  const custom = text.match(
    /^(?:yes )?add custom item (\d+(?:\.\d+)?) (kg|g|l|ml|piece|pack|box) (.+?) at (\d+(?:\.\d+)?)$/i,
  )
  if (custom)
    return make({
      action: 'add_custom_item',
      customApproved: true,
      items: [
        {
          name: custom[3],
          quantity: Number(custom[1]),
          unit: custom[2].toLowerCase(),
          unitPrice: Number(custom[4]),
        },
      ],
    })
  if (isExplicitConfirmation(text)) return make({ action: 'request_save' })
  if (
    /^(?:cancel (?:the )?(?:draft|bill)|draft cancel karo|bill cancel karo|ड्राफ्ट रद्द करो|बिल रद्द करो)$/i.test(
      text,
    )
  )
    return make({ action: 'cancel_draft' })
  if (
    /^(?:(?:naya|new|नया)\s+)?(?:bill|बिल)\s+(?:banao|bana do|बनाओ|बना दो|बनाना है)$|^(?:create|make)(?: a)?(?: new)? bill$/i.test(
      text,
    )
  )
    return make({ action: 'open_create_bill' })
  const modules: [string, VoiceScreen][] = [
    ['home|dashboard|होम|डैशबोर्ड', 'home'],
    ['bills|bill history|बिल हिस्ट्री|बिल सूची', 'bills'],
    ['voice|assistant|वॉइस|साथी', 'voice'],
    ['stock|inventory|स्टॉक|सामान', 'stock'],
    ['customers|customer list|ग्राहक|ग्राहक सूची', 'customers'],
    ['payments|payment|भुगतान', 'customers'],
    ['expenses|expense list|खर्च|खर्च सूची', 'expenses'],
    ['reports|analytics|रिपोर्ट|रिपोर्ट्स', 'reports'],
    ['settings|सेटिंग्स', 'settings'],
  ]
  for (const [names, screen] of modules)
    if (
      new RegExp(
        `^(?:(?:open|go to|show|खोलो)\\s+)(?:${names})$|^(?:${names})\\s+(?:kholo|dikhao|खोलो|दिखाओ|खोल दो)$`,
        'i',
      ).test(text)
    )
      return make({ action: 'navigate', screen })
  const invoice = text.match(/^(?:open|show|खोलो)\s+(?:bill|invoice|बिल)\s+([\w-]+)$/i)
  if (invoice) return make({ action: 'navigate', screen: 'bill-detail', query: invoice[1] })
  const delivery = text.match(
    /^(?:send|भेजो)\s+(?:bill|invoice|बिल)\s+([\w-]+)\s+(?:on whatsapp|via whatsapp|whatsapp par|व्हाट्सऐप पर)$/i,
  )
  if (delivery) return make({ action: 'send_bill_whatsapp', query: delivery[1] })
  const cancelBill = text.match(/^(?:cancel invoice|cancel saved bill|बिल रद्द करो)\s+([\w-]+)$/i)
  if (cancelBill) return make({ action: 'cancel_bill', query: cancelBill[1] })
  const editTarget = text.match(
    /^(?:edit\s+)(bill|product|customer|expense)$|^(bill|product|customer|expense|बिल|सामान|ग्राहक|खर्च)\s+(?:edit karo|edit kar do|एडिट करो|बदलो)$/i,
  )
  if (editTarget) {
    const resources: Record<string, string> = {
      bill: 'bills',
      बिल: 'bills',
      product: 'products',
      सामान: 'products',
      customer: 'customers',
      ग्राहक: 'customers',
      expense: 'expenses',
      खर्च: 'expenses',
    }
    return make({
      action: 'edit_record',
      resource: resources[(editTarget[1] || editTarget[2]).toLowerCase()],
    })
  }
  if (
    /(?:insights|analytics|विश्लेषण|जानकारी|summary|सारांश|total sales|कुल बिक्री|today.?s? sales|yesterday.?s? sales|this week.?s? sales|this month.?s? sales|आज की बिक्री|कल की बिक्री)/i.test(
      text,
    ) &&
    !/\d|last|पिछले|year|साल/i.test(text)
  )
    return make({
      action: 'insights',
      analyticsView: /product.?wise|सामान.?वार/i.test(text)
        ? 'products'
        : /customer.?wise|ग्राहक.?वार/i.test(text)
          ? 'customers'
          : 'overview',
      period: /yesterday|बीते दिन|कल की|kal ki/i.test(text)
        ? 'Yesterday'
        : /this month|इस महीने|is mahine/i.test(text)
          ? 'ThisMonth'
          : /this week|इस हफ्ते|is hafte/i.test(text)
            ? 'ThisWeek'
            : /month|महीने|mahine/i.test(text)
              ? 'Month'
              : /week|हफ्ते|सप्ताह/i.test(text)
                ? 'Week'
                : 'Day',
    })
  const units: Record<string, string> = {
    kg: 'kg',
    kilo: 'kg',
    किलो: 'kg',
    g: 'g',
    ग्राम: 'g',
    l: 'l',
    लीटर: 'l',
    ml: 'ml',
    piece: 'piece',
    pack: 'pack',
    box: 'box',
  }
  if (
    /^(?:calculate (?:the )?total|bill total|total batao|kul batao|कुल बताओ|बिल का कुल बताओ)$/i.test(
      text,
    )
  )
    return make({ action: 'get_bill_total' })
  const discount = text.match(
    /^(?:(?:apply\s+)?discount|छूट)\s+(\d+(?:\.\d+)?)\s*(?:rupees?|rupaye|रुपये|रुपए|rs)?$/i,
  )
  if (discount)
    return Number(discount[1]) === 0
      ? make({ action: 'remove_bill_discount' })
      : make({ action: 'apply_bill_discount', amount: Number(discount[1]) })
  if (/^(?:remove discount|discount hatao|छूट हटाओ)$/i.test(text))
    return make({ action: 'remove_bill_discount' })
  const paymentStatus = text.match(/^(?:set )?payment status (paid|due)$/i)
  if (paymentStatus)
    return make({
      action: 'update_draft',
      fields: { paymentStatus: paymentStatus[1].toLowerCase() },
    })
  const paymentMethod = text.match(/^(?:set )?payment method (cash|upi|card|credit)$/i)
  if (paymentMethod)
    return make({
      action: 'update_draft',
      fields: { paymentMethod: paymentMethod[1].toLowerCase() },
    })
  const quantityChange =
    text.match(
      /^(.+?)\s+(\d+(?:\.\d+)?|paav|aadha|sawa|dedh|paune do|dhai|sadhe teen|पाव|आधा|सवा|डेढ़|पौने दो|ढाई|साढ़े तीन)\s*(kg|kilo|किलो|g|ग्राम|l|लीटर|ml|piece|pack|box)\s+(?:kar do|karo|कर दो|करो)$/i,
    ) ||
    text.match(
      /^(?:set|change|update)\s+(.+?)\s+quantity\s+(?:to\s+)?(.+?)\s+(kg|kilo|किलो|g|ग्राम|l|लीटर|ml|piece|pack|box)$/i,
    ) ||
    text.match(
      /^(.+?)\s+(?:की मात्रा|ki matra)\s+(.+?)\s+(kg|kilo|किलो|g|ग्राम|l|लीटर|ml|piece|pack|box)\s+(?:kar do|karo|कर दो|करो)$/i,
    )
  if (quantityChange)
    return make({
      action: 'update_bill_item',
      query: quantityChange[1].replace(/\s+(?:की मात्रा|ki matra)$/i, ''),
      items: [
        {
          name: quantityChange[1].replace(/\s+(?:की मात्रा|ki matra)$/i, ''),
          quantity:
            parseVoiceQuantity(quantityChange[2], units[quantityChange[3].toLowerCase()])
              ?.quantity ?? null,
          unit: units[quantityChange[3].toLowerCase()],
        },
      ],
    })
  const priceChange =
    text.match(
      /^(.+?)\s+(?:ka rate|की कीमत|का रेट)\s+(\d+(?:\.\d+)?)\s*(?:kar do|karo|कर दो|करो)$/i,
    ) || text.match(/^(?:set|change|update)\s+(.+?)\s+(?:price|rate)\s+(?:to\s+)?(\d+(?:\.\d+)?)$/i)
  if (priceChange)
    return make({
      action: 'update_bill_item',
      query: priceChange[1],
      items: [{ name: priceChange[1], unitPrice: Number(priceChange[2]) }],
    })
  const removeItem =
    text.match(/^(?:bill se|बिल से)\s+(.+?)\s+(?:hatao|हटाओ)$/i) ||
    text.match(/^remove\s+(.+?)\s+from bill$/i)
  if (removeItem) return make({ action: 'remove_bill_item', query: removeItem[1] })
  const billCustomer = text.match(/^(?:customer|ग्राहक)\s+(.+)$/i)
  if (billCustomer) return make({ action: 'set_bill_customer', customerName: billCustomer[1] })
  const stockRemove = text.match(
    /^(?:remove stock|stock se hatao|स्टॉक से हटाओ)\s+(\d+(?:\.\d+)?)\s*(kg|g|l|ml|piece|pack|box|किलो|ग्राम|लीटर)\s+(.+)$/i,
  )
  if (stockRemove)
    return make({
      action: 'draft_stock',
      direction: 'remove',
      items: [
        {
          name: stockRemove[3],
          quantity: Number(stockRemove[1]),
          unit: units[stockRemove[2].toLowerCase()],
        },
      ],
    })

  const labels =
    'phone|mobile|फोन|मोबाइल|address|पता|sku|price|कीमत|stock|स्टॉक|unit|इकाई|name|नाम|amount|राशि|description|विवरण|discount|छूट|notes|नोट'
  const valueFor = (names: string) =>
    text
      .match(
        new RegExp(`(?:${names})\\s*[:=]?\\s*(.+?)(?=\\s+(?:${labels})\\s*[:=]?\\s*|$)`, 'i'),
      )?.[1]
      ?.trim()
  const fields: Record<string, unknown> = {}
  for (const [key, names] of [
    ['phone', 'phone|mobile|फोन|मोबाइल'],
    ['address', 'address|पता'],
    ['sku', 'sku'],
    ['notes', 'notes|नोट'],
    ['description', 'description|विवरण'],
    ['name', 'name|नाम'],
  ]) {
    const value = valueFor(names)
    if (value) fields[key] = value
  }
  for (const [key, names] of [
    ['salePrice', 'price|कीमत'],
    ['stock', 'stock|स्टॉक'],
    ['amount', 'amount|राशि'],
    ['discount', 'discount|छूट'],
  ]) {
    const value = valueFor(names)
      ?.replace(/^(?:₹|rs\.?|रुपये)\s*/i, '')
      .replace(/\s*(?:rupees?|रुपये|रुपए|rs\.?)$/i, '')
    if (value && /^\d+(?:\.\d+)?$/.test(value)) fields[key] = Number(value)
  }
  const unit = valueFor('unit|इकाई')
  if (unit && ['kg', 'g', 'l', 'ml', 'piece', 'pack', 'box'].includes(unit)) fields.unit = unit
  const create = text.match(
    /^(?:add|create|new|naya|नया|जोड़ो)\s+(?:a\s+)?(customer|product|ग्राहक|सामान)\s*(.*)$/i,
  )
  const edit = text.match(
    /^(?:edit|update|बदलो)\s+(customer|product|expense|bill|payment|ग्राहक|सामान|खर्च|बिल|भुगतान)\s+(.+)$/i,
  )
  const entities: Record<string, string> = {
    customer: 'customers',
    ग्राहक: 'customers',
    product: 'products',
    सामान: 'products',
    expense: 'expenses',
    खर्च: 'expenses',
    bill: 'bills',
    बिल: 'bills',
    payment: 'payments',
    भुगतान: 'payments',
  }
  if (create || edit) {
    const match = create || edit!
    const fieldStart = match[2].search(new RegExp(`(?:^|\\s)(?:${labels})\\s*[:=]?\\s+`, 'i'))
    const beforeFields = (fieldStart < 0 ? match[2] : match[2].slice(0, fieldStart)).trim()
    const resource = entities[match[1].toLowerCase()]
    if (create) {
      if (!fields.name && beforeFields) fields.name = beforeFields
      return make({ action: resource === 'customers' ? 'draft_customer' : 'draft_product', fields })
    }
    return make({ action: 'edit_record', resource, query: beforeFields, fields })
  }
  if (Object.keys(fields).length && new RegExp(`^(?:${labels})\\s`, 'i').test(text))
    return make({ action: 'update_draft', fields })
  return null
}
