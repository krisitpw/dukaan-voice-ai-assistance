import 'server-only'
import { z } from 'zod'
import { productKey } from '../voice-products'
import { periodRange, money, quantityInUnit, indiaDay } from '../shop-utils'
import { getStore, type MySQLStore, type Where } from '../mysql/store'
import type { VoiceUser, Conversation, Draft } from './repository'
export const commandSchema = z
  .object({
    action: z.enum([
      'chat',
      'draft_bill',
      'add_bill_items',
      'remove_bill_item',
      'draft_expense',
      'draft_payment',
      'draft_stock',
      'search_customer',
      'search_product',
      'stock',
      'dues',
      'report',
      'low_stock',
    ]),
    response: z.string().max(1000).optional(),
    query: z.string().max(180).optional(),
    customerName: z.string().max(140).optional(),
    items: z
      .array(
        z
          .object({
            name: z.string().min(1).max(180),
            quantity: z.number().positive().nullable().default(null),
            unit: z.enum(['kg', 'g', 'l', 'ml', 'piece', 'pack', 'box']).default('piece'),
            unitPrice: z.number().nonnegative().nullable().default(null),
          })
          .strict(),
      )
      .max(50)
      .default([]),
    amount: z.number().positive().nullable().optional(),
    period: z.enum(['Day', 'Week', 'Month']).default('Day'),
    direction: z.enum(['add', 'remove']).default('add'),
  })
  .strict()
export type ShopCommand = z.infer<typeof commandSchema>
export async function runCommand(
  user: VoiceUser,
  command: ShopCommand,
  context: Conversation,
  store: MySQLStore,
) {
  const input = commandSchema.parse(command),
    find = <C extends 'products' | 'customers' | 'bills' | 'expenses' | 'payments'>(
      collection: C,
      where: Where = {},
    ) =>
      store.find({
        collection,
        pagination: false,
        limit: 100,
        where,
        user,
        overrideAccess: false,
        depth: 0,
      })
  if (input.action === 'chat')
    return { response: input.response || 'जी, बताइए।', draft: context.draft }
  if (input.action === 'report') {
    const { requireFeature } = await import('../subscriptions')
    await requireFeature(
      typeof user.shop === 'object' ? user.shop!.id : user.shop!,
      'reportsEnabled',
      store,
    )
    const range = periodRange(input.period)
    const [bills, expenses] = await Promise.all([
      find('bills', {
        createdAt: { greater_than_equal: range.from, less_than_equal: range.to },
        paymentStatus: { not_equals: 'cancelled' },
      }),
      find('expenses', {
        expenseDate: { greater_than_equal: range.from, less_than_equal: range.to },
      }),
    ])
    const sales = bills.docs.reduce((sum: any, bill: any) => sum + Number(bill.total || 0), 0),
      spent = expenses.docs.reduce((sum: any, item: any) => sum + Number(item.amount || 0), 0)
    return {
      response: `बिक्री ${money(sales)}, ${bills.totalDocs} बिल। खर्च ${money(spent)}।`,
      data: { sales, expenses: spent, billCount: bills.totalDocs, period: input.period },
    }
  }
  if (['stock', 'search_product', 'low_stock'].includes(input.action)) {
    const products = await find(
      'products',
      input.action === 'low_stock' ? { stock: { less_than_equal_field: 'lowStockAt' } } : {},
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
  const customers = await find('customers')
  const name = input.customerName || input.query || '',
    matches = customers.docs.filter(
      (customer) =>
        customer.name.normalize('NFKC').trim().toLowerCase() ===
        name.normalize('NFKC').trim().toLowerCase(),
    )
  const customer = matches.length === 1 ? matches[0] : undefined
  if (input.action === 'search_customer') {
    const docs = customers.docs.filter((customer) =>
      customer.name
        .normalize('NFKC')
        .trim()
        .toLowerCase()
        .includes(name.normalize('NFKC').trim().toLowerCase()),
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
    const [bills, payments] = await Promise.all([
      find('bills', {
        customer: { equals: customer.id },
        paymentStatus: { not_equals: 'cancelled' },
      }),
      find('payments', { customer: { equals: customer.id }, bill: { equals: null } }),
    ])
    const balance =
      Number(customer.openingBalance || 0) +
      bills.docs.reduce((sum, bill) => sum + Number(bill.balanceDue || 0), 0) -
      payments.docs.reduce(
        (sum, payment) =>
          sum + (payment.direction === 'received' ? 1 : -1) * Number(payment.amount),
        0,
      )
    return {
      response: `${customer.name} का बकाया ${money(balance)} है।`,
      data: { customer: customer.name, balance },
    }
  }
  let draft: Draft
  if (['draft_bill', 'add_bill_items', 'remove_bill_item'].includes(input.action)) {
    const previous = context.draft?.resource === 'bills' ? context.draft : undefined
    const items: any[] =
      input.action === 'draft_bill' ? [] : [...((previous?.data.items || []) as any[])]
    if (input.action === 'remove_bill_item') {
      const key = productKey(input.query || input.items[0]?.name || '')
      if (!key) return { response: 'कौन सा सामान हटाना है?' }
      const kept = items.filter((item) => productKey(item.name) !== key)
      items.splice(0, items.length, ...kept)
    } else {
      const products = await find('products')
      for (const item of input.items) {
        const matching = products.docs.filter(
          (product) => product.active && productKey(product.name) === productKey(item.name),
        )
        const product = matching.length === 1 ? matching[0] : undefined
        const quantity = product
          ? quantityInUnit(item.quantity, item.unit, product.unit)
          : item.quantity
        const compatible = product && quantity !== null
        items.push({
          name: compatible ? product.name : item.name,
          product: compatible ? product.id : null,
          unit: compatible ? product.unit : item.unit,
          quantity: product && !compatible ? null : (quantity ?? null),
          unitPrice:
            item.unitPrice !== null && compatible && item.unit !== product.unit
              ? item.unitPrice / Number(quantityInUnit(1, item.unit, product.unit))
              : (item.unitPrice ?? (compatible ? product.salePrice : null)),
        })
      }
    }
    const data: Record<string, unknown> = {
      ...(previous?.data || {}),
      items,
      paymentMethod: 'cash',
      paymentStatus: 'due',
      discount: 0,
    }
    if (input.customerName) {
      data.customerName = input.customerName
      data.customer = customer?.id || null
    }
    const missing: string[] = []
    if (!items.length) missing.push('बिल में कौन सा सामान जोड़ना है?')
    if (items.some((item) => !item.quantity || item.unitPrice === null || item.unitPrice === ''))
      missing.push('हर सामान की मात्रा और कीमत बताइए।')
    const total = items.reduce(
      (sum, item) => sum + Number(item.quantity || 0) * Number(item.unitPrice || 0),
      0,
    )
    draft = {
      resource: 'bills',
      data,
      missing,
      revision: ++context.revision,
      summary: missing.length
        ? missing[0]
        : `${items.map((item) => `${item.name} ${money(Number(item.quantity) * Number(item.unitPrice))}`).join('। ')}। कुल ${money(total)}। क्या आप इसे सेव करना चाहते हैं?`,
    }
  } else if (input.action === 'draft_expense') {
    draft = {
      resource: 'expenses',
      data: {
        description: input.query || 'Voice expense',
        amount: input.amount,
        category: 'other',
        expenseDate: new Date().toISOString(),
        paymentMethod: 'cash',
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
      },
      missing,
      revision: ++context.revision,
      summary: missing[0] || `${customer!.name} से ${money(input.amount!)} मिले। पुष्टि करें।`,
    }
  } else {
    const products = await find('products'),
      item = input.items[0]
    const match = products.docs.filter(
      (product) =>
        product.active && productKey(product.name) === productKey(item?.name || input.query || ''),
    )
    const product = match.length === 1 ? match[0] : undefined
    const quantity = product && item ? quantityInUnit(item.quantity, item.unit, product.unit) : null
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
  }
  context.draft = draft
  return { response: draft.summary, draft }
}
