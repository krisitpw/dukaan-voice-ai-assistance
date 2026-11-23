import { privateJSON } from '@/lib/voice/http'

export async function GET() {
  return privateJSON({ ok: true, service: 'dukaan-voice-tools' })
}
