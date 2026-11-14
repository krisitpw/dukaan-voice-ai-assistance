import 'server-only'
import { getEngineSettings } from './engine-settings'
import { credentialStatus } from '../provider-credentials'
import { getStore } from '../mysql/store'
import { agoraClient } from './agora'
import { ApiError } from '../api-error'
export async function engineReadiness() {
  const [sarvam, agora, sc, ac] = await Promise.all([
    getEngineSettings('sarvam'),
    getEngineSettings('agora'),
    credentialStatus('sarvam'),
    credentialStatus('agora'),
  ])
  const store = await getStore(),
    sarvamIssues: string[] = [],
    agoraIssues: string[] = []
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
          'Agora-managed stages use only Agora account access and credits. No Sarvam or standalone provider key is used.',
      },
    },
  }
}
