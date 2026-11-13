import path from 'path'
import { buildFigmaConfig } from '@payloadcms/figma'
import { mcpPlugin } from '@payloadcms/plugin-mcp'
import { en as adminLanguage } from '@payloadcms/translations/languages/en'
import { fileURLToPath } from 'url'
import { Admins } from './collections/Admins'
import { Media } from './collections/Media'
import { Folders } from './collections/Folders'
import { Tags } from './collections/Tags'
import { Users } from './collections/Users'
import { Shops } from './collections/Shops'
import {
  Bills,
  Customers,
  Expenses,
  InventoryMovements,
  Payments,
  Products,
} from './collections/Business'
import { AuditLogs, ProviderConfigurations } from './collections/Operations'
import { Superadmins, Plans, Subscriptions, UsageEvents, PlatformIntegrations, PlatformAuditLogs, PlatformSettings } from './collections/Platform'
import { platformEmail } from './lib/email'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export default buildFigmaConfig({
  email: platformEmail,
  admin: {
    user: Admins.slug,
    constrainWidth: true,
    dashboard: {
      widgets: [],
      defaultLayout: [
        { widgetSlug: 'activity', width: 'full' },
        { widgetSlug: 'collections', width: 'full' },
      ],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  i18n: {
    fallbackLanguage: 'en',
    supportedLanguages: { en: adminLanguage },
  },
  collections: [
    Admins,
    Users,
    Shops,
    Products,
    Customers,
    Bills,
    Expenses,
    Payments,
    InventoryMovements,
    ProviderConfigurations,
    AuditLogs,
    Superadmins,
    Plans,
    Subscriptions,
    UsageEvents,
    PlatformIntegrations,
    PlatformAuditLogs,
    PlatformSettings,
    Media,
    Folders,
    Tags,
  ],
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  localization: {
    locales: [{ code: 'en', label: 'English' }],
    fallback: true,
    defaultLocale: 'en',
  },
  plugins: [mcpPlugin({})],
  figma: {},
})
