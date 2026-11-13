import type { CollectionConfig } from 'payload'
import { serverOnlyField, tenantCreate, tenantRead, tenantWrite } from './access'

const access = { create: tenantCreate, delete: tenantWrite, read: tenantRead, update: tenantWrite }

export const ProviderConfigurations: CollectionConfig = {
  slug: 'provider-configurations',
  admin: { group: 'Integrations', useAsTitle: 'provider' },
  access,
  fields: [
    {
      name: 'shop',
      type: 'relationship',
      relationTo: 'shops',
      required: true,
      index: true,
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    {
      name: 'capability',
      type: 'select',
      required: true,
      options: ['stt', 'llm', 'tts', 'transport'],
    },
    {
      name: 'provider',
      type: 'select',
      required: true,
      options: ['sarvam', 'deepgram', 'openai', 'gemini', 'anthropic', 'google', 'agora'],
    },
    { name: 'model', type: 'text', required: true, maxLength: 120 },
    { name: 'enabled', type: 'checkbox', defaultValue: false },
    { name: 'isDefault', type: 'checkbox', defaultValue: false },
    { name: 'credentialEnvKey', type: 'text', required: true, maxLength: 80 },
    {
      name: 'lastTestedAt',
      type: 'date',
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    {
      name: 'lastStatus',
      type: 'select',
      defaultValue: 'untested',
      options: ['untested', 'connected', 'error'],
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    {
      name: 'lastError',
      type: 'text',
      maxLength: 500,
      access: { create: serverOnlyField, update: serverOnlyField },
    },
    {
      name: 'usageCount',
      type: 'number',
      defaultValue: 0,
      access: { create: serverOnlyField, update: serverOnlyField },
    },
  ],
}

export const AuditLogs: CollectionConfig = {
  slug: 'audit-logs',
  admin: { group: 'Security', useAsTitle: 'action' },
  access: { create: () => false, delete: () => false, read: tenantRead, update: () => false },
  fields: [
    { name: 'shop', type: 'relationship', relationTo: 'shops', required: true, index: true },
    { name: 'actor', type: 'relationship', relationTo: 'users', required: true },
    { name: 'action', type: 'text', required: true, maxLength: 120 },
    { name: 'resource', type: 'text', required: true, maxLength: 80 },
    { name: 'resourceId', type: 'text', maxLength: 120 },
    { name: 'metadata', type: 'json' },
    { name: 'ipHash', type: 'text', maxLength: 128 },
  ],
}
