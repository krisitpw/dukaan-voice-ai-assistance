import 'server-only'
import { randomUUID } from 'node:crypto'
import { ApiError } from '../api-error'
import type { MySQLStore } from '../mysql/store'
import { money, voicePeriodRange } from '../shop-utils'
import { productKey } from '../voice-products'
import { draftMissing, fieldsForDraft, parseDraftFields } from './action-fields'
import type { ShopCommand, CommandResult } from './commands'
import type { Conversation, Draft, VoiceUser } from './repository'
import type { VoiceNavigation } from './navigation'
import { customerPhone, customerPhoneCandidates } from '../customer-phone'

export async function extendedCommand(
  user: VoiceUser,
  input: ShopCommand,
  context: Conversation,
  store: MySQLStore,
): Promise<CommandResult | undefined> {
  const all = <C extends 'bills' | 'customers' | 'products' | 'expenses' | 'payments'>(
    collection: C,
    where = {},
  ) => store.find({ collection, user, overrideAccess: false, depth: 0, limit: 100, where })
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
    if (context.suspendedBill) {
      context.draft = context.suspendedBill
      context.suspendedBill = undefined
      context.draft.revision = ++context.revision
      return { response: 'ग्राहक का ड्राफ्ट रद्द किया। बिल सुरक्षित है।', draft: context.draft }
    }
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
    const range = voicePeriodRange(input.period)
    const summary = await store.businessInsights(user, range.from, range.to)
    const { sales, expenses, collections, dues, billCount, lowStock, lowStockCount, topProducts } =
      summary
    let productSales = summary.productSales
    if (input.analyticsView === 'products' && input.query) {
      const matches = await all('products', {
        or: [
          { name: { equals: input.query } },
          { name: { equals: productKey(input.query) } },
          { sku: { equals: input.query } },
        ],
      })
      if (matches.docs.length !== 1)
        return {
          response: 'सामान का सही नाम या SKU बताइए; एक स्पष्ट मिलान चाहिए।',
          draft: context.draft,
        }
      productSales = await store.productSales(user, range.from, range.to, matches.docs[0].id)
    }
    const data = { ...summary, productSales, period: input.period, range }
    const detail =
      input.analyticsView === 'products'
        ? productSales
            .map((p) => `${p.name}: ${p.quantity} ${p.unit}, ${money(p.sales)}`)
            .join('। ')
        : input.analyticsView === 'customers'
          ? summary.customerBalances.map((c) => `${c.name}: ${money(c.balance)}`).join('। ')
          : ''
    return {
      response: `${detail ? detail + '। ' : ''}बिक्री ${money(sales)}, ${billCount} बिल, वसूली ${money(collections)}, खर्च ${money(expenses)}, बकाया ${money(dues)}। औसत बिल ${money(data.averageBill)}। बिक्री घटा खर्च ${money(data.salesLessExpenses)} है; यह वास्तविक मुनाफा नहीं है। कम स्टॉक ${lowStockCount} सामान में है।${topProducts.length ? ` सबसे अधिक बिक्री: ${topProducts.map((p) => `${p.name} ${money(p.sales)}`).join('। ')}।` : ''}`,
      data,
      draft: context.draft,
    }
  }
  if (input.action === 'update_draft') {
    if (!context.draft) return { response: 'पहले बताइए कौन सा रिकॉर्ड बनाना या बदलना है।' }
    const changes = parseDraftFields(context.draft, input.fields || {})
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
    if (
      resource === 'customers' &&
      context.draft?.resource === 'bills' &&
      !context.draft.data.customer &&
      !context.suspendedBill
    ) {
      context.suspendedBill = structuredClone(context.draft)
      context.draft = undefined
    }
    if (context.draft && context.draft.resource !== resource)
      return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
    const fields = parseDraftFields({ resource }, input.fields || {})
    return finish({
      ...(context.draft || {}),
      resource,
      data: { ...(context.draft?.data || {}), ...fields },
      missing: [],
      revision: ++context.revision,
      summary: resource === 'customers' ? 'ग्राहक की जानकारी तैयार है' : 'सामान की जानकारी तैयार है',
    })
  }
  if (input.action === 'send_bill_whatsapp') {
    const bills = await all('bills', { invoiceNumber: { equals: input.query || '' } })
    if (bills.docs.length !== 1)
      return { response: 'सेव किए हुए बिल का पूरा नंबर बताइए।', draft: context.draft }
    return {
      response: 'WhatsApp भेजने से पहले बिल, ग्राहक और सहमति की समीक्षा करें।',
      navigation: navigate('bill-detail', bills.docs[0].id),
      deliveryBillId: bills.docs[0].id,
    }
  }
  if (input.action === 'cancel_bill') {
    if (context.draft) return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
    const bills = await all('bills', { invoiceNumber: { equals: input.query || '' } })
    if (bills.docs.length !== 1) return { response: 'रद्द करने के लिए बिल का पूरा नंबर बताइए।' }
    const bill = bills.docs[0],
      payments = await all('payments', { bill: { equals: bill.id } })
    if (bill.paymentStatus !== 'due' || payments.totalDocs)
      return { response: 'केवल बिना भुगतान वाला बिल रद्द कर सकते हैं। पहले भुगतान का निपटारा करें।' }
    return finish({
      resource: 'bills',
      operation: 'cancel_bill',
      recordId: bill.id,
      sourceUpdatedAt: bill.updatedAt,
      data: { notes: bill.notes || '' },
      revision: ++context.revision,
      missing: [],
      summary: `${bill.invoiceNumber} रद्द होगा और स्टॉक लौटेगा। पुष्टि करें`,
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
  const fields =
    resource === 'bills'
      ? ['id', 'invoiceNumber']
      : resource === 'products'
        ? ['id', 'name', 'sku', 'barcode']
        : resource === 'customers'
          ? ['id', 'name', 'phone']
          : ['id', 'description']
  const records = input.query
    ? await all(resource, {
        or: fields.flatMap((field) =>
          field === 'phone'
            ? customerPhoneCandidates(input.query!).map((phone) => ({ phone: { equals: phone } }))
            : [{ [field]: { equals: input.query } }],
        ),
      })
    : { docs: [] as any[] }
  const query = productKey(input.query || '')
  const matches = query
    ? records.docs.filter((record) => {
        const value = record as unknown as Record<string, unknown>
        return (
          [
            value.id,
            value.name,
            value.phone,
            value.sku,
            value.barcode,
            value.invoiceNumber,
            value.description,
          ].some((v) => v != null && productKey(String(v)) === query) ||
          (resource === 'customers' &&
            /^[+\d\s().-]+$/.test(input.query || '') &&
            customerPhone(String(value.phone || '')) === customerPhone(input.query!))
        )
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
  Object.assign(data, parseDraftFields({ resource, operation }, input.fields || {}))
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
