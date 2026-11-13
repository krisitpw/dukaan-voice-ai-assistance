export function normalizePhone(phone: string) {
  const value = phone.trim()
  return value.startsWith('+') ? value.replace(/[\s()-]/g, '') : `+91${value.replace(/\D/g, '')}`
}
export function phoneError(error: unknown) {
  const code = (error as { code?: string })?.code
  const messages: Record<string, string> = {
    'auth/invalid-phone-number': 'Enter a valid phone number including country code.',
    'auth/invalid-verification-code': 'The OTP is incorrect. Check the six-digit code.',
    'auth/code-expired': 'This OTP expired. Request a new code.',
    'auth/too-many-requests': 'Too many attempts. Wait before requesting another OTP.',
    'auth/quota-exceeded': 'The Firebase SMS quota is exhausted. Contact support.',
    'auth/operation-not-allowed': 'Phone sign-in must be enabled in Firebase Console.',
    'auth/unauthorized-domain':
      'This domain is not authorized for Firebase phone sign-in. Contact support.',
    'auth/invalid-app-credential':
      'Firebase could not verify this app. Check the authorized hosted domain, web configuration and reCAPTCHA setup.',
    'auth/captcha-check-failed': 'The security check failed. Retry on an authorized hosted domain.',
  }
  return code
    ? messages[code] || 'Phone verification failed. Retry or contact support.'
    : error instanceof Error
      ? error.message
      : 'Phone verification failed.'
}
