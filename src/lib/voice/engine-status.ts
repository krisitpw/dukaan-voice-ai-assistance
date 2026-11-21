import 'server-only'
import { getEngineSettings } from './engine-settings'
import { defaultSarvamEngine } from './engines'
import { credentialStatus } from '../provider-credentials'
import { getStore } from '../mysql/store'
import { agoraClient } from './agora'
import { ApiError } from '../api-error'
import { activeMurfIntegration } from '../murf'
export async function engineReadiness() {
  const sarvamSettings = await getEngineSettings('sarvam').then(
    (settings) => ({ settings, valid: true }),
    () => ({ settings: defaultSarvamEngine, valid: false }),
  )
  const [agora, sc, ac] = await Promise.all([
    getEngineSettings('agora'),
    credentialStatus('sarvam'),
    credentialStatus('agora'),
  ])
  const store = await getStore(),
    sarvamIssues: string[] = [],
    agoraIssues: string[] = []
  const sarvam = sarvamSettings.settings
  if (!sarvamSettings.valid)
    sarvamIssues.push('Review the separate Sarvam engine settings; Agora remains independent.')
  if (!sc.configured) sarvamIssues.push('Save the Sarvam API key in its encrypted provider form.')
  for (const capability of ['stt', 'llm', 'tts'])
    if (
      !(
        await store.count({
          collection: 'platform-integrations',
          overrideAccess: true,
          where: {
            provider: { equals: 'sarvam' },
            capability: { equals: capability },
            enabled: { equals: true },
          },
        })
      ).totalDocs
    )
      sarvamIssues.push(`Enable the separate Sarvam ${capability.toUpperCase()} service entry.`)
  if (!ac.configured)
    agoraIssues.push('Save Agora App ID and App Certificate in the Agora credential form.')
  else
    try {
      await agoraClient()
    } catch (error) {
      agoraIssues.push(
        error instanceof ApiError ? error.message : 'Review the Agora project configuration.',
      )
    }
  if (agora.ttsProvider === 'murf') {
    try {
      await activeMurfIntegration(true)
      const murfCredentials = await credentialStatus('murf')
      if (!murfCredentials.configured)
        agoraIssues.push('Save the Murf API key in its encrypted AI Provider configuration.')
    } catch (error) {
      agoraIssues.push(
        error instanceof ApiError
          ? error.message
          : 'Review the enabled default Murf TTS integration.',
      )
    }
  }
  if (
    !(
      await store.count({
        collection: 'platform-integrations',
        overrideAccess: true,
        where: {
          provider: { equals: 'agora' },
          capability: { equals: 'transport' },
          enabled: { equals: true },
        },
      })
    ).totalDocs
  )
    agoraIssues.push('Enable the Agora service entry.')
  return {
    engines: {
      sarvam: {
        settings: sarvam,
        issues: sarvamIssues,
        ttsIssues: sarvamIssues.filter(
          (issue) => issue.includes('API key') || issue.includes('TTS'),
        ),
        credentialsConfigured: sc.configured,
      },
      agora: {
        settings: agora,
        issues: agoraIssues,
        credentialsConfigured: ac.configured,
        notice:
          'Agora ARES provides managed Hindi recognition, Agora-managed OpenAI understands commands, and Murf Falcon 2.1 streams Hindi speech through an Agora BYOK secret.',
      },
    },
  }
}
