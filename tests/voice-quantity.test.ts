import test from 'node:test'
import assert from 'node:assert/strict'
import { parseVoicePrice, parseVoiceQuantity } from '../src/lib/voice/quantity'
import { basicCommand } from '../src/lib/basic-commands'
import { calculateBillAmounts, sumDecimalAmounts } from '../src/lib/bill-calculations'

test('Hindi and Hinglish grocery quantities are parsed deterministically', () => {
  assert.deepEqual(parseVoiceQuantity('पाव किलो', 'kg'), { quantity: 0.25, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('aadha kilo', 'kg'), { quantity: 0.5, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('सवा किलो', 'kg'), { quantity: 1.25, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('डेढ़ किलो', 'kg'), { quantity: 1.5, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('paune do kilo', 'kg'), { quantity: 1.75, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('ढाई किलो', 'kg'), { quantity: 2.5, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('साढ़े तीन किलो', 'kg'), { quantity: 3.5, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('पाँच सौ ग्राम', 'kg'), { quantity: 500, unit: 'g' })
  assert.deepEqual(parseVoiceQuantity('एक किलो दो सौ ग्राम', 'kg'), { quantity: 1.2, unit: 'kg' })
  assert.deepEqual(parseVoiceQuantity('दो packet', 'piece'), { quantity: 2, unit: 'pack' })
  assert.equal(parseVoiceQuantity('थोड़ा सा', 'kg'), null)
})

test('Hindi prices accept numeric and spoken values without guessing unclear text', () => {
  assert.equal(parseVoicePrice('पचास रुपये'), 50)
  assert.equal(parseVoicePrice('₹45'), 45)
  assert.equal(parseVoicePrice('काफी कम'), null)
})

test('dictated decimal strings survive quantity, price and basic command normalization', () => {
  for (const quantity of [0.25, 0.5, 1.25, 1.5, 1.75, 2.5, 3.5]) {
    for (const raw of [String(quantity), `${quantity} kilo`])
      assert.deepEqual(parseVoiceQuantity(raw, 'kg'), { quantity, unit: 'kg' })
    assert.equal(parseVoicePrice(String(quantity)), quantity)
    const intent = basicCommand(`naya bill banao ${quantity} kg sugar 50.25 rupees kilo`)
    assert.equal(intent?.items[0]?.quantity, quantity)
    assert.equal(intent?.items[0]?.unitPrice, 50.25)
    assert.equal(intent?.requiresConfirmation, true)
  }
  assert.deepEqual(parseVoiceQuantity('१.२५ किलो', 'kg'), { quantity: 1.25, unit: 'kg' })
  assert.equal(parseVoicePrice('₹५०.२५'), 50.25)
})

test('all requested Hinglish fractional expressions work directly and inside billing commands', () => {
  for (const [expression, quantity] of [
    ['paav', 0.25],
    ['aadha', 0.5],
    ['sawa', 1.25],
    ['dedh', 1.5],
    ['paune do', 1.75],
    ['dhai', 2.5],
    ['sadhe teen', 3.5],
  ] as const) {
    assert.deepEqual(parseVoiceQuantity(`${expression} kilo`, 'kg'), { quantity, unit: 'kg' })
    assert.equal(
      basicCommand(`bill banao ${expression} kilo chini pachaas rupaye kilo`)?.items[0]?.quantity,
      quantity,
    )
  }
})

test('malformed, signed, nonfinite and ambiguous numeric strings are rejected', () => {
  for (const value of [
    '1..25',
    '1.2.5',
    '.25',
    '1,25',
    '1,000',
    '-1.25',
    '+1.25',
    '1 25',
    'Infinity',
    'NaN',
    '1e3',
  ]) {
    assert.equal(parseVoiceQuantity(value, 'kg'), null, value)
    assert.equal(parseVoicePrice(value), null, value)
    assert.equal(basicCommand(`bill banao ${value} kg sugar`)?.items.length || 0, 0, value)
  }
})

test('bill financial arithmetic uses exact decimal products and four-place half-up rounding', () => {
  assert.deepEqual(
    calculateBillAmounts(
      [
        { quantity: '0.1', unitPrice: '0.2' },
        { quantity: '0.7', unitPrice: '0.1' },
      ],
      '0.01',
    ),
    { lineTotals: [0.02, 0.07], subtotal: 0.09, discount: 0.01, total: 0.08 },
  )
  assert.equal(calculateBillAmounts([{ quantity: '0.0001', unitPrice: '0.5' }]).total, 0.0001)
  assert.equal(
    calculateBillAmounts([
      { quantity: 2, unitPrice: 50 },
      { quantity: 1, unitPrice: 40 },
    ]).total,
    140,
  )
  assert.equal(
    calculateBillAmounts([{ quantity: '0.25', unitPrice: '50', discount: '0.1' }], '0.2').total,
    12.2,
  )
  assert.equal(calculateBillAmounts([{ quantity: 1e-7, unitPrice: 1000 }]).total, 0.0001)
  assert.equal(calculateBillAmounts([{ quantity: 1, unitPrice: 2 }], 5).total, 0)
  assert.equal(calculateBillAmounts([{ quantity: 1, unitPrice: 1 }], '0.00005').total, 1)
  assert.throws(
    () => calculateBillAmounts([{ quantity: Infinity, unitPrice: 2 }]),
    /Invalid decimal/,
  )
})

test('signed stored decimal aggregates retain exact balances and refunds', () => {
  assert.equal(sumDecimalAmounts([0.1, 0.2, -0.1]), 0.2)
  assert.equal(sumDecimalAmounts([0.1, -0.3]), -0.2)
})
