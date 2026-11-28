import type { Bill, Shop } from '../src/payload-types'
export const invoiceShop = {
  id: 'fixture-shop',
  owner: 'fixture-owner',
  name: 'Sample Kirana Store',
  address: 'Maruti Kunj, Gurugram',
  phone: '+91 90000 00001',
  gstin: '27AAAAA0000A1Z5',
  createdAt: '2026-11-25T17:04:25.000Z',
  updatedAt: '2026-11-25T17:04:25.000Z',
} as Shop
export const invoiceBill = {
  id: 'fixture-bill',
  shop: 'fixture-shop',
  invoiceNumber: 'DKN-000008',
  customer: null,
  customerName: 'Walk-in customer',
  items: [{ name: 'बासमती चीनी', quantity: 5, unit: 'kg', unitPrice: 90, total: 450 }],
  subtotal: 450,
  discount: 0,
  total: 450,
  paymentMethod: 'cash',
  paymentStatus: 'due',
  balanceDue: 450,
  createdAt: '2026-11-25T17:04:25.000Z',
  updatedAt: '2026-11-25T17:04:25.000Z',
} as Bill
