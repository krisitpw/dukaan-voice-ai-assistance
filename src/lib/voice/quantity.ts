const numberWords: Record<string, number> = {
  zero: 0,
  one: 1,
  ek: 1,
  एक: 1,
  two: 2,
  do: 2,
  दो: 2,
  three: 3,
  teen: 3,
  तीन: 3,
  four: 4,
  char: 4,
  चार: 4,
  five: 5,
  paanch: 5,
  पांच: 5,
  पाँच: 5,
  six: 6,
  chhah: 6,
  छह: 6,
  सात: 7,
  saat: 7,
  आठ: 8,
  aath: 8,
  नौ: 9,
  nau: 9,
  दस: 10,
  das: 10,
  gyarah: 11,
  ग्यारह: 11,
  barah: 12,
  बारह: 12,
  pandrah: 15,
  पंद्रह: 15,
  bees: 20,
  बीस: 20,
  chaalis: 40,
  chalis: 40,
  चालीस: 40,
  forty: 40,
  pachaas: 50,
  पचास: 50,
  sau: 100,
  सौ: 100,
}

const specialQuantities: Array<[RegExp, number, string]> = [
  [/^(?:पाव|पाओ|pav|paav|pao)\s*(?:किलो|kg|kilo)?$/, 0.25, 'kg'],
  [/^(?:आधा|आधे|aadha|aadhe|half)\s*(?:किलो|kg|kilo)?$/, 0.5, 'kg'],
  [/^(?:सवा|sawa|sava)\s*(?:किलो|kg|kilo)?$/, 1.25, 'kg'],
  [/^(?:डेढ़|dedh|derh)\s*(?:किलो|kg|kilo)?$/, 1.5, 'kg'],
  [/^(?:पौने\s*दो|paune\s*do|paune\s*2)\s*(?:किलो|kg|kilo)?$/, 1.75, 'kg'],
  [/^(?:ढाई|dhai)\s*(?:किलो|kg|kilo)?$/, 2.5, 'kg'],
  [/^(?:साढ़े\s*तीन|sadhe\s*(?:teen|3)|saadhe\s*(?:teen|3))\s*(?:किलो|kg|kilo)?$/, 3.5, 'kg'],
  [/^(?:पाँच\s*सौ|पांच\s*सौ|paanch\s*sau|panch\s*sau)\s*(?:ग्राम|g|gram|grams)$/, 500, 'g'],
  [
    /^(?:एक|ek|1)\s*(?:किलो|kg|kilo)\s*(?:दो\s*सौ|do\s*sau|200)\s*(?:ग्राम|g|gram|grams)$/,
    1.2,
    'kg',
  ],
]

function normalize(value: string) {
  return (
    value
      .normalize('NFKC')
      .toLocaleLowerCase('hi-IN')
      .replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)))
      // A dot between digits is a decimal separator, never punctuation.
      .replace(/[!?।]/g, ' ')
      .replace(/(?<=\p{L})\.(?=\s|$)/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

export function parseVoiceQuantity(
  raw: number | string | null | undefined,
  fallbackUnit: string,
): { quantity: number; unit: string } | null {
  if (typeof raw === 'number')
    return Number.isFinite(raw) && raw > 0 ? { quantity: raw, unit: fallbackUnit } : null
  if (typeof raw !== 'string' || !raw.trim()) return null
  const value = normalize(raw)
  for (const [pattern, quantity, unit] of specialQuantities) {
    if (pattern.test(value)) return { quantity, unit }
  }
  const match = value.match(
    /^(\d+(?:\.\d+)?)\s*(kg|किलो|kilo|g|ग्राम|gram|grams|l|लीटर|litre|liter|ml|मिलीलीटर)?$/,
  )
  if (match) {
    const parsedUnit = match[2]
    const unit = parsedUnit
      ? /^(?:g|ग्राम|gram|grams)$/.test(parsedUnit)
        ? 'g'
        : /^(?:l|लीटर|litre|liter)$/.test(parsedUnit)
          ? 'l'
          : /^(?:ml|मिलीलीटर)$/.test(parsedUnit)
            ? 'ml'
            : 'kg'
      : fallbackUnit
    const quantity = Number(match[1])
    return Number.isFinite(quantity) && quantity > 0 ? { quantity, unit } : null
  }
  const wordMatch = value.match(
    /^(.+?)\s+(kg|किलो|kilo|g|ग्राम|gram|grams|l|लीटर|litre|liter|ml|मिलीलीटर|packet|packets|pack|पीस|piece|pieces|box|boxes)$/,
  )
  if (wordMatch && Object.hasOwn(numberWords, wordMatch[1])) {
    const unit = /^(?:g|ग्राम|gram|grams)$/.test(wordMatch[2])
      ? 'g'
      : /^(?:l|लीटर|litre|liter)$/.test(wordMatch[2])
        ? 'l'
        : /^(?:ml|मिलीलीटर)$/.test(wordMatch[2])
          ? 'ml'
          : /^(?:packet|packets|pack)$/.test(wordMatch[2])
            ? 'pack'
            : /^(?:पीस|piece|pieces)$/.test(wordMatch[2])
              ? 'piece'
              : /^(?:box|boxes)$/.test(wordMatch[2])
                ? 'box'
                : 'kg'
    const quantity = numberWords[wordMatch[1]]
    return quantity > 0 ? { quantity, unit } : null
  }
  const wordValue = numberWords[value]
  return wordValue && wordValue > 0 ? { quantity: wordValue, unit: fallbackUnit } : null
}

export function parseVoicePrice(raw: number | string | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null
  if (typeof raw !== 'string' || !raw.trim()) return null
  const value = normalize(raw)
    .replace(/(?:रुपये?|रूपये?|rs\.?|₹)/g, '')
    .trim()
  const numeric = value.match(/^(\d+(?:\.\d+)?)$/)
  if (numeric) return Number(numeric[1])
  return Object.hasOwn(numberWords, value) ? numberWords[value] : null
}
