import { parseVoiceIntent, type VoiceIntent } from './voice-contract'
import { parseVoiceQuantity } from './voice/quantity'

const units: Record<string, string> = {
  किलो: 'kg',
  किलोग्राम: 'kg',
  kilo: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  kg: 'kg',
  ग्राम: 'g',
  gram: 'g',
  grams: 'g',
  g: 'g',
  लीटर: 'l',
  litre: 'l',
  liter: 'l',
  litres: 'l',
  l: 'l',
  ml: 'ml',
  मिलीलीटर: 'ml',
  piece: 'piece',
  pieces: 'piece',
  पीस: 'piece',
  नग: 'piece',
  packet: 'pack',
  packets: 'pack',
  पैकेट: 'pack',
  pack: 'pack',
  box: 'box',
  boxes: 'box',
  डिब्बे: 'box',
}
const numberWords: Record<string, number> = {
  ek: 1,
  एक: 1,
  one: 1,
  do: 2,
  दो: 2,
  two: 2,
  teen: 3,
  तीन: 3,
  three: 3,
  char: 4,
  चार: 4,
  four: 4,
  paanch: 5,
  पांच: 5,
  पाँच: 5,
  five: 5,
  chhe: 6,
  छह: 6,
  six: 6,
  saat: 7,
  सात: 7,
  seven: 7,
  aath: 8,
  आठ: 8,
  eight: 8,
  nau: 9,
  नौ: 9,
  nine: 9,
  das: 10,
  दस: 10,
  ten: 10,
  bees: 20,
  बीस: 20,
  tees: 30,
  तीस: 30,
  chalis: 40,
  chaalis: 40,
  चालीस: 40,
  pachaas: 50,
  पचास: 50,
  saath: 60,
  साठ: 60,
  sattar: 70,
  सत्तर: 70,
  assi: 80,
  अस्सी: 80,
  nabbe: 90,
  नब्बे: 90,
  sau: 100,
  सौ: 100,
}
export const commandExamples = [
  { label: 'Aaj ki bikri kitni hai?', text: 'Aaj ki bikri kitni hai?' },
  { label: 'Chini ka stock batao', text: 'Chini ka stock kitna hai?' },
  { label: '₹200 delivery ka kharcha', text: '200 rupees delivery ka kharcha' },
  { label: 'Naya bill banao', text: 'Naya bill banao' },
]
export const unsupportedCommandMessage =
  'I can help with sales, stock, bills, expenses and customer payments. Try “aaj ki bikri”, “chini ka stock”, “200 rupees delivery ka kharcha” or “naya bill banao”. For open-ended conversation, your administrator can connect an AI model.'

function normalize(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
    .replace(/[?।!]+/g, ' ')
    .replace(/(?<=\p{L})\.(?=\s|$)/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function numeric(text: string) {
  // Replace only isolated known number words; compound/ambiguous amounts stay blank for review.
  return text
    .split(' ')
    .map((word) => numberWords[word] ?? word)
    .join(' ')
}
function amountFrom(text: string): number | null {
  if (/hundred|thousand|lakh|crore|हजार|हज़ार|लाख|करोड़/.test(text)) return null
  const numbers = text.match(/\d+(?:\.\d+)?/g)
  if (numbers?.length !== 1) return null
  const explicit =
    text.match(/(?:₹|rs\.?\s*)\s*(\d+(?:\.\d+)?)/i) ||
    text.match(/(\d+(?:\.\d+)?)\s*(?:rupees?|rupaye|rupay|रुपये|रुपए|रुपया|rs\b)/i)
  if (explicit) return Number(explicit[1])
  return numbers?.length === 1 ? Number(numbers[0]) : null
}
function itemFrom(text: string) {
  const match = text
    .replace(/\s+(?:जोड़ दो|जोड़ दीजिए|डालो|jod do|jodo|add)(?:\s+please)?$/i, '')
    .trim()
    .match(
      /^(.+?)\s*(kg|kilo|किलो|g|ग्राम|gram|grams|l|लीटर|litre|liter|ml|piece|pieces|pack|packet|packets|box)\s+(.+)$/,
    )
  if (!match || !units[match[2]]) return null
  const quantity = parseVoiceQuantity(match[1].trim(), units[match[2]])
  if (!quantity) return null
  const priceMatch = match[3].match(
    /^(.*?)\s+(?:₹\s*|rs\.?\s*)?(\d+(?:\.\d+)?)\s*(?:(?:रुपये?|रुपए|रुपया|rupees?|rupee|rupaye|rupay|rs\.?)\s*)?(?:(?:प्रति|per)\s*)?(?:kg|किलो|kilo|g|ग्राम|gram|grams|l|लीटर|litre|liter)?$/i,
  )
  const rate =
    priceMatch &&
    /(?:₹|rs\.?|रुपये?|रुपए|रुपया|rupees?|rupee|rupaye|rupay|प्रति|per|kg|किलो|kilo|ग्राम|gram|लीटर|litre|liter)/i.test(
      match[3],
    )
      ? Number(priceMatch[2])
      : null
  const name = (rate === null ? match[3] : priceMatch![1])
    .replace(
      /\s+(?:add|jodo|jod do|जोड़ो|जोड़ दो|जोड़ दीजिए|daalo|डालो|received|mila|मिला|hai|है|please).*$/,
      '',
    )
    .trim()
  return name ? { name, quantity: quantity.quantity, unit: units[match[2]], unitPrice: rate } : null
}
/** Explicit shop commands. Every financial operation returns an editable draft, never a saved record. */
export function basicCommand(text: string): VoiceIntent | null {
  const command = normalize(text),
    numbers = numeric(command)
  if (!command) return null
  // Never reinterpret malformed numbers as separate quantities or prices.
  if (/\d[.,]\s*[.,]|\d\.\d*\.|\d,\d|[+-]\s*\d/.test(command)) return null
  if (/-\s*\d/.test(command)) return null
  if (
    /(?:\bdon'?t\b|\bdo not\b|\bmat\b|मत|नहीं|\bsend\b|\btransfer\b|भेजो|ट्रांसफर|refund|delete|डिलीट|हटाओ)/i.test(
      command,
    )
  )
    return null
  // A complete named-customer addition is an ordinary billing instruction,
  // even when the speaker omits the literal word "bill".
  const named = command.match(/^(.+?)\s+(?:ke liye|के लिए)\s+(.+)$/i)
  const english = command.match(/^add\s+(.+?)\s+for\s+(.+)$/i)
  if ((named && /(?:\badd\b|जोड़ो|जोड़ दो|बिल|\bbill\b)/i.test(named[2])) || english) {
    const owner = named?.[1] || english![2]
    const body = (named?.[2] || english![1])
      .replace(/\s+(?:add\s+(?:karo|kar do)|जोड़ो|जोड़ दो)\s*,?\s*/i, ' ')
      .replace(/\s+at\s+(?=\d|₹|rs\b)/i, ' ')
      .replace(/\s+(?:(?:ka|का)\s+)?(?:bill|बिल)\s+(?:banao|bana do|बनाओ|बना दो)$/i, '')
    const item = itemFrom(numeric(body))
    if (item && owner.trim())
      return parseVoiceIntent({
        intent: 'create_bill',
        customer: { name: owner.trim() },
        items: [item],
      })
  }
  if (
    /^(?:(?:hello|hi|hey|namaste|namaskar|नमस्ते|नमस्कार|हेलो)(?:\s+(?:dukaan|dukan|ai|जी|ji))?|help(?: me)?|मदद|kya kar sakte ho|क्या कर सकते हो|thank you|thanks|शुक्रिया|धन्यवाद)$/i.test(
      command,
    )
  )
    return parseVoiceIntent({
      intent: 'unknown',
      requiresConfirmation: false,
      notes: /thank|thanks|शुक्रिया|धन्यवाद/.test(command)
        ? 'You’re welcome! Tap the microphone whenever you need help with your shop.'
        : 'Namaste! I’m ready to help with your shop. Ask about sales or stock, or tell me to prepare a bill, expense or customer payment. I’ll ask you to review changes before saving.',
    })

  if (
    /(?:sales|sale|bikri|बिक्री|kharcha|kharch|expenses?|खर्च|report|रिपोर्ट)/i.test(command) &&
    !/(?:\badd\b|\brecord\b|likho|लिखो|jodo|जोड़|\d)/.test(numbers)
  ) {
    // Do not silently answer today's report for an unsupported historical date.
    if (
      /(?:last month|last week|pichle|pichhle|पिछले|year|साल|\bkal\b|कल)/.test(command) &&
      !/(?:yesterday|बीते दिन)/.test(command)
    )
      return null
    return parseVoiceIntent({
      intent: 'query_report',
      requiresConfirmation: false,
      reportPeriod: /week|hafte|haftey|हफ्ते|सप्ताह/.test(command)
        ? 'Week'
        : /month|mahine|महीने|माह/.test(command)
          ? 'Month'
          : 'Day',
      previousDay: /yesterday|बीते दिन/.test(command),
    })
  }

  if (/(?:expense|kharch|खर्च)/.test(command) && !/(?:sales|report|बिक्री|रिपोर्ट)/.test(command)) {
    return parseVoiceIntent({
      intent: 'add_expense',
      amount: amountFrom(numbers),
      notes: text.trim(),
      missingFields: ['Review the amount, category and payment method.'],
    })
  }

  if (
    /(?:payment|paid|received|bhugtan|भुगतान|diye|diya|दिए|दिया|जमा|jama)/.test(command) &&
    !/(?:stock|inventory|स्टॉक)/.test(command)
  ) {
    const name =
      command.match(/^(.+?)\s+(?:ne|ने)\s+/)?.[1] ||
      command.match(/(?:payment from|received from|from)\s+([^\d]+?)(?:\s+\d|$)/)?.[1]
    return parseVoiceIntent({
      intent: 'record_payment',
      customer: { name: name?.trim() || null },
      amount: amountFrom(numbers),
      missingFields: ['Choose the customer and verify the payment before saving.'],
    })
  }

  if (
    /(?:stock|inventory|स्टॉक)/.test(command) &&
    /(?:\badd\b|jodo|jod do|जोड़|daalo|डालो|received)/.test(command)
  ) {
    const body = numbers
      .replace(/^(?:add\s+)?(?:stock|inventory|स्टॉक)\s*(?:mein|me|में)?\s*/, '')
      .replace(/\s+(?:stock|inventory|स्टॉक)\s+(?:mein|me|में)?\s*(?:add|jodo|जोड़ो|daalo|डालो).*$/, '')
      .replace(/^add\s+/, '')
    const item = itemFrom(body)
    return parseVoiceIntent({
      intent: 'adjust_stock',
      items: item ? [item] : [],
      missingFields: ['Select the product and verify the quantity and direction.'],
    })
  }

  const stock =
    command.match(/^(.+?)\s+(?:ka|ki|ke|का|की|के)\s+(?:stock|स्टॉक)/i) ||
    command.match(
      /^(?:(?:show|check)\s+)?(?:stock|inventory)\s+(?:of|for)\s+(.+?)(?:\s+please)?$/i,
    ) ||
    command.match(/^(?:how much|kitna)\s+(.+?)\s+(?:is in stock|stock)/i)
  if (stock && stock[1].trim().length <= 180)
    return parseVoiceIntent({
      intent: 'query_stock',
      requiresConfirmation: false,
      items: [{ name: stock[1].trim(), unit: 'piece', quantity: null, unitPrice: null }],
    })

  if (
    /(?:\bbill\b|बिल)/.test(command) &&
    /(?:new|naya|नया|create|make|bana do|banao|बनाओ|बना|बनाना)/.test(command)
  ) {
    const name = command.match(/^(.+?)\s+(?:ka|के लिए|का|ke liye)\s+(?:bill|बिल)/)?.[1]
    const body = numeric(
      command
        .replace(
          /^.*?(?:bana do|banao|बनाओ|बना दो|create bill|make (?:a )?(?:new )?bill)\s*[:,-]?\s*/,
          '',
        )
        .replace(/^(?:(?:मेरे|इस|मौजूदा)\s+)?(?:बिल\s+में|bill\s+(?:mein|me))\s+/i, '')
        .replace(/^(?:add|जोड़ो|जोड़ दीजिए)\s+/i, '')
        // Strip the verb before numeric() turns the word “दो/do” into 2.
        .replace(/\s+(?:जोड़ दो|जोड़ दीजिए|जोड़ो|डालो|jod do|jodo|add)(?:\s+please)?$/i, ''),
    )
    const parts = body.split(/\s+(?:aur|और|and)\s+|,\s*/)
    const items = parts.map(itemFrom).filter((value) => value !== null)
    if (items.length && items.length !== parts.filter((part) => part.trim()).length) return null
    return parseVoiceIntent({
      intent: 'create_bill',
      customer: { name: name || null },
      items,
      missingFields: ['Review products, quantities and catalog prices before saving.'],
    })
  }
  return null
}
