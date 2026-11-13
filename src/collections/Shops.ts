import type { CollectionConfig } from 'payload'
import { isAppUser } from './access'
import { isSuperadmin } from './Platform'

export const Shops: CollectionConfig = {
  slug: 'shops',
  admin: { group: 'Business', useAsTitle: 'name' },
  access: {
    create: () => false,
    delete: () => false,
    read: (args) => isSuperadmin(args) ? true : isAppUser(args.req.user) ? { owner: { equals: args.req.user.id } } : false,
    update: ({ req }) => (isAppUser(req.user) ? { owner: { equals: req.user.id } } : false),
  },
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 160 },
    { name: 'owner', type: 'relationship', relationTo: 'users', required: true, index: true, access: { create: () => false, update: () => false } },
    { name: 'status', type: 'select', options: ['active', 'suspended'], defaultValue: 'active', access: { create: () => false, update: () => false } },
    { name: 'phone', type: 'text', required: true, maxLength: 20 },
    {
      name: 'businessType',
      type: 'select',
      defaultValue: 'kirana',
      options: ['kirana', 'general', 'pharmacy', 'other'],
    },
    { name: 'address', type: 'textarea', maxLength: 500 },
    { name: 'gstin', type: 'text', maxLength: 20 },
    { name: 'invoicePrefix', type: 'text', defaultValue: 'DKN', maxLength: 12 },
    { name: 'cloudSyncEnabled', type: 'checkbox', defaultValue: true },
    { name: 'lastSyncedAt', type: 'date', access: { create: () => false, update: () => false } },
  ],
}
