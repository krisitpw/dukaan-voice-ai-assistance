import 'server-only'
import { createHash } from 'node:crypto'
import { cert, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { ApiError } from './api-error'
import { getStore } from './mysql/store'
import { resolveCredential } from './provider-credentials'
import { parseFirebaseConfiguration } from './integration-validation'

export async function firebaseConfiguration(requireEnabled = true) {
  if (requireEnabled) {
    const enabled = await (
      await getStore()
    ).find({
      collection: 'platform-integrations',
      where: {
        provider: { equals: 'firebase' },
        capability: { equals: 'auth' },
        enabled: { equals: true },
        isDefault: { equals: true },
      },
      limit: 1,
      overrideAccess: true,
    })
    if (!enabled.docs.length)
      throw new ApiError(
        503,
        'FIREBASE_NOT_CONFIGURED',
        'Phone sign-in is not enabled. Contact your platform administrator.',
      )
  }
  const service = await resolveCredential('firebase', 'FIREBASE_SERVICE_ACCOUNT_JSON'),
    web = await resolveCredential('firebase', 'FIREBASE_WEB_CONFIG_JSON')
  return {
    ...parseFirebaseConfiguration(service, web),
    fingerprint: createHash('sha256')
      .update(service + web)
      .digest('hex')
      .slice(0, 24),
  }
}
export async function firebaseAuth(options: { requireEnabled?: boolean } = {}) {
  const { account, fingerprint } = await firebaseConfiguration(options.requireEnabled !== false)
  const name = `dukaan-auth-${fingerprint}`
  const app =
    getApps().find((app) => app.name === name) ||
    initializeApp(
      {
        credential: cert({
          projectId: account.project_id,
          clientEmail: account.client_email,
          privateKey: account.private_key,
        }),
      },
      name,
    )
  return getAuth(app)
}
export async function verifyPhoneToken(token: string) {
  let decoded
  try {
    decoded = await (await firebaseAuth()).verifyIdToken(token, true)
  } catch (error) {
    if (error instanceof ApiError) throw error
    const code = (error as { code?: string }).code
    if (
      code &&
      [
        'auth/invalid-id-token',
        'auth/id-token-expired',
        'auth/id-token-revoked',
        'auth/argument-error',
        'auth/user-disabled',
      ].includes(code)
    )
      throw new ApiError(
        401,
        'PHONE_VERIFICATION_REQUIRED',
        'Phone verification expired or is invalid. Request a new OTP.',
      )
    throw new ApiError(
      503,
      'PHONE_SERVICE_UNAVAILABLE',
      'Phone verification is unavailable. Contact your platform administrator.',
    )
  }
  if (
    decoded.firebase.sign_in_provider !== 'phone' ||
    !decoded.phone_number ||
    Date.now() / 1000 - decoded.auth_time > 300 ||
    decoded.auth_time > Date.now() / 1000 + 60
  )
    throw new ApiError(401, 'PHONE_VERIFICATION_REQUIRED', 'Verify your phone number again.')
  return decoded
}
