import { z } from 'zod'
import { planInput, integrationInput } from '../platform-validation'
import { customerPhone } from '../customer-phone'

const text = (max = 200) => z.string().trim().max(max)
const required = (max = 200) => text(max).min(1)
const id = z.string().min(1).max(128)
const relation = z
  .union([id, z.object({ id })])
  .transform((v) => (typeof v === 'string' ? v : v.id))
const optionalRelation = relation.nullish()
const amount = z.number().finite().nonnegative()
const date = z.iso.datetime({ offset: true })
const language = z.enum(['hi', 'hinglish', 'en']).default('hinglish')
export const billItem = z
  .object({
    product: optionalRelation,
    name: required(180),
    quantity: z.number().finite().min(0.001),
    unit: required(20),
    unitPrice: amount,
    discount: amount.default(0),
  })
  .strict()
export const schemas = {
  users: z
    .object({
      name: required(120),
      email: z.email(),
      shop: optionalRelation,
      role: z.enum(['owner', 'manager', 'cashier']).default('owner'),
      language,
      phone: text(20).nullish(),
      firebaseUid: text(128).nullish(),
      active: z.boolean().default(true),
    })
    .strict(),
  superadmins: z
    .object({
      name: required(120),
      email: z.email(),
      active: z.boolean().default(true),
      canReadBusinessRecords: z.boolean().default(false),
    })
    .strict(),
  shops: z
    .object({
      name: required(160),
      owner: relation,
      status: z.enum(['active', 'suspended']).default('active'),
      phone: required(20),
      businessType: z.enum(['kirana', 'general', 'pharmacy', 'other']).default('kirana'),
      address: text(500).nullish(),
      gstin: text(20).nullish(),
      invoicePrefix: text(12).default('DKN'),
      cloudSyncEnabled: z.boolean().default(true),
      lastSyncedAt: date.nullish(),
    })
    .strict(),
  products: z
    .object({
      name: required(180),
      sku: required(80),
      category: text(80).nullish(),
      unit: z.enum(['piece', 'kg', 'g', 'l', 'ml', 'pack', 'box']).default('piece'),
      salePrice: amount,
      purchasePrice: amount.nullish(),
      stock: amount.default(0),
      lowStockAt: amount.default(5),
      barcode: text(64).nullish(),
      active: z.boolean().default(true),
    })
    .strict(),
  customers: z
    .object({
      name: required(140),
      phone: required(20).transform(customerPhone),
      address: text(500).nullish(),
      openingBalance: z.number().finite().default(0),
      notes: text(1000).nullish(),
      whatsappOptIn: z.boolean().default(false),
    })
    .strict(),
  bills: z
    .object({
      invoiceNumber: required(40),
      customer: optionalRelation,
      customerName: text(140).nullish(),
      items: z.array(billItem).min(1).max(300),
      discount: amount.default(0),
      paymentMethod: z.enum(['cash', 'upi', 'card', 'credit']),
      paymentStatus: z.enum(['paid', 'partial', 'due', 'cancelled']).default('paid'),
      notes: text(1000).nullish(),
    })
    .strict(),
  expenses: z
    .object({
      description: required(180),
      amount: amount.positive(),
      category: z.enum([
        'stock',
        'rent',
        'utilities',
        'delivery',
        'salary',
        'maintenance',
        'other',
      ]),
      expenseDate: date,
      paymentMethod: z.enum(['cash', 'upi', 'card', 'bank']),
      notes: text(1000).nullish(),
    })
    .strict(),
  payments: z
    .object({
      customer: relation,
      bill: optionalRelation,
      amount: amount.positive(),
      method: z.enum(['cash', 'upi', 'card', 'bank']),
      direction: z.enum(['received', 'refunded']).default('received'),
      reference: text(120).nullish(),
      paidAt: date,
    })
    .strict(),
  'inventory-movements': z
    .object({
      product: relation,
      quantity: z
        .number()
        .finite()
        .refine((v) => v !== 0, 'Quantity must be nonzero.'),
      type: z.enum(['sale', 'purchase', 'adjustment', 'return']),
      bill: optionalRelation,
      reason: required(240),
    })
    .strict(),
  plans: planInput,
  subscriptions: z
    .object({
      shop: relation,
      plan: relation,
      status: z.enum(['trial', 'active', 'expired', 'cancelled']),
      startsAt: date,
      endsAt: date,
      paymentStatus: z.enum(['unpaid', 'paid', 'waived', 'failed']),
      amountPaid: amount.default(0),
      paymentReference: text(180).nullish(),
      activatedBy: optionalRelation,
    })
    .strict()
    .refine(
      (v) => new Date(v.endsAt) > new Date(v.startsAt),
      'Subscription end must follow its start.',
    ),
  'platform-integrations': integrationInput,
  'platform-settings': z
    .object({
      key: z.literal('platform'),
      registrationEnabled: z.boolean().default(true),
      supportEmail: z.union([z.email(), z.literal('')]).nullish(),
      maintenanceMessage: text(500).nullish(),
    })
    .strict(),
  'usage-events': z
    .object({
      shop: relation,
      capability: z.enum(['stt', 'llm', 'tts', 'whatsapp']),
      provider: required(80),
      units: amount,
      success: z.boolean(),
      errorCode: text(100).nullish(),
      latencyMs: amount.nullish(),
    })
    .strict(),
  'audit-logs': z
    .object({
      shop: relation,
      actor: relation,
      action: required(120),
      resource: required(80),
      resourceId: text(128).nullish(),
      metadata: z.unknown().optional(),
      ipHash: text(128).nullish(),
    })
    .strict(),
  'platform-audit-logs': z
    .object({
      actor: relation,
      action: required(120),
      shop: optionalRelation,
      resourceId: text(128).nullish(),
      metadata: z.unknown().optional(),
    })
    .strict(),
} as const
export type Collection = keyof typeof schemas
export const tables: Record<Collection, string> = {
  users: 'users',
  superadmins: 'superadmins',
  shops: 'shops',
  products: 'products',
  customers: 'customers',
  bills: 'bills',
  expenses: 'expenses',
  payments: 'payments',
  'inventory-movements': 'inventory_movements',
  plans: 'plans',
  subscriptions: 'subscriptions',
  'platform-integrations': 'platform_integrations',
  'platform-settings': 'platform_settings',
  'usage-events': 'usage_events',
  'audit-logs': 'audit_logs',
  'platform-audit-logs': 'platform_audit_logs',
}
export const tenantCollections = new Set<Collection>([
  'products',
  'customers',
  'bills',
  'expenses',
  'payments',
  'inventory-movements',
])
export const relationships: Partial<Record<Collection, Record<string, Collection>>> = {
  users: { shop: 'shops' },
  shops: { owner: 'users' },
  bills: { customer: 'customers' },
  payments: { customer: 'customers', bill: 'bills' },
  'inventory-movements': { product: 'products', bill: 'bills' },
  subscriptions: { shop: 'shops', plan: 'plans', activatedBy: 'superadmins' },
  'usage-events': { shop: 'shops' },
  'audit-logs': { shop: 'shops', actor: 'users' },
  'platform-audit-logs': { actor: 'superadmins', shop: 'shops' },
}
export const booleans = new Set([
  'active',
  'cloudSyncEnabled',
  'whatsappOptIn',
  'whatsappEnabled',
  'reportsEnabled',
  'enabled',
  'isDefault',
  'registrationEnabled',
  'success',
  'canReadBusinessRecords',
])
export const dates = new Set([
  'createdAt',
  'updatedAt',
  'startsAt',
  'endsAt',
  'lastSyncedAt',
  'expenseDate',
  'paidAt',
  'lastTestedAt',
])
export const computedFields: Partial<Record<Collection, string[]>> = {
  bills: ['subtotal', 'total', 'balanceDue', 'initialPaid'],
  'platform-integrations': ['lastTestedAt', 'lastStatus', 'lastError'],
}

for (const key of Object.keys(tables) as Collection[]) tables[key] = `dukaan_${tables[key]}`
