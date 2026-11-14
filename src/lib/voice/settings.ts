import 'server-only'
import { getPool } from '../mysql/database'
import { voiceSettingsSchema, defaultVoiceSettings, type VoiceSettings } from './catalog'
export async function getVoiceSettings(): Promise<VoiceSettings> {
  const [rows] = await getPool().query<any[]>(
    'SELECT config FROM dukaan_voice_settings WHERE id=?',
    ['platform'],
  )
  return rows[0]
    ? voiceSettingsSchema.parse(
        typeof rows[0].config === 'string' ? JSON.parse(rows[0].config) : rows[0].config,
      )
    : defaultVoiceSettings
}
export async function saveVoiceSettings(input: unknown) {
  const config = voiceSettingsSchema.parse(input)
  await getPool().execute(
    'INSERT INTO dukaan_voice_settings (id,config,updatedAt) VALUES (?, ?, UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE config=VALUES(config),updatedAt=VALUES(updatedAt)',
    ['platform', JSON.stringify(config)],
  )
  return config
}
