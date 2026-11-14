import 'server-only'
import { createPrivateKey } from 'node:crypto'
import { z } from 'zod'
import { ApiError } from './api-error'
export const firebaseWebSchema = z
  .object({
    apiKey: z.string().min(8).max(200),
    authDomain: z
      .string()
      .regex(/^[a-zA-Z0-9.-]+$/)
      .max(253),
    projectId: z.string().min(1).max(100),
    appId: z.string().min(5).max(200),
    messagingSenderId: z.string().max(100).optional(),
    storageBucket: z.string().max(253).optional(),
    measurementId: z.string().max(100).optional(),
    databaseURL: z.url().optional(),
  })
  .strict()
export const serviceAccountSchema = z
  .object({
    type: z.literal('service_account'),
    project_id: z.string().min(1).max(100),
    private_key: z.string().max(12000),
    client_email: z.email(),
    private_key_id: z.string().optional(),
    client_id: z.string().optional(),
    auth_uri: z.string().optional(),
    token_uri: z.string().optional(),
    auth_provider_x509_cert_url: z.string().optional(),
    client_x509_cert_url: z.string().optional(),
    universe_domain: z.string().optional(),
  })
  .strict()
export function parseFirebaseConfiguration(service: string, web: string) {
  try {
    const account = serviceAccountSchema.parse(JSON.parse(service)),
      config = firebaseWebSchema.parse(JSON.parse(web))
    if (account.project_id !== config.projectId) throw new Error()
    if (createPrivateKey(account.private_key).asymmetricKeyType !== 'rsa') throw new Error()
    return { account, config }
  } catch {
    throw new ApiError(
      422,
      'INVALID_FIREBASE_CONFIG',
      'Use a valid service-account JSON and web-app JSON from the same Firebase project. Never put a private key in the web configuration.',
    )
  }
}
export function validateAgoraProjectCredentials(appId: string, certificate: string) {
  if (!/^[a-f0-9]{32}$/i.test(appId) || !/^[a-f0-9]{32}$/i.test(certificate))
    throw new ApiError(
      422,
      'AGORA_CONFIGURATION',
      'Agora App ID and App Certificate must each be 32 hexadecimal characters.',
    )
  if (appId.toLowerCase() === certificate.toLowerCase())
    throw new ApiError(
      422,
      'AGORA_DUPLICATE_CREDENTIALS',
      'The saved Agora App ID and App Certificate are identical. Copy the active App Certificate from the same Agora Console project; do not paste the App ID or a temporary RTC token into the certificate field.',
    )
}
export function normalizeIntegrationCredential(name: string, value: string) {
  if (name === 'FIREBASE_SERVICE_ACCOUNT_JSON' || name === 'FIREBASE_WEB_CONFIG_JSON') {
    try {
      const parsed =
        name === 'FIREBASE_SERVICE_ACCOUNT_JSON'
          ? serviceAccountSchema.parse(JSON.parse(value))
          : firebaseWebSchema.parse(JSON.parse(value))
      return JSON.stringify(parsed)
    } catch {
      throw new ApiError(
        422,
        'INVALID_FIREBASE_CONFIG',
        `Enter valid JSON for ${name === 'FIREBASE_WEB_CONFIG_JSON' ? 'the public web configuration' : 'the private service account'}.`,
      )
    }
  }
  if (['AGORA_APP_ID', 'AGORA_APP_CERTIFICATE'].includes(name) && !/^[a-f0-9]{32}$/i.test(value))
    throw new ApiError(
      422,
      'AGORA_CONFIGURATION',
      'Agora App ID and App Certificate must each be 32 hexadecimal characters.',
    )
  if (/\r|\n/.test(value) || value.length < (name.endsWith('_ID') ? 1 : 8))
    throw new ApiError(422, 'INVALID_CREDENTIAL', 'Enter a valid credential without line breaks.')
  if (
    (name === 'WHATSAPP_PHONE_NUMBER_ID' || name === 'WHATSAPP_BUSINESS_ACCOUNT_ID') &&
    !/^\d{1,32}$/.test(value)
  )
    throw new ApiError(
      422,
      'INVALID_CREDENTIAL',
      'WhatsApp account and phone number IDs must contain digits only.',
    )
  if (name === 'WHATSAPP_APP_SECRET' && !/^[a-fA-F0-9]{32}$/.test(value))
    throw new ApiError(
      422,
      'INVALID_CREDENTIAL',
      'The Meta app secret must be a 32-character hexadecimal value.',
    )
  return value
}
