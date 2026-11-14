import 'server-only'
import { getPool } from '../mysql/database'
import { getVoiceSettings } from './settings'
import { agoraEngineSchema, sarvamEngineSchema, type VoiceEngine } from './engines'
export async function getEngineSettings(
  engine: 'sarvam',
): Promise<ReturnType<typeof sarvamEngineSchema.parse>>
export async function getEngineSettings(
  engine: 'agora',
): Promise<ReturnType<typeof agoraEngineSchema.parse>>
export async function getEngineSettings(engine: VoiceEngine): Promise<any>
export async function getEngineSettings(engine: VoiceEngine) {
  const [rows] = await getPool().query<any[]>(
    'SELECT config FROM dukaan_voice_settings WHERE id=?',
    [engine],
  )
  const schema = engine === 'sarvam' ? sarvamEngineSchema : agoraEngineSchema
  if (rows[0])
    return schema.parse(
      typeof rows[0].config === 'string' ? JSON.parse(rows[0].config) : rows[0].config,
    )
  if (engine === 'sarvam') {
    const old = await getVoiceSettings()
    return sarvamEngineSchema.parse({
      asrModel: old.asrProvider === 'sarvam' ? old.asrModel : 'saaras:v4',
      llmModel:
        old.llmProvider === 'sarvam'
          ? old.llmModel || 'sarvam-105b-conversations'
          : 'sarvam-105b-conversations',
      ttsModel: old.standaloneModel,
      voice: old.standaloneVoice,
      language: old.language,
      pace: old.pace,
      sampleRate: old.sampleRate,
    })
  }
  return agoraEngineSchema.parse({})
}
export async function saveEngineSettings(engine: VoiceEngine, input: unknown) {
  const config = (engine === 'sarvam' ? sarvamEngineSchema : agoraEngineSchema).parse(input)
  await getPool().execute(
    'INSERT INTO dukaan_voice_settings (id,config,updatedAt) VALUES (?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE config=VALUES(config),updatedAt=VALUES(updatedAt)',
    [engine, JSON.stringify(config)],
  )
  return config
}
