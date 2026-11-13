import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import ServiceIntegrationEditor from '../src/components/ServiceIntegrationEditor'
import {
  StockModule,
  CustomersModule,
  ExpensesModule,
} from '../src/components/shop/BusinessModules'
import SettingsModule from '../src/components/shop/SettingsModule'
import VoiceModule from '../src/components/shop/VoiceModule'
import { periodRange, csvCell } from '../src/lib/shop-utils'
import { parseVoiceIntent } from '../src/lib/voice-contract'
import { deepgramLanguage } from '../src/lib/speech-language'
test('Deepgram receives supported Hindi and English language codes', () => {
  assert.equal(deepgramLanguage('hi-IN'), 'hi')
  assert.equal(deepgramLanguage('HI-in'), 'hi')
  assert.equal(deepgramLanguage('en-IN'), 'en-IN')
  assert.equal(deepgramLanguage('multi'), 'multi')
})
test('dedicated integration forms expose correct fields without a model selector', () => {
  const wa = renderToStaticMarkup(
      <ServiceIntegrationEditor provider="whatsapp" onSaved={async () => {}} />,
    ),
    fb = renderToStaticMarkup(
      <ServiceIntegrationEditor provider="firebase" onSaved={async () => {}} />,
    )
  assert.match(wa, /Access token/)
  assert.match(wa, /Phone number ID/)
  assert.match(wa, /Meta app secret/)
  assert.doesNotMatch(wa, /name="model"/)
  assert.match(fb, /Service account JSON/)
  assert.match(fb, /Web app configuration JSON/)
  assert.doesNotMatch(fb, /Default model/)
  assert.match(fb, /localhost/)
})
test('stock, customers, expenses and settings expose their real workflows', () => {
  for (const markup of [
    renderToStaticMarkup(<StockModule header={null} />),
    renderToStaticMarkup(<CustomersModule header={null} onBill={() => {}} />),
    renderToStaticMarkup(<ExpensesModule header={null} />),
  ])
    assert.match(markup, /Add (product|customer|expense)/)
  const settings = renderToStaticMarkup(<SettingsModule header={null} />)
  for (const label of [
    'Language',
    'WhatsApp',
    'Invoice settings',
    'Local storage',
    'Backup',
    'Privacy',
  ])
    assert(settings.includes(label))
  const voice = renderToStaticMarkup(<VoiceModule header={null} onBill={() => {}} />)
  assert.match(voice, /Or type your command/)
  assert.match(voice, /class="waveform idle"/)
  assert.match(voice, /class="main-mic idle/)
  assert.match(voice, /Tap to speak/)
})
test('voice output cannot skip confirmation or submit invalid financial values', () => {
  const value = parseVoiceIntent({
    intent: 'create_bill',
    requiresConfirmation: false,
    items: [{ name: 'Rice', quantity: 1, unit: 'kg', unitPrice: null }],
  })
  assert.equal(value.requiresConfirmation, true)
  assert.equal(value.items[0].unitPrice, null)
  assert.throws(() =>
    parseVoiceIntent({
      intent: 'create_bill',
      items: [{ name: 'Rice', quantity: -1, unitPrice: 5 }],
    }),
  )
})
test('report periods use IST midnight and CSV text blocks spreadsheet formulas', () => {
  const range = periodRange('Day', new Date('2026-11-14T04:00:00Z'))
  assert.equal(range.from, '2026-11-13T18:30:00.000Z')
  assert.equal(csvCell('=IMPORTXML("x")'), '"\'=IMPORTXML(""x"")"')
  assert.equal(csvCell(-5), '-5')
})

test('voice silence gate finishes after speech, silence or a recording limit', async () => {
  const { RecordingSilenceGate } = await import('../src/lib/voice-recording')
  const gate = new RecordingSilenceGate(0)
  assert.equal(gate.observe(0, 1000), 'continue')
  assert.equal(gate.observe(0.1, 2000), 'continue')
  assert.equal(gate.observe(0, 3700), 'finish')
  assert.equal(new RecordingSilenceGate(0).observe(0, 9000), 'no_speech')
  assert.equal(new RecordingSilenceGate(0).observe(0.1, 45000), 'finish')
})

test('voice quantities preserve catalog units instead of multiplying stock mistakes', async () => {
  const { quantityInUnit } = await import('../src/lib/shop-utils')
  assert.equal(quantityInUnit(500, 'g', 'kg'), 0.5)
  assert.equal(quantityInUnit(1, 'l', 'ml'), 1000)
  assert.equal(quantityInUnit(2, 'piece', 'kg'), null)
  assert.equal(quantityInUnit(null, 'kg', 'kg'), '')
})

test('basic command mode is explicit, limited and never guesses money', async () => {
  const { basicCommand } = await import('../src/lib/basic-commands')
  assert.equal(basicCommand('Aaj ki bikri kitni hui?')?.intent, 'query_report')
  assert.equal(basicCommand('chini ka stock kitna hai')?.items[0].name, 'chini')
  const bill = basicCommand('naya bill banao')
  assert.equal(bill?.requiresConfirmation, true)
  assert.deepEqual(bill?.items, [])
  assert.equal(basicCommand('send 500 rupees to someone'), null)
})

test('shop commands respond to greetings and spoken Hindi without a language model', async () => {
  const { basicCommand } = await import('../src/lib/basic-commands')
  for (const text of ['hello', 'namaste', 'नमस्ते', 'help me']) {
    const result = basicCommand(text)
    assert.equal(result?.intent, 'unknown')
    assert.match(result?.notes || '', /Namaste/)
    assert.equal(result?.requiresConfirmation, false)
  }
  assert.equal(basicCommand('आज की बिक्री कितनी हुई')?.intent, 'query_report')
  assert.equal(basicCommand('this week sales')?.reportPeriod, 'Week')
  assert.equal(basicCommand('month report')?.reportPeriod, 'Month')
  assert.equal(basicCommand('yesterday sales')?.previousDay, true)
  assert.equal(basicCommand('last month sales'), null)
})

test('spoken expenses, payments and stock become safe review drafts', async () => {
  const { basicCommand } = await import('../src/lib/basic-commands')
  const expense = basicCommand('२०० रुपये डिलीवरी का खर्चा')!
  assert.equal(expense.intent, 'add_expense')
  assert.equal(expense.amount, 200)
  assert.equal(expense.requiresConfirmation, true)
  const payment = basicCommand('Ram ne 500 rupees diye')!
  assert.equal(payment.intent, 'record_payment')
  assert.equal(payment.customer.name, 'ram')
  assert.equal(payment.amount, 500)
  assert.equal(payment.requiresConfirmation, true)
  const stock = basicCommand('500 ग्राम चीनी स्टॉक में जोड़ो')!
  assert.equal(stock.intent, 'adjust_stock')
  assert.deepEqual(stock.items[0], { name: 'चीनी', quantity: 500, unit: 'g', unitPrice: null })
  assert.equal(stock.requiresConfirmation, true)
  for (const text of ['record -500 expense', 'do not add stock', '500 रुपये भेजो'])
    assert.equal(basicCommand(text), null)
  assert.equal(basicCommand('Ram ne two hundred rupees diye')?.amount, null)
})

test('bill dictation preserves requested quantities and leaves prices for catalog review', async () => {
  const { basicCommand } = await import('../src/lib/basic-commands')
  const bill = basicCommand('Ram ka bill banao 2 kg chawal aur 1 kg chini')!
  assert.equal(bill.intent, 'create_bill')
  assert.equal(bill.customer.name, 'ram')
  assert.deepEqual(
    bill.items.map((item) => [item.name, item.quantity, item.unitPrice]),
    [
      ['chawal', 2, null],
      ['chini', 1, null],
    ],
  )
  assert.equal(bill.requiresConfirmation, true)
})

test('Hinglish recognition and grocery names use the right language without changing playback locale', async () => {
  const { voiceLanguages } = await import('../src/lib/speech-language')
  const { productKey } = await import('../src/lib/voice-products')
  assert.equal(deepgramLanguage(voiceLanguages('hinglish').recognition), 'multi')
  assert.equal(voiceLanguages('hinglish').playback, 'hi-IN')
  assert.equal(voiceLanguages('en').recognition, 'en-IN')
  assert.equal(deepgramLanguage(voiceLanguages('hi').recognition), 'hi')
  assert.equal(productKey('चीनी'), productKey('Sugar'))
  assert.equal(productKey('Basmati Chawal'), productKey('Basmati Rice'))
})
