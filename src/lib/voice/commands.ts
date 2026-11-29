import 'server-only'
import { z } from 'zod'
import { productKey } from '../voice-products'
import { money, quantityInUnit } from '../shop-utils'
import { getStore, type MySQLStore, type Where } from '../mysql/store'
import type { VoiceUser, Conversation, Draft } from './repository'
import { parseVoicePrice, parseVoiceQuantity } from './quantity'
import {
  draftMissing,
  parseDraftFields,
  recordChangesSchema,
  voiceResources,
} from './action-fields'
import { voiceScreens, type VoiceNavigation } from './navigation'
import { extendedCommand } from './extended-commands'
import { calculateBillAmounts } from '../bill-calculations'
import { customerPhone, customerPhoneCandidates } from '../customer-phone'
export const commandSchema = z
  .object({
    action: z.enum([
      'chat',
      'open_create_bill',
      'open_billing_module',
      'open_bill_history',
      'draft_bill',
      'add_bill_items',
      'add_custom_item',
      'remove_bill_item',
      'update_bill_item',
      'set_bill_customer',
      'apply_bill_discount',
      'remove_bill_discount',
      'get_bill_total',
      'get_bill_summary',
      'clear_bill',
      'draft_expense',
      'draft_payment',
      'draft_stock',
      'search_customer',
      'search_product',
      'stock',
      'dues',
      'report',
      'low_stock',
      'navigate',
      'insights',
      'draft_customer',
      'draft_product',
      'edit_record',
      'update_draft',
      'request_save',
      'cancel_draft',
      'cancel_bill',
      'send_bill_whatsapp',
    ]),
    response: z.string().max(1000).optional(),
    query: z.string().max(180).optional(),
    customerName: z.string().max(140).optional(),
    customApproved: z.boolean().default(false),
    screen: z.enum(voiceScreens).optional(),
    resource: z.enum(voiceResources).optional(),
    fields: recordChangesSchema.optional(),
    items: z
      .array(
        z
          .object({
            name: z.string().min(1).max(180),
            quantity: z
              .union([z.number().positive(), z.string().trim().min(1).max(80)])
              .nullable()
              .default(null),
            unit: z.enum(['kg', 'g', 'l', 'ml', 'piece', 'pack', 'box']).default('piece'),
            unitPrice: z
              .union([z.number().nonnegative(), z.string().trim().min(1).max(80)])
              .nullable()
              .default(null),
          })
          .strict(),
      )
      .max(50)
      .default([]),
    amount: z.number().positive().nullable().optional(),
    period: z.enum(['Day', 'Yesterday', 'Week', 'Month', 'ThisWeek', 'ThisMonth']).default('Day'),
    analyticsView: z.enum(['overview', 'products', 'customers']).default('overview'),
    direction: z.enum(['add', 'remove']).default('add'),
  })
  .strict()
export type ShopCommand = z.infer<typeof commandSchema>
export type CommandResult = {
  response: string
  draft?: Draft | null
  navigation?: VoiceNavigation | 'bills'
  data?: unknown
  deliveryBillId?: string
  confirmationRequested?: boolean
}
function checkBillDraft(draft: Draft) {
  draft.missing = draftMissing(draft)
  if (draft.data.customerName && !draft.data.customer && !draft.data.customerDetails)
    draft.missing.push('मौजूदा ग्राहक चुनें, नए ग्राहक का नाम और मोबाइल भरें, या वॉक-इन ग्राहक चुनें।')
  return draft
}
export async function runCommand(
  user: VoiceUser,
  command: ShopCommand,
  context: Conversation,
  store: MySQLStore,
): Promise<CommandResult> {
  const input = commandSchema.parse(command),
    find = <C extends 'products' | 'customers' | 'bills' | 'expenses' | 'payments'>(
      collection: C,
      where: Where = {},
    ) => {
      if (collection === 'products' && !Object.keys(where).length) {
        const keys = input.items.map((item) => item.name).filter(Boolean)
        if (input.query) keys.push(input.query)
        if (keys.length)
          where = {
            or: keys.flatMap((key) => [
              {
                name: {
                  [['stock', 'search_product'].includes(input.action) ? 'starts_with' : 'equals']:
                    key,
                },
              },
              {
                name: {
                  [['stock', 'search_product'].includes(input.action) ? 'starts_with' : 'equals']:
                    productKey(key),
                },
              },
              {
                sku: {
                  [['stock', 'search_product'].includes(input.action) ? 'starts_with' : 'equals']:
                    key,
                },
              },
              { barcode: { equals: key } },
            ]),
          }
      }
      return store.find({
        collection,
        pagination: true,
        limit: 100,
        where,
        user,
        overrideAccess: false,
        depth: 0,
      })
    }
  const extended = await extendedCommand(user, input, context, store)
  if (extended) return extended
  if (input.action === 'add_custom_item' && !input.customApproved)
    return {
      response:
        'यह कैटलॉग का सामान नहीं है। कस्टम नाम, मात्रा और कीमत की स्पष्ट मंजूरी दें; फिर बिल की समीक्षा करके सेव करें।',
      draft: context.draft,
    }
  if (input.action !== 'edit_record') context.pendingEdit = undefined
  if (
    context.draft &&
    context.draft.resource !== 'bills' &&
    [
      'open_create_bill',
      'open_billing_module',
      'add_bill_items',
      'add_custom_item',
      'remove_bill_item',
      'update_bill_item',
      'set_bill_customer',
      'apply_bill_discount',
      'remove_bill_discount',
    ].includes(input.action)
  )
    return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
  if (
    context.draft &&
    input.action.startsWith('draft_') &&
    !(
      (input.action === 'draft_bill' && context.draft.resource === 'bills') ||
      (input.action === 'draft_expense' && context.draft.resource === 'expenses') ||
      (input.action === 'draft_payment' && context.draft.resource === 'payments') ||
      (input.action === 'draft_stock' && context.draft.resource === 'inventory-movements')
    )
  )
    return { response: 'पहले मौजूदा ड्राफ्ट सेव या रद्द करें।', draft: context.draft }
  if (
    context.draft?.resource === 'bills' &&
    context.draft.operation === 'update' &&
    ![
      'chat',
      'report',
      'stock',
      'dues',
      'low_stock',
      'search_customer',
      'search_product',
      'get_bill_total',
      'get_bill_summary',
    ].includes(input.action)
  )
    return {
      response:
        'भुगतान वाले बिल में केवल ग्राहक का नाम या नोट बदल सकते हैं। आइटम और कुल राशि बदलने के लिए भुगतान का निपटारा आवश्यक है।',
      draft: context.draft,
    }
  if (input.action === 'chat')
    return { response: input.response || 'जी, बताइए।', draft: context.draft }
  if (['stock', 'search_product', 'low_stock'].includes(input.action)) {
    const products = await find(
      'products',
      input.action === 'low_stock'
        ? { active: { equals: true }, stock: { less_than_equal_field: 'lowStockAt' } }
        : {},
    )
    const docs =
      input.action === 'low_stock'
        ? products.docs
        : products.docs.filter(
            (product) =>
              productKey(product.name).includes(productKey(input.query || '')) ||
              productKey(product.sku) === productKey(input.query || ''),
          )
    return {
      response: docs.length
        ? docs
            .slice(0, 10)
            .map(
              (product) =>
                `${product.name}: ${product.stock} ${product.unit}, ${money(product.salePrice)}`,
            )
            .join('। ')
        : 'यह सामान नहीं मिला। नाम दोबारा बताइए।',
      data: docs.slice(0, 20),
    }
  }
  const customerQuery = input.customerName || input.query || ''
  const customers = customerQuery
    ? await find('customers', {
        or: [
          {
            name: {
              [input.action === 'search_customer' ? 'starts_with' : 'equals']: customerQuery,
            },
          },
          ...customerPhoneCandidates(customerQuery).map((phone) => ({ phone: { equals: phone } })),
        ],
      })
    : { docs: [] as any[] }
  const name = input.customerName || input.query || '',
    matches = customers.docs.filter((customer) => {
      const normalizedName = name.normalize('NFKC').trim().toLowerCase()
      return (
        customer.name.normalize('NFKC').trim().toLowerCase() === normalizedName ||
        (/^[+\d\s().-]+$/.test(name) &&
          customerPhone(String(customer.phone || '')) === customerPhone(name))
      )
    })
  const customer = matches.length === 1 ? matches[0] : undefined
  const currentBill = context.draft?.resource === 'bills' ? context.draft : undefined
  if (input.action === 'open_bill_history') {
    context.navigation = 'bills'
    return { response: 'बिल हिस्ट्री खोल रहा हूँ।', navigation: 'bills' as const }
  }
  if (input.action === 'open_create_bill' || input.action === 'open_billing_module') {
    const draft: Draft = currentBill || {
      resource: 'bills',
      data: { items: [], discount: 0, paymentMethod: 'cash', paymentStatus: 'due' },
      missing: ['ग्राहक और बिल के सामान बताइए।'],
      revision: ++context.revision,
      summary: 'नया बिल खोल दिया। ग्राहक और सामान बताइए।',
    }
    context.draft = draft
    return { response: draft.summary, draft }
  }
  if (input.action === 'get_bill_summary') {
    if (input.query !== 'last' && currentBill) {
      const { total } = calculateBillAmounts(
        (currentBill.data.items || []) as any[],
        Number(currentBill.data.discount || 0),
      )
      return {
        response: `अभी का ड्राफ्ट ${currentBill.data.customerName || 'वॉक-इन ग्राहक'} के लिए है। कुल ${money(total)}। यह अभी सेव नहीं हुआ है।`,
        draft: currentBill,
      }
    }
    if (context.lastSaved?.resource !== 'bills')
      return {
        response: 'इस बातचीत में अभी किसी बिल के सेव होने की जानकारी नहीं है।',
        draft: context.draft,
      }
    const bill = await store.findByID({
      collection: 'bills',
      id: context.lastSaved.recordId,
      user,
      overrideAccess: false,
      depth: 1,
    })
    const customerName =
      bill.customerName ||
      (typeof bill.customer === 'object' ? bill.customer?.name : null) ||
      'वॉक-इन ग्राहक'
    return {
      response: `बिल ${bill.invoiceNumber || ''} ${customerName} के नाम से बना है। कुल ${money(Number(bill.total || 0))}।`,
      data: { billId: bill.id, invoiceNumber: bill.invoiceNumber, customerName, total: bill.total },
      draft: context.draft,
    }
  }
  if (input.action === 'get_bill_total') {
    if (!currentBill) return { response: 'अभी कोई बिल तैयार नहीं है। किस ग्राहक का बिल बनाना है?' }
    const items = (currentBill.data.items || []) as any[],
      { total } = calculateBillAmounts(items, Number(currentBill.data.discount || 0))
    return {
      response: `अभी बिल का कुल ${money(total)} है।`,
      draft: currentBill,
    }
  }
  if (input.action === 'clear_bill') {
    context.draft = undefined
    return { response: 'ठीक है, मौजूदा ड्राफ्ट बिल साफ़ कर दिया है। कोई बिल सेव नहीं हुआ।' }
  }
  if (input.action === 'set_bill_customer') {
    if (currentBill && /^(?:walk[ -]?in|वॉक[ -]?इन)$/i.test(name.trim())) {
      const next = checkBillDraft({
        ...currentBill,
        data: { ...currentBill.data, customer: null, customerName: '', customerDetails: null },
        revision: ++context.revision,
        summary: 'वॉक-इन ग्राहक चुन लिया।',
      })
      context.draft = next
      return { response: next.summary, draft: next }
    }
    if (matches.length > 1)
      return {
        response: `एक से अधिक ग्राहक मिले: ${matches
          .map((item) => `${item.name} (${item.phone})`)
          .slice(0, 5)
          .join('। ')}। सही ग्राहक का नाम या मोबाइल बताइए।`,
        draft: currentBill,
      }
    if (!customer)
      return {
        response: `${name} नाम का ग्राहक नहीं मिला। क्या नया ग्राहक जोड़ना है या वॉक-इन ग्राहक के रूप में जारी रखें?`,
        draft: currentBill,
      }
    if (!currentBill) {
      const next: Draft = {
        resource: 'bills',
        data: {
          customer: customer.id,
          customerName: customer.name,
          items: [],
          discount: 0,
          paymentMethod: 'cash',
          paymentStatus: 'due',
        },
        missing: ['बिल में कौन सा सामान जोड़ना है?'],
        revision: ++context.revision,
        summary: `${customer.name} के लिए बिल शुरू किया। कौन-कौन से सामान जोड़ने हैं?`,
      }
      context.draft = next
      return { response: next.summary, draft: next }
    }
    const next: Draft = {
      ...currentBill,
      data: {
        ...currentBill.data,
        customer: customer.id,
        customerName: customer.name,
        customerDetails: null,
      },
      missing: currentBill.missing.filter((message) => !message.startsWith('ग्राहक नहीं मिला')),
      revision: ++context.revision,
      summary: `${customer.name} के बिल में सामान बताइए।`,
    }
    context.draft = checkBillDraft(next)
    return { response: next.summary, draft: next }
  }
  if (input.action === 'apply_bill_discount') {
    if (!currentBill) return { response: 'पहले बिल का ड्राफ्ट शुरू करें।' }
    const discount = parseVoicePrice(input.amount)
    if (discount === null)
      return { response: 'डिस्काउंट की रकम स्पष्ट नहीं हुई। रुपये में बताइए।', draft: currentBill }
    const next: Draft = {
      ...currentBill,
      data: { ...currentBill.data, discount },
      revision: ++context.revision,
      summary: `${money(discount)} डिस्काउंट लगाया।`,
    }
    context.draft = checkBillDraft(next)
    return { response: next.summary, draft: next }
  }
  if (input.action === 'remove_bill_discount') {
    if (!currentBill) return { response: 'पहले बिल का ड्राफ्ट शुरू करें।' }
    const next: Draft = {
      ...currentBill,
      data: { ...currentBill.data, discount: 0 },
      revision: ++context.revision,
      summary: 'डिस्काउंट हटा दिया है।',
    }
    context.draft = checkBillDraft(next)
    return { response: next.summary, draft: next }
  }
  if (input.action === 'update_bill_item') {
    if (!currentBill) return { response: 'पहले बिल का ड्राफ्ट शुरू करें।' }
    const items = ((currentBill.data.items || []) as any[]).map((item) => ({ ...item })),
      key = productKey(input.query || input.items[0]?.name || ''),
      matchesByName = items.filter((item) => productKey(item.name) === key)
    if (!key || matchesByName.length !== 1)
      return {
        response:
          matchesByName.length > 1
            ? 'इस नाम के कई आइटम हैं। किस लाइन को बदलना है, बताइए।'
            : 'बिल में वह आइटम नहीं मिला। उसका नाम दोबारा बताइए।',
        draft: currentBill,
      }
    const change = input.items[0]
    if (change?.quantity != null) {
      const quantity = parseVoiceQuantity(change.quantity, change.unit)
      if (!quantity) return { response: 'मात्रा स्पष्ट नहीं हुई। फिर से बताइए।', draft: currentBill }
      matchesByName[0].quantity = quantityInUnit(
        quantity.quantity,
        quantity.unit,
        matchesByName[0].unit,
      )
      if (matchesByName[0].quantity === null)
        return {
          response: `मात्रा की इकाई ${matchesByName[0].unit} से मेल नहीं खाती।`,
          draft: currentBill,
        }
    }
    if (change?.unitPrice != null) {
      const price = parseVoicePrice(change.unitPrice)
      if (price === null) return { response: 'कीमत स्पष्ट नहीं हुई। रुपये में बताइए।', draft: currentBill }
      const factor = quantityInUnit(1, change.unit, matchesByName[0].unit)
      if (factor === null)
        return {
          response: `कीमत की इकाई ${matchesByName[0].unit} से मेल नहीं खाती।`,
          draft: currentBill,
        }
      matchesByName[0].unitPrice = price / Number(factor)
    }
    const next: Draft = {
      ...currentBill,
      data: { ...currentBill.data, items },
      revision: ++context.revision,
      summary: 'आइटम अपडेट कर दिया है।',
    }
    context.draft = checkBillDraft(next)
    next.summary = next.missing.length
      ? next.missing[0]
      : `${matchesByName[0].name}: ${matchesByName[0].quantity} ${matchesByName[0].unit}, ${money(Number(matchesByName[0].unitPrice))} प्रति ${matchesByName[0].unit}। कुल ${money(calculateBillAmounts(items, Number(next.data.discount || 0)).total)}। सेव करने से पहले पुष्टि करें।`
    return { response: next.summary, draft: next }
  }
  if (input.action === 'search_customer') {
    const docs = customers.docs.filter(
      (customer) =>
        customerPhone(String(customer.phone || '')) === customerPhone(customerQuery) ||
        customer.name
          .normalize('NFKC')
          .trim()
          .toLowerCase()
          .includes(customerQuery.normalize('NFKC').trim().toLowerCase()),
    )
    return {
      response: docs.length
        ? docs
            .slice(0, 10)
            .map((customer) => customer.name)
            .join('। ')
        : 'ग्राहक नहीं मिला।',
      data: docs.slice(0, 20).map((customer) => ({ id: customer.id, name: customer.name })),
    }
  }
  if (input.action === 'dues') {
    if (!customer) return { response: 'किस ग्राहक का बकाया देखना है? पूरा नाम बताइए।' }
    const rows = await store.customerOutstanding(user, customer.id)
    const balance = rows[0]?.balance || 0
    return {
      response: `${customer.name} का बकाया ${money(balance)} है।`,
      data: { customer: customer.name, balance },
    }
  }
  let draft: Draft
  if (
    ['draft_bill', 'add_bill_items', 'add_custom_item', 'remove_bill_item'].includes(input.action)
  ) {
    const previous = currentBill
    const items: any[] = [...((previous?.data.items || []) as any[])]
    if (input.action === 'remove_bill_item') {
      const key = productKey(input.query || input.items[0]?.name || '')
      if (!key) return { response: 'कौन सा सामान हटाना है?' }
      const matches = items.filter((item) => productKey(item.name) === key)
      if (matches.length > 1)
        return { response: 'इस नाम के कई आइटम हैं। किस लाइन को हटाना है?', draft: previous }
      const kept = items.filter((item) => productKey(item.name) !== key)
      if (kept.length === items.length)
        return { response: 'बिल में वह आइटम नहीं मिला। उसका नाम दोबारा बताइए।', draft: previous }
      items.splice(0, items.length, ...kept)
    } else {
      if (items.length + input.items.length > 300)
        return {
          response: 'एक बिल में अधिकतम 300 आइटम रख सकते हैं। इस बिल की समीक्षा करें या अलग बिल शुरू करें।',
          draft: previous,
        }
      const products = await find('products')
      for (const item of input.items) {
        const matching =
          input.action === 'add_custom_item'
            ? []
            : products.docs.filter((product) => {
                if (!product.active) return false
                const productName = productKey(product.name),
                  itemName = productKey(item.name)
                return (
                  productName === itemName ||
                  productKey(product.sku) === itemName ||
                  productKey(product.barcode || '') === itemName ||
                  productName.includes(itemName) ||
                  itemName.includes(productName)
                )
              })
        if (matching.length > 1)
          return {
            response: `एक से अधिक सामान मिले: ${matching
              .slice(0, 5)
              .map((product) => product.name)
              .join('। ')}। सही सामान बताइए।`,
            draft: previous,
          }
        const product = matching.length === 1 ? matching[0] : undefined
        if (!product && input.action !== 'add_custom_item')
          return {
            response: `${item.name} कैटलॉग में नहीं मिला। क्या इसे कस्टम आइटम के रूप में जोड़ना है?`,
            draft: previous,
          }
        const spokenQuantity = parseVoiceQuantity(item.quantity, item.unit),
          sourceUnit = spokenQuantity?.unit || item.unit,
          quantity = spokenQuantity
            ? product
              ? quantityInUnit(spokenQuantity.quantity, sourceUnit, product.unit)
              : spokenQuantity.quantity
            : null
        if (product && spokenQuantity && quantity === null)
          return {
            response: `${item.name} की बताई हुई इकाई ${product.unit} से मेल नहीं खाती। सही इकाई बताइए।`,
            draft: previous,
          }
        const spokenPrice = parseVoicePrice(item.unitPrice)
        items.push({
          name: product ? product.name : item.name,
          product: product?.id || null,
          unit: product?.unit || sourceUnit,
          quantity: quantity ?? null,
          unitPrice:
            spokenPrice !== null && product && spokenQuantity && sourceUnit !== product.unit
              ? spokenPrice / Number(quantityInUnit(1, spokenQuantity!.unit, product.unit))
              : (spokenPrice ?? product?.salePrice ?? null),
        })
      }
    }
    const data: Record<string, unknown> = {
      ...(previous?.data || {}),
      items,
      paymentMethod: previous?.data.paymentMethod || 'cash',
      paymentStatus: previous?.data.paymentStatus || 'due',
      discount: previous?.data.discount || 0,
    }
    if (input.customerName) {
      const entered = data.customerDetails as { name?: string } | undefined
      const sameEntered =
        entered?.name?.normalize('NFKC').trim().toLowerCase() ===
        input.customerName.normalize('NFKC').trim().toLowerCase()
      if (sameEntered) {
        data.customerName = entered!.name
        data.customer = null
      } else {
        if (matches.length > 1)
          return {
            response: `एक से अधिक ग्राहक मिले: ${matches
              .map((item) => `${item.name} (${item.phone})`)
              .slice(0, 5)
              .join('। ')}। सही ग्राहक का नाम या मोबाइल बताइए।`,
            draft: previous,
          }
        data.customerName = input.customerName
        data.customer = customer?.id || null
        data.customerDetails = null
      }
    }
    const missing: string[] = []
    if (!items.length) missing.push('बिल में कौन सा सामान जोड़ना है?')
    if (input.customerName && !matches.length && !data.customerDetails)
      missing.push('ग्राहक नहीं मिला। मौजूदा ग्राहक चुनें या वॉक-इन के लिए ग्राहक का नाम साफ़ करें।')
    if (items.some((item) => !item.quantity || item.unitPrice === null || item.unitPrice === ''))
      missing.push('हर सामान की मात्रा और कीमत बताइए।')
    const { total, lineTotals } = calculateBillAmounts(items, Number(data.discount || 0))
    draft = {
      ...(previous || {}),
      resource: 'bills',
      data,
      missing,
      revision: ++context.revision,
      summary: missing.length
        ? missing[0]
        : `${items.map((item, index) => `${item.name} ${money(lineTotals[index])}`).join('। ')}। कुल ${money(total)}। क्या आप इसे सेव करना चाहते हैं?`,
    }
  } else if (input.action === 'draft_expense') {
    draft = {
      resource: 'expenses',
      ...(context.draft?.resource === 'expenses' ? context.draft : {}),
      data: {
        ...(context.draft?.resource === 'expenses' ? context.draft.data : {}),
        description: input.query || context.draft?.data.description || '',
        amount: input.amount ?? context.draft?.data.amount,
        category: context.draft?.data.category || 'other',
        expenseDate: context.draft?.data.expenseDate || new Date().toISOString(),
        paymentMethod: context.draft?.data.paymentMethod || 'cash',
        ...parseDraftFields({ resource: 'expenses' }, input.fields || {}),
      },
      missing: input.amount ? [] : ['खर्च कितने रुपये का है?'],
      revision: ++context.revision,
      summary: input.amount
        ? `${money(input.amount)} खर्च। सेव करने से पहले पुष्टि करें।`
        : 'खर्च कितने रुपये का है?',
    }
  } else if (input.action === 'draft_payment') {
    const missing = [
      ...(!customer ? ['किस ग्राहक का भुगतान है? पूरा नाम बताइए।'] : []),
      ...(!input.amount ? ['कितने रुपये मिले?'] : []),
    ]
    draft = {
      resource: 'payments',
      data: {
        customer: customer?.id,
        amount: input.amount,
        method: 'cash',
        direction: 'received',
        paidAt: new Date().toISOString(),
        reference: 'Voice reviewed payment',
        ...parseDraftFields({ resource: 'payments' }, input.fields || {}),
      },
      missing,
      revision: ++context.revision,
      summary: missing[0] || `${customer!.name} से ${money(input.amount!)} मिले। पुष्टि करें।`,
    }
  } else if (input.action === 'draft_stock') {
    const products = await find('products'),
      item = input.items[0]
    const match = products.docs.filter(
      (product) =>
        product.active &&
        [product.name, product.sku, product.barcode].some(
          (value) => value && productKey(value) === productKey(item?.name || input.query || ''),
        ),
    )
    const product = match.length === 1 ? match[0] : undefined
    const parsedQuantity = item ? parseVoiceQuantity(item.quantity, item.unit) : null
    const quantity =
      product && parsedQuantity
        ? quantityInUnit(parsedQuantity.quantity, parsedQuantity.unit, product.unit)
        : null
    const missing = [
      ...(!product ? ['सामान का पूरा नाम बताइए।'] : []),
      ...(typeof quantity !== 'number' ? ['मात्रा और सही यूनिट बताइए।'] : []),
    ]
    draft = {
      resource: 'inventory-movements',
      data: {
        product: product?.id,
        quantity:
          typeof quantity === 'number' ? quantity * (input.direction === 'remove' ? -1 : 1) : null,
        type: input.direction === 'remove' ? 'adjustment' : 'purchase',
        reason: 'Voice reviewed stock change',
      },
      missing,
      revision: ++context.revision,
      summary:
        missing[0] ||
        `${product!.name}: ${input.direction === 'remove' ? 'हटाना' : 'जोड़ना'} ${quantity} ${product!.unit}। पुष्टि करें।`,
    }
  } else
    return { response: 'यह निर्देश उपलब्ध नहीं है। एक स्पष्ट दुकान का काम बताइए।', draft: context.draft }
  draft.missing = draft.resource === 'bills' ? checkBillDraft(draft).missing : draftMissing(draft)
  if (draft.resource === 'expenses' && !draft.missing.length)
    draft.summary = `${draft.data.description}: ${money(Number(draft.data.amount))} खर्च। सेव करने से पहले पुष्टि करें।`
  if (draft.resource === 'payments' && !draft.missing.length)
    draft.summary = `${customer?.name || 'ग्राहक'} से ${money(Number(draft.data.amount))} मिले। पुष्टि करें।`
  context.draft = draft
  return { response: draft.summary, draft }
}
