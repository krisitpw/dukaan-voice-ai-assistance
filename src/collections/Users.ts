import type { CollectionConfig } from 'payload'
import { ownProfile } from './access'
import { isSuperadmin } from './Platform'

export const Users: CollectionConfig = {
  slug: 'users',
  auth: {
    forgotPassword: {
      generateEmailHTML: ({ token } = {}) => `<p>Reset your Dukaan AI password:</p><p><a href="${process.env.NEXT_PUBLIC_SITE_URL}/?resetToken=${encodeURIComponent(token || '')}">Reset password</a></p><p>If you did not request this, ignore this email.</p>`,
    },
    tokenExpiration: 60 * 60 * 24 * 14,
    maxLoginAttempts: 8,
    lockTime: 15 * 60 * 1000,
  },
  admin: {
    hidden: true,
    useAsTitle: 'name',
  },
  access: {
    admin: () => false,
    create: () => false,
    delete: () => false,
    read: (args) => isSuperadmin(args) ? true : ownProfile(args),
    update: ownProfile,
  },
  fields: [
    { name: 'name', type: 'text', required: true, maxLength: 120 },
    {
      name: 'role',
      type: 'select',
      defaultValue: 'owner',
      options: ['owner', 'manager', 'cashier'],
      access: { create: () => false, update: () => false },
    },
    { name: 'shop', type: 'relationship', relationTo: 'shops', index: true, access: { create: () => false, update: () => false } },
    { name: 'phone', type: 'text', index: true, maxLength: 20, access: { create: () => false, update: () => false } },
    { name: 'firebaseUid', type: 'text', index: true, access: { create: () => false, update: () => false, read: () => false } },
    {
      name: 'language',
      type: 'select',
      defaultValue: 'hinglish',
      options: ['hi', 'hinglish', 'en'],
    },
    {
      name: 'active',
      type: 'checkbox',
      defaultValue: true,
      access: { create: () => false, update: () => false },
    },
  ],
}
