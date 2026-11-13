import type { EmailAdapter } from 'payload'

/** Never falls back to logging password-reset tokens to the console. */
export const platformEmail: EmailAdapter = () => ({
  name: 'dukaan-resend',
  defaultFromAddress: process.env.AUTH_EMAIL_FROM || 'disabled@example.invalid',
  defaultFromName: 'Dukaan AI',
  async sendEmail(message) {
    if (!process.env.RESEND_API_KEY || !process.env.AUTH_EMAIL_FROM) throw new Error('Transactional email is not configured.')
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.AUTH_EMAIL_FROM, to: message.to, subject: message.subject, html: message.html, text: message.text }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error('Email delivery failed.')
    return { accepted: true }
  },
})
