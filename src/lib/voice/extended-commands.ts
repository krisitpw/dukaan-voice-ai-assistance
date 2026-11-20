import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError } from '../api-error'
import type { MySQLStore } from '../mysql/store'
import { money, periodRange } from '../shop-utils'
import { productKey } from '../voice-products'
import { draftMissing, fieldsForDraft } from './action-fields'
import type { ShopCommand, CommandResult } from './commands'
import type { Conversation, Draft, VoiceUser } from './repository'
import type { VoiceNavigation } from './navigation'

export async function extendedCommand(
  user: VoiceUser,
  input: ShopCommand,
  context: Conversation,
  store: MySQLStore,
): Promise<CommandResult | undefined> {
  const all = <C extends 'bills' | 'customers' | 'products' | 'expenses' | 'payments'>(
    collection: C,
    where = {},
  ) => store.find({ collection, user, overrideAccess: false, depth: 0, pagination: false, where })
  const navigate = (screen: VoiceNavigation['screen'], id?: string) => {
    const navigation: VoiceNavigation = { screen, ...(id ? { id } : {}), requestId: randomUUID() }
    context.navigation = navigation
    return navigation
  }
  const finish = (draft: Draft) => {
    context.pendingEdit = undefined
    draft.missing = draftMissing(draft)
    context.draft = draft
    return {
      response: draft.missing.length
        ? `कुछ जानकारी बाकी है: ${draft.missing.join('। ')}`
        : `${draft.summary}। सेव करने के लिए पुष्टि करें।`,
      draft,
      navigation: navigate('voice'),
    }
  }
  if (input.action === 'cancel_draft') {
    context.pendingEdit = undefined
    context.draft = undefined
    context.revision++
    return { response: 'ड्राफ्ट रद्द कर दिया। कोई रिकॉर्ड नहीं बदला।', draft: null }
  }
  if (input.action === 'request_save')
    return {
      response: context.draft
        ? 'इस ड्राफ्ट को सेव करने की पुष्टि करें।'
        : 'अभी कोई ड्राफ्ट नहीं है। पहले जानकारी बताइए।',
      draft: context.draft,
      confirmationRequested: Boolean(context.draft),
    }
  if (input.action === 'navigate' || input.action === 'open_bill_history') {
    context.pendingEdit = undefined
    const screen = input.action === 'open_bill_history' ? 'bills' : input.screen
    if (!screen) return { response: 'कौन सा पेज खोलना है?' }
    if (screen === 'invoice' || screen === 'bill-detail') {
      const result = await all('bills', { invoiceNumber: { equals: input.query || '' } })
      if (result.docs.length !== 1) return { response: 'बिल का पूरा नंबर बताइए।' }
      return {
        response: `${result.docs[0].invoiceNumber} खोल दिया।`,
        navigation: navigate(screen, result.docs[0].id),
      }
    }
    return { response: `${screen} खोल दिया। बातचीत जारी है।`, navigation: navigate(screen) }
  }
  if (input.action === 'insights' || input.action === 'report') {
    const { requireFeature } = await import('../subscriptions')
    await requireFeature(
      typeof user.shop === 'object' ? user.shop!.id : user.shop!,
      'reportsEnabled',
      store,
    )
    const range = periodRange(input.period)
    const [billResult, expenseResult, productResult, paymentResult] = await Promise.all([
      all('bills', {
        createdAt: { greater_than_equal: range.from, less_than_equal: range.to },
        paymentStatus: { not_equals: 'cancelled' },
      }),
      all('expenses', {
        expenseDate: { greater_than_equal: range.from, less_than_equal: range.to },
      }),
      all('products'),
      all('payments'),
    ])
    const bills = billResult.docs.filter((bill) => bill.paymentStatus !== 'cancelled')
    const sales = bills.reduce((sum, bill) => sum + Number(bill.total || 0), 0)
    const expenses = expenseResult.docs.reduce((sum, expense) => sum + Number(expense.amount), 0)
    const dues = bills.reduce((sum, bill) => sum + Number(bill.balanceDue || 0), 0)
    const initialCollections = bills.reduce((sum, bill) => {
      const allocated = paymentResult.docs
        .filter((payment) => payment.bill === bill.id)
        .reduce(
          (total, payment) =>
            total + (payment.direction === 'refunded' ? -1 : 1) * Number(payment.amount),
          0,
        )
      return sum + Math.max(0, Number(bill.total || 0) - Number(bill.balanceDue || 0) - allocated)
    }, 0)
    const collections =
      initialCollections +
      paymentResult.docs
        .filter(
          (payment) =>
            Date.parse(payment.paidAt) >= Date.parse(range.from) &&
            Date.parse(payment.paidAt) <= Date.parse(range.to),
        )
        .reduce(
          (sum, payment) =>
            sum + (payment.direction === 'refunded' ? -1 : 1) * Number(payment.amount),
          0,
        )
    const lowStock = productResult.docs.filter(
      (product) => product.active && product.stock <= Number(product.lowStockAt ?? 5),
    )
    const sold = new Map<string, { name: string; unit: string; quantity: number; sales: number }>()
    for (const bill of bills)
      for (const item of bill.items || []) {
        const key = `${item.name}:${item.unit}`
        const row = sold.get(key) || { name: item.name, unit: item.unit, quantity: 0, sales: 0 }
        row.quantity += Number(item.quantity)
        row.sales += Math.max(
          0,
          Number(item.quantity) * Number(item.unitPrice) - Number(item.discount || 0),
        )
        sold.set(key, row)
      }
    const topProducts = [...sold.values()].sort((a, b) => b.sales - a.sales).slice(0, 5)
    const data = {
      period: input.period,
      range,
      sales,
      expenses,
      collections,
      dues,
      billCount: bills.length,
      averageBill: bills.length ? sales / bills.length : 0,
      salesLessExpenses: sales - expenses,
      lowStock: lowStock.map(({ name, stock, unit }) => ({ name, stock, unit })),
      topProducts,
    }
    return {
      response: `बिक्री ${money(sales)}, ${bills.length} बिल, वसूली ${money(collections)}, खर्च ${money(expenses)}, बकाया ${money(dues)}। औसत बिल ${money(data.averageBill)}। बिक्री घटा खर्च ${money(data.salesLessExpenses)} है; यह वास्तविक मुनाफा नहीं है। कम स्टॉक ${lowStock.length} सामान में है।${topProducts.length ? ` सबसे अधिक बिक्री: ${topProducts.map((p) => `${p.name} ${money(p.sales)}`).join('। ')}।` : ''}`,
      data,
      draft: context.draft,
    }
  }
  if (input.action === 'update_draft') {
    if (!context.draft) return { response: 'पहले बताइए कौन सा रिकॉर्ड बनाना या बदलना है।' }
    const changes = fieldsForDraft(context.draft)
      .strict()
      .parse(input.fields || {})
    const draft = {
      ...context.draft,
      data: { ...context.draft.data, ...changes },
      revision: ++context.revision,
      summary: 'ड्राफ्ट की जानकारी बदल दी है',
    }
    return finish(draft)
  }
  if (input.action === 'draft_customer' || input.action === 'draft_product') {
    const resource = input.action === 'draft_customer' ? 'customers' : 'products'
    if (context.draft && context.draft.resource !== resource)
      return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
    const fields = fieldsForDraft({ resource })
      .strict()
      .parse(input.fields || {})
    return finish({
      ...(context.draft || {}),
      resource,
      data: { ...(context.draft?.data || {}), ...fields },
      missing: [],
      revision: ++context.revision,
      summary: resource === 'customers' ? 'ग्राहक की जानकारी तैयार है' : 'सामान की जानकारी तैयार है',
    })
  }
  if (input.action !== 'edit_record') return undefined
  const resource = input.resource
  if (!resource) return { response: 'किस रिकॉर्ड में बदलाव करना है?' }
  if (resource === 'payments' || resource === 'inventory-movements')
    return {
      response:
        'पुरानी भुगतान या स्टॉक एंट्री बदली नहीं जाती। सही राशि की नई भुगतान या स्टॉक समायोजन एंट्री बनाएँ।',
      draft: context.draft,
    }
  if (context.draft) return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
  const records = await all(resource)
  const query = productKey(input.query || '')
  const matches = query
    ? records.docs.filter((record) => {
        const value = record as unknown as Record<string, unknown>
        return [
          value.id,
          value.name,
          value.phone,
          value.sku,
          value.invoiceNumber,
          value.description,
        ].some((v) => v != null && productKey(String(v)) === query)
      })
    : []
  if (matches.length !== 1) {
    context.pendingEdit = { resource }
    return {
      response: matches.length
        ? 'एक से अधिक रिकॉर्ड मिले। सही नाम, फोन या पूरा बिल नंबर बताइए।'
        : 'रिकॉर्ड नहीं मिला। पूरा नाम, फोन, SKU या बिल नंबर बताइए।',
    }
  }
  const record = matches[0] as unknown as Record<string, unknown>
  let operation: Draft['operation'] = 'update'
  if (resource === 'bills' && record.paymentStatus === 'due') {
    const payments = await all('payments', { bill: { equals: record.id } })
    if (payments.docs.length)
      return { response: 'इस बिल से भुगतान जुड़ा है। आइटम बदलने से पहले उसके भुगतान का निपटारा करें।' }
    operation = 'replace_bill'
  }
  if (resource === 'bills' && record.paymentStatus === 'cancelled')
    return { response: 'रद्द बिल नहीं बदल सकते। नया बिल बनाइए।' }
  const schema = fieldsForDraft({ resource, operation })
  const allowed = Object.keys(schema.shape)
  const data = Object.fromEntries(
    allowed.filter((key) => record[key] !== undefined).map((key) => [key, record[key]]),
  )
  if (resource === 'bills' && operation === 'replace_bill') {
    data.items = (record.items as Record<string, unknown>[]).map((item) =>
      Object.fromEntries(
        ['name', 'product', 'quantity', 'unit', 'unitPrice', 'discount']
          .filter((key) => item[key] !== undefined)
          .map((key) => [key, item[key]]),
      ),
    )
  }
  Object.assign(data, schema.strict().parse(input.fields || {}))
  if (!record.updatedAt)
    throw new ApiError(
      409,
      'RECORD_VERSION_REQUIRED',
      'यह रिकॉर्ड अभी संपादित नहीं किया जा सकता। उसे फिर से खोलें।',
    )
  return finish({
    resource,
    operation,
    recordId: String(record.id),
    sourceUpdatedAt: new Date(String(record.updatedAt)).toISOString(),
    data,
    missing: [],
    revision: ++context.revision,
    summary:
      operation === 'replace_bill'
        ? `बिल ${record.invoiceNumber} का संशोधित ड्राफ्ट तैयार है। पुष्टि पर पुराना बिल रद्द होगा और नया नंबर बनेगा`
        : `${String(record.name || record.invoiceNumber || record.description)} में बदलाव तैयार है`,
  })
}
