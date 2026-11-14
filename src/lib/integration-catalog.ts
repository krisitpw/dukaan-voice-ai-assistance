import { providerCatalog, isAIProvider, type AIProvider } from './provider-catalog'
export type IntegrationProvider = AIProvider | 'whatsapp' | 'firebase'
export type IntegrationCredentialField = {
  name: string
  label: string
  kind: 'secret' | 'text' | 'json'
  required: boolean
  help?: string
}
export function isIntegrationProvider(provider: string): provider is IntegrationProvider {
  return isAIProvider(provider) || provider === 'whatsapp' || provider === 'firebase'
}
export function integrationCredentialFields(
  provider: IntegrationProvider,
): IntegrationCredentialField[] {
  if (isAIProvider(provider))
    return providerCatalog[provider].fields.map((field) => ({
      ...field,
      kind: 'secret',
      required: !['AGORA_CUSTOMER_ID', 'AGORA_CUSTOMER_SECRET'].includes(field.name),
    }))
  if (provider === 'whatsapp')
    return [
      {
        name: 'WHATSAPP_ACCESS_TOKEN',
        label: 'Access token',
        kind: 'secret',
        required: true,
        help: 'Meta system-user token with WhatsApp messaging permissions.',
      },
      {
        name: 'WHATSAPP_PHONE_NUMBER_ID',
        label: 'Phone number ID',
        kind: 'text',
        required: true,
        help: 'The numeric ID from Meta API Setup, not the phone number itself.',
      },
      {
        name: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
        label: 'Business account ID',
        kind: 'text',
        required: false,
      },
      {
        name: 'WHATSAPP_WEBHOOK_VERIFY_TOKEN',
        label: 'Webhook verify token',
        kind: 'secret',
        required: false,
        help: 'Choose a token and enter the same value in Meta webhook configuration.',
      },
      {
        name: 'WHATSAPP_APP_SECRET',
        label: 'Meta app secret',
        kind: 'secret',
        required: false,
        help: 'Required to verify incoming delivery notifications.',
      },
    ]
  return [
    {
      name: 'FIREBASE_SERVICE_ACCOUNT_JSON',
      label: 'Service account JSON (private)',
      kind: 'json',
      required: true,
      help: 'Paste the service-account file from Firebase project settings → Service accounts. This stays on the server.',
    },
    {
      name: 'FIREBASE_WEB_CONFIG_JSON',
      label: 'Web app configuration JSON',
      kind: 'json',
      required: true,
      help: 'Paste the JSON configuration for the web app in the same Firebase project. Only its public fields reach the browser.',
    },
  ]
}
