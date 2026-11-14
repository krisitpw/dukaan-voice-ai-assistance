import 'server-only'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import type { PoolConnection, RowDataPacket } from 'mysql2/promise'
import { z } from 'zod'
import { getPool } from './mysql/database'
import { ApiError } from './api-error'
import {
  isIntegrationProvider,
  integrationCredentialFields,
  type IntegrationProvider,
} from './integration-catalog'
import {
  normalizeIntegrationCredential,
  validateAgoraProjectCredentials,
  parseFirebaseConfiguration,
} from './integration-validation'

function encryptionKey() {
  const value = process.env.PROVIDER_CREDENTIALS_ENCRYPTION_KEY
  const key = Buffer.from(value || '', 'base64')
  if (key.length !== 32)
    throw new ApiError(
      503,
      'CREDENTIAL_STORAGE_UNAVAILABLE',
      'Credential storage is not configured. Run the server setup command.',
    )
  return key
}
export function encryptCredential(provider: IntegrationProvider, name: string, value: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  cipher.setAAD(Buffer.from(`${provider}:${name}:v1`))
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  }
}
export function decryptCredential(
  provider: IntegrationProvider,
  name: string,
  row: { ciphertext: string; iv: string; authTag: string },
) {
  try {
    const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(row.iv, 'base64'))
    cipher.setAAD(Buffer.from(`${provider}:${name}:v1`))
    cipher.setAuthTag(Buffer.from(row.authTag, 'base64'))
    return Buffer.concat([
      cipher.update(Buffer.from(row.ciphertext, 'base64')),
      cipher.final(),
    ]).toString('utf8')
  } catch {
    throw new ApiError(
      503,
      'CREDENTIALS_UNAVAILABLE',
      'Saved credentials could not be opened. Check the server encryption configuration.',
    )
  }
}
export function validateCredentialInput(provider: string, input: unknown) {
  if (!isIntegrationProvider(provider))
    throw new ApiError(
      422,
      'UNSUPPORTED_PROVIDER',
      'Credentials for this integration are managed in the server environment.',
    )
  const values = z.record(z.string(), z.string().trim().max(65536)).parse(input)
  const allowed = new Set(integrationCredentialFields(provider).map((field) => field.name))
  if (Object.keys(values).some((name) => !allowed.has(name)))
    throw new ApiError(422, 'INVALID_CREDENTIAL_FIELD', 'Unsupported credential field.')
  // Empty fields preserve the saved value. They never delete or replace a key.
  const entries = Object.entries(values)
    .filter(([, value]) => value.length > 0)
    .map(([name, value]) => [name, normalizeIntegrationCredential(name, value)] as [string, string])
  return { provider, entries } as { provider: IntegrationProvider; entries: [string, string][] }
}
export async function credentialStatus(provider: string, connection?: PoolConnection) {
  if (!isIntegrationProvider(provider))
    throw new ApiError(422, 'UNSUPPORTED_PROVIDER', 'Unsupported AI provider.')
  const [rows] = await (connection || getPool()).query<RowDataPacket[]>(
    'SELECT name FROM dukaan_provider_secrets WHERE provider=?',
    [provider],
  )
  const stored = new Set(rows.map((row) => String(row.name)))
  const fields = integrationCredentialFields(provider).map((field) => ({
    ...field,
    configured: stored.has(field.name) || Boolean(process.env[field.name]),
    source: stored.has(field.name) ? 'saved' : process.env[field.name] ? 'environment' : 'missing',
  }))
  return {
    provider,
    configured: fields.filter((field) => field.required).every((field) => field.configured),
    missing: fields
      .filter((field) => field.required && !field.configured)
      .map((field) => field.name),
    fields,
  }
}
export async function resolveCredential(
  provider: IntegrationProvider,
  name: string,
  connection?: PoolConnection,
): Promise<string> {
  if (!integrationCredentialFields(provider).some((field) => field.name === name))
    throw new ApiError(422, 'INVALID_CREDENTIAL_FIELD', 'Unsupported credential field.')
  const [rows] = await (connection || getPool()).query<RowDataPacket[]>(
    'SELECT ciphertext, iv, authTag FROM dukaan_provider_secrets WHERE provider=? AND name=?',
    [provider, name],
  )
  if (rows[0])
    return decryptCredential(
      provider,
      name,
      rows[0] as { ciphertext: string; iv: string; authTag: string },
    )
  const environment = process.env[name]
  if (environment) return environment
  throw new ApiError(
    503,
    'PROVIDER_NOT_CONFIGURED',
    `${provider} credentials are missing. Open Configure and add the required credentials.`,
  )
}
export async function saveProviderCredentials(
  provider: string,
  input: unknown,
  actor: string,
  connection: PoolConnection,
) {
  const validated = validateCredentialInput(provider, input)
  if (provider === 'agora' && validated.entries.length) {
    const submitted = new Map(validated.entries)
    const status = await credentialStatus('agora', connection)
    const effective = async (name: string) =>
      submitted.get(name) ??
      (status.fields.some((field) => field.name === name && field.configured)
        ? await resolveCredential('agora', name, connection)
        : undefined)
    const appId = await effective('AGORA_APP_ID'),
      certificate = await effective('AGORA_APP_CERTIFICATE')
    if (appId && certificate) validateAgoraProjectCredentials(appId, certificate)
  }
  for (const [name, value] of validated.entries) {
    const encrypted = encryptCredential(validated.provider, name, value)
    await connection.execute(
      'INSERT INTO dukaan_provider_secrets (provider,name,ciphertext,iv,authTag,updatedBy,updatedAt) VALUES (?,?,?,?,?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE ciphertext=VALUES(ciphertext),iv=VALUES(iv),authTag=VALUES(authTag),updatedBy=VALUES(updatedBy),updatedAt=VALUES(updatedAt)',
      [provider, name, encrypted.ciphertext, encrypted.iv, encrypted.authTag, actor],
    )
  }
  if (provider === 'firebase' && validated.entries.length) {
    parseFirebaseConfiguration(
      await resolveCredential('firebase', 'FIREBASE_SERVICE_ACCOUNT_JSON', connection),
      await resolveCredential('firebase', 'FIREBASE_WEB_CONFIG_JSON', connection),
    )
  }
  if (validated.entries.length)
    await connection.execute(
      "UPDATE dukaan_platform_integrations SET lastStatus='untested',lastError='',lastTestedAt=NULL,updatedAt=UTC_TIMESTAMP(3) WHERE provider=?",
      [provider],
    )
  return validated.entries.map(([name]) => name)
}
