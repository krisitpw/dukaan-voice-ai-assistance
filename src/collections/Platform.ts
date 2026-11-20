import type { Access, CollectionConfig, Field } from 'payload'
import { getUserShopId } from './access'

export const isSuperadmin: Access = ({ req }) =>
  req.user?.collection === 'superadmins' && req.user.active !== false
const deny = () => false
const platformAccess = { create: isSuperadmin, read: isSuperadmin, update: isSuperadmin, delete: deny }
const shopField: Field = { name: 'shop', type: 'relationship', relationTo: 'shops', required: true, index: true }
const ownOrPlatform: Access = (args) => isSuperadmin(args) ? true : getUserShopId(args.req.user)
  ? { shop: { equals: getUserShopId(args.req.user) } } : false

export const Superadmins: CollectionConfig = {
  slug: 'superadmins',
  admin: { hidden: true, useAsTitle: 'email' },
  auth: { tokenExpiration: 60 * 60 * 8, maxLoginAttempts: 5, lockTime: 15 * 60_000 },
  access: { ...platformAccess, admin: deny, create: deny, delete: deny },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'active', type: 'checkbox', defaultValue: true, access: { create: deny, update: deny } },
    { name: 'canReadBusinessRecords', type: 'checkbox', defaultValue: false, access: { create: deny, update: deny } },
  ],
}

export const Plans: CollectionConfig = {
  slug: 'plans', admin: { group: 'Platform', useAsTitle: 'name' },
  access: { ...platformAccess, read: () => true },
  fields: [
    { name: 'name', type: 'text', required: true },
    { name: 'code', type: 'text', required: true, unique: true, index: true },
    { name: 'price', type: 'number', required: true, min: 0 },
    { name: 'currency', type: 'text', defaultValue: 'INR', required: true },
    { name: 'billingCycle', type: 'select', options: ['trial', 'monthly', 'yearly'], required: true },
    { name: 'durationDays', type: 'number', required: true, min: 1, max: 3660 },
    ...['voiceMinutes', 'aiRequests', 'maxUsers', 'maxShops', 'maxProducts', 'maxBills'].map((name): Field => ({
      name, type: 'number', required: true, min: 0,
    })),
    { name: 'whatsappEnabled', type: 'checkbox', defaultValue: false },
    { name: 'reportsEnabled', type: 'checkbox', defaultValue: true },
    { name: 'active', type: 'checkbox', defaultValue: true },
  ],
}

export const Subscriptions: CollectionConfig = {
  slug: 'subscriptions', admin: { group: 'Platform', useAsTitle: 'id' },
  access: { ...platformAccess, read: ownOrPlatform },
  fields: [
    shopField,
    { name: 'plan', type: 'relationship', relationTo: 'plans', required: true },
    { name: 'status', type: 'select', options: ['trial', 'active', 'expired', 'cancelled'], required: true },
    { name: 'startsAt', type: 'date', required: true },
    { name: 'endsAt', type: 'date', required: true, index: true },
    { name: 'paymentStatus', type: 'select', options: ['unpaid', 'paid', 'waived', 'failed'], required: true },
    { name: 'amountPaid', type: 'number', defaultValue: 0, min: 0 },
    { name: 'paymentReference', type: 'text', maxLength: 180 },
    { name: 'activatedBy', type: 'relationship', relationTo: 'superadmins' },
  ],
}

export const UsageEvents: CollectionConfig = {
  slug: 'usage-events', admin: { group: 'Platform', useAsTitle: 'capability' },
  access: { create: deny, read: ownOrPlatform, update: deny, delete: deny },
  fields: [
    shopField,
    { name: 'capability', type: 'select', options: ['stt', 'llm', 'tts', 'whatsapp'], required: true },
    { name: 'provider', type: 'text', required: true },
    { name: 'units', type: 'number', required: true, min: 0 },
    { name: 'success', type: 'checkbox', required: true },
    { name: 'errorCode', type: 'text', maxLength: 100 },
    { name: 'latencyMs', type: 'number', min: 0 },
  ],
}

export const PlatformIntegrations: CollectionConfig = {
  slug: 'platform-integrations', admin: { group: 'Platform', useAsTitle: 'provider' },
  access: platformAccess,
  fields: [
    { name: 'provider', type: 'select', required: true, options: ['sarvam', 'deepgram', 'openai', 'gemini', 'anthropic', 'google', 'murf', 'agora', 'whatsapp', 'firebase'] },
    { name: 'capability', type: 'select', required: true, options: ['stt', 'llm', 'tts', 'transport', 'whatsapp', 'auth'] },
    { name: 'enabled', type: 'checkbox', defaultValue: false },
    { name: 'isDefault', type: 'checkbox', defaultValue: false },
    { name: 'model', type: 'text', maxLength: 120 },
    { name: 'voiceId', type: 'text', maxLength: 80 },
    { name: 'locale', type: 'text', maxLength: 20 },
    { name: 'baseUrl', type: 'text', maxLength: 180 },
    { name: 'rate', type: 'number', min: -50, max: 50 },
    { name: 'pitch', type: 'number', min: -50, max: 50 },
    { name: 'sampleRate', type: 'number', min: 8000, max: 48000 },
    { name: 'lastTestedAt', type: 'date', access: { create: deny, update: deny } },
    { name: 'lastStatus', type: 'select', options: ['untested', 'connected', 'error'], defaultValue: 'untested', access: { create: deny, update: deny } },
    { name: 'lastError', type: 'text', maxLength: 300, access: { create: deny, update: deny } },
  ],
}

export const PlatformAuditLogs: CollectionConfig = {
  slug: 'platform-audit-logs', admin: { group: 'Security', useAsTitle: 'action' },
  access: { create: deny, read: isSuperadmin, update: deny, delete: deny },
  fields: [
    { name: 'actor', type: 'relationship', relationTo: 'superadmins', required: true },
    { name: 'action', type: 'text', required: true },
    { name: 'shop', type: 'relationship', relationTo: 'shops', index: true },
    { name: 'resourceId', type: 'text' },
    { name: 'metadata', type: 'json' },
  ],
}

export const PlatformSettings: CollectionConfig = {
  slug: 'platform-settings', admin: { group: 'Platform', useAsTitle: 'key' },
  access: platformAccess,
  fields: [
    { name: 'key', type: 'text', required: true, unique: true },
    { name: 'registrationEnabled', type: 'checkbox', defaultValue: true },
    { name: 'supportEmail', type: 'email' },
    { name: 'maintenanceMessage', type: 'text', maxLength: 500 },
  ],
}
