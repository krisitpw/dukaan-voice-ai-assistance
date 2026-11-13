import type { CollectionBeforeChangeHook, CollectionConfig } from 'payload'
import { getUserShopId, serverOnlyField, tenantCreate, tenantRead, tenantWrite } from './access'
import { validateTenantRelations } from '@/lib/tenant-integrity'
import { enforceRecordLimit } from '../../legacy/payload-enforce-record-limit'

const tenantFields = [
  {
    name: 'shop',
    type: 'relationship' as const,
    relationTo: 'shops' as const,
    required: true,
    index: true,
    access: { create: serverOnlyField, update: serverOnlyField },
  },
]

const attachShop: CollectionBeforeChangeHook = ({ data, req }) => {
  const shop = getUserShopId(req.user)
  if (shop) data.shop = shop
  return data
}

const tenantAccess = {
  create: tenantCreate,
  delete: tenantWrite,
  read: tenantRead,
  update: tenantWrite,
}

export const Products: CollectionConfig = {
  slug: 'products',
  admin: { group: 'Business', useAsTitle: 'name' },
  access: tenantAccess,
  hooks: { beforeValidate: [enforceRecordLimit, validateTenantRelations], beforeChange: [attachShop] },
  fields: [
    ...tenantFields,
    { name: 'name', type: 'text', required: true, maxLength: 180 },
    { name: 'sku', type: 'text', required: true, index: true, maxLength: 80 },
    { name: 'category', type: 'text', maxLength: 80 },
    {
      name: 'unit',
      type: 'select',
      required: true,
      defaultValue: 'piece',
      options: ['piece', 'kg', 'g', 'l', 'ml', 'pack', 'box'],
    },
    { name: 'salePrice', type: 'number', required: true, min: 0 },
    { name: 'purchasePrice', type: 'number', min: 0 },
    { name: 'stock', type: 'number', required: true, defaultValue: 0, min: 0 },
    { name: 'lowStockAt', type: 'number', defaultValue: 5, min: 0 },
    { name: 'barcode', type: 'text', index: true, maxLength: 64 },
    { name: 'active', type: 'checkbox', defaultValue: true },
  ],
}

export const Customers: CollectionConfig = {
  slug: 'customers',
  admin: { group: 'Business', useAsTitle: 'name' },
  access: tenantAccess,
  hooks: { beforeValidate: [enforceRecordLimit, validateTenantRelations], beforeChange: [attachShop] },
  fields: [
    ...tenantFields,
    { name: 'name', type: 'text', required: true, maxLength: 140 },
    { name: 'phone', type: 'text', required: true, index: true, maxLength: 20 },
    { name: 'address', type: 'textarea', maxLength: 500 },
    { name: 'openingBalance', type: 'number', defaultValue: 0 },
    { name: 'notes', type: 'textarea', maxLength: 1000 },
    { name: 'whatsappOptIn', type: 'checkbox', defaultValue: false },
  ],
}

const calculateBill: CollectionBeforeChangeHook = ({ data }) => {
  const items = Array.isArray(data.items) ? data.items : []
  let subtotal = 0
  data.items = items.map((item: Record<string, unknown>) => {
    const quantity = Math.max(0, Number(item.quantity) || 0)
    const unitPrice = Math.max(0, Number(item.unitPrice) || 0)
    const discount = Math.max(0, Number(item.discount) || 0)
    const total = Math.max(0, quantity * unitPrice - discount)
    subtotal += total
    return { ...item, quantity, unitPrice, discount, total }
  })
  const billDiscount = Math.max(0, Number(data.discount) || 0)
  data.subtotal = subtotal
  data.total = Math.max(0, subtotal - billDiscount)
  data.balanceDue = data.paymentStatus === 'paid' ? 0 : data.total
  return data
}

export const Bills: CollectionConfig = {
  slug: 'bills',
  admin: { group: 'Transactions', useAsTitle: 'invoiceNumber' },
  access: tenantAccess,
  hooks: {
    beforeValidate: [enforceRecordLimit, validateTenantRelations],
    beforeChange: [attachShop, calculateBill],
    afterChange: [
      async ({ doc, operation, req }) => {
        if (operation !== 'create') return doc
        for (const item of doc.items || []) {
          const productId = typeof item.product === 'object' ? item.product?.id : item.product
          if (!productId) continue
          const product = await req.payload.findByID({
            collection: 'products',
            id: productId,
            overrideAccess: true,
          })
          const nextStock = Number(product.stock || 0) - Number(item.quantity || 0)
          if (nextStock < 0) {
            req.payload.logger.warn(
              `Bill ${doc.id} created with insufficient stock for product ${productId}`,
            )
          }
          await req.payload.update({
            collection: 'products',
            id: productId,
            data: { stock: Math.max(0, nextStock) },
            overrideAccess: true,
          })
          await req.payload.create({
            collection: 'inventory-movements',
            data: {
              shop: doc.shop,
              product: productId,
              quantity: -Number(item.quantity || 0),
              type: 'sale',
              bill: doc.id,
              reason: `Sold on ${doc.invoiceNumber}`,
            },
            overrideAccess: true,
          })
        }
        return doc
      },
    ],
  },
  fields: [
    ...tenantFields,
    { name: 'invoiceNumber', type: 'text', required: true, index: true, maxLength: 40 },
    { name: 'customer', type: 'relationship', relationTo: 'customers', index: true },
    { name: 'customerName', type: 'text', maxLength: 140 },
    {
      name: 'items',
      type: 'array',
      required: true,
      minRows: 1,
      fields: [
        { name: 'product', type: 'relationship', relationTo: 'products' },
        { name: 'name', type: 'text', required: true, maxLength: 180 },
        { name: 'quantity', type: 'number', required: true, min: 0.001 },
        { name: 'unit', type: 'text', required: true, maxLength: 20 },
        { name: 'unitPrice', type: 'number', required: true, min: 0 },
        { name: 'discount', type: 'number', defaultValue: 0, min: 0 },
        {
          name: 'total',
          type: 'number',
          access: { create: serverOnlyField, update: serverOnlyField },
        },
      ],
    },
    {
      name: 'subtotal',
      type: 'number',
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    { name: 'discount', type: 'number', defaultValue: 0, min: 0 },
    { name: 'total', type: 'number', access: { create: serverOnlyField, update: serverOnlyField } },
    {
      name: 'paymentMethod',
      type: 'select',
      required: true,
      options: ['cash', 'upi', 'card', 'credit'],
    },
    {
      name: 'paymentStatus',
      type: 'select',
      required: true,
      defaultValue: 'paid',
      options: ['paid', 'partial', 'due', 'cancelled'],
    },
    {
      name: 'balanceDue',
      type: 'number',
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    { name: 'notes', type: 'textarea', maxLength: 1000 },
  ],
}

export const Expenses: CollectionConfig = {
  slug: 'expenses',
  admin: { group: 'Transactions', useAsTitle: 'description' },
  access: tenantAccess,
  hooks: { beforeValidate: [enforceRecordLimit, validateTenantRelations], beforeChange: [attachShop] },
  fields: [
    ...tenantFields,
    { name: 'description', type: 'text', required: true, maxLength: 180 },
    { name: 'amount', type: 'number', required: true, min: 0.01 },
    {
      name: 'category',
      type: 'select',
      required: true,
      options: ['stock', 'rent', 'utilities', 'delivery', 'salary', 'maintenance', 'other'],
    },
    { name: 'expenseDate', type: 'date', required: true },
    {
      name: 'paymentMethod',
      type: 'select',
      required: true,
      options: ['cash', 'upi', 'card', 'bank'],
    },
    { name: 'notes', type: 'textarea', maxLength: 1000 },
  ],
}

export const Payments: CollectionConfig = {
  slug: 'payments',
  admin: { group: 'Transactions', useAsTitle: 'reference' },
  access: tenantAccess,
  hooks: { beforeValidate: [enforceRecordLimit, validateTenantRelations], beforeChange: [attachShop] },
  fields: [
    ...tenantFields,
    {
      name: 'customer',
      type: 'relationship',
      relationTo: 'customers',
      required: true,
      index: true,
    },
    { name: 'bill', type: 'relationship', relationTo: 'bills', index: true },
    { name: 'amount', type: 'number', required: true, min: 0.01 },
    { name: 'method', type: 'select', required: true, options: ['cash', 'upi', 'card', 'bank'] },
    {
      name: 'direction',
      type: 'select',
      required: true,
      defaultValue: 'received',
      options: ['received', 'refunded'],
    },
    { name: 'reference', type: 'text', maxLength: 120 },
    { name: 'paidAt', type: 'date', required: true },
  ],
}

export const InventoryMovements: CollectionConfig = {
  slug: 'inventory-movements',
  admin: { group: 'Business', useAsTitle: 'reason' },
  access: { ...tenantAccess, update: () => false, delete: () => false },
  hooks: { beforeValidate: [validateTenantRelations], beforeChange: [attachShop] },
  fields: [
    ...tenantFields,
    { name: 'product', type: 'relationship', relationTo: 'products', required: true, index: true },
    { name: 'quantity', type: 'number', required: true },
    {
      name: 'type',
      type: 'select',
      required: true,
      options: ['sale', 'purchase', 'adjustment', 'return'],
    },
    { name: 'bill', type: 'relationship', relationTo: 'bills' },
    { name: 'reason', type: 'text', required: true, maxLength: 240 },
  ],
}
