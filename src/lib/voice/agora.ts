import 'server-only'
import { createHash } from 'node:crypto'
import { AgoraClient, Area, generateClientToken, generateConvoAIToken } from 'agora-agents'
import { resolveCredential, credentialStatus } from '../provider-credentials'
import { ApiError } from '../api-error'
import { validateAgoraProjectCredentials } from '../integration-validation'
import { getPool } from '../mysql/database'
import type { VoiceSettings } from './catalog'
import { voicePrompt } from './prompt'
import { commandSchema } from './commands'
import { z } from 'zod'
export type AgentInput = Parameters<AgoraClient['v3']['agents']['create']>[0]
const requestOptions = { timeoutInSeconds: 30, maxRetries: 0 }
export async function agoraClient() {
  const appId = await resolveCredential('agora', 'AGORA_APP_ID'),
    certificate = await resolveCredential('agora', 'AGORA_APP_CERTIFICATE')
  validateAgoraProjectCredentials(appId, certificate)
  const state = await credentialStatus('agora'),
    has = (name: string) => state.fields.some((field) => field.name === name && field.configured)
  const basic = has('AGORA_CUSTOMER_ID') && has('AGORA_CUSTOMER_SECRET')
  if (has('AGORA_CUSTOMER_ID') !== has('AGORA_CUSTOMER_SECRET'))
    throw new ApiError(
      422,
      'AGORA_CONFIGURATION',
      'Supply both REST customer credentials, or leave both blank for token authentication.',
    )
  const common = {
    area: Area.US as const,
    appId,
    appCertificate: certificate,
    v3: { baseUrl: 'https://preview.ai.agora.io' },
    timeoutInSeconds: 30,
    maxRetries: 0,
  }
  const client = basic
    ? new AgoraClient({
        ...common,
        customerId: await resolveCredential('agora', 'AGORA_CUSTOMER_ID'),
        customerSecret: await resolveCredential('agora', 'AGORA_CUSTOMER_SECRET'),
      })
    : new AgoraClient(common)
  return { client, appId, certificate }
}
export function isEndedAgoraSession(error: unknown) {
  const value = error as { statusCode?: number; body?: { reason?: string } }
  return (
    (value?.statusCode === 409 && value.body?.reason === 'TaskNotRunning') ||
    (value?.statusCode === 404 && value.body?.reason === 'TaskNotFound')
  )
}
export async function agoraCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof ApiError) throw error
    // SDK errors may carry upstream bodies and request headers. Never return them.
    const status =
      typeof (error as { statusCode?: unknown })?.statusCode === 'number'
        ? (error as { statusCode: number }).statusCode
        : null
    const upstream = error as { body?: { reason?: unknown; detail?: unknown } }
    if (
      status === 400 &&
      upstream.body?.reason === 'InvalidFieldValue' &&
      typeof upstream.body.detail === 'string' &&
      upstream.body.detail.includes('/pipeline/llm/url') &&
      upstream.body.detail.includes('not approved')
    )
      throw new ApiError(
        422,
        'AGORA_ENDPOINT_NOT_APPROVED',
        'Agora has not approved the selected LLM endpoint. Review the independent Agora managed configuration. A custom LLM endpoint is not permitted; Sarvam belongs only to its separate engine.',
      )
    if (status === 401 || status === 403)
      throw new ApiError(
        422,
        'AGORA_AUTH_FAILED',
        `Agora rejected authentication (${status}). Recheck the App ID and active certificate, or configure the paired REST customer credentials. Platform access is not verified.`,
      )

    throw new ApiError(
      502,
      'AGORA_REQUEST_FAILED',
      'Agora Platform request failed. Check project enablement, credentials, supported models and provider quota. No connection is verified.',
    )
  }
}
export function buildAgent(
  settings: VoiceSettings,
  language: string,
  test: boolean,
  tool?: { url: string; token: string },
  testSentence?: string,
): AgentInput {
  if (
    settings.asrProvider !== 'deepgram' ||
    settings.llmProvider !== 'openai' ||
    settings.ttsProvider !== 'openai'
  )
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'Agora uses only its independent managed Deepgram/OpenAI configuration. Sarvam cannot be placed in an Agora pipeline.',
    )
  return {
    agent_name: 'Dukaan Agora Assistant',
    instructions: voicePrompt(language, test),
    greeting: {
      mode: 'text',
      on: 'each_join',
      text:
        testSentence ||
        (language === 'en'
          ? 'Hello! How can I help with your shop?'
          : 'नमस्ते! बताइए, आज दुकान में क्या करना है?'),
    },
    pipeline: {
      mode: 'cascaded',
      asr: {
        vendor: 'deepgram',
        credential: { mode: 'managed' },
        model: settings.asrModel,
        language: language === 'en' ? 'en' : language === 'hinglish' ? 'multi' : 'hi',
      },
      tts: {
        vendor: 'openai',
        credential: { mode: 'managed' },
        params: { model: 'tts-1', voice: settings.agoraVoice || 'alloy' },
      },
      llm: {
        vendor: 'openai',
        style: 'openai',
        model: settings.llmModel,
        credential: { mode: 'managed' },
        max_history: 24,
        failure_message: 'माफ कीजिए, अभी जवाब नहीं मिल पाया। फिर कोशिश करें।',
        ...(tool
          ? {
              tools: [
                {
                  type: 'function',
                  name: 'ShopCommand',
                  description:
                    'Read scoped shop records or prepare a reviewed business draft. This tool never confirms or saves financial changes. Test mode cannot modify shop data.',
                  parameters: z.toJSONSchema(commandSchema),
                  execution: { mode: 'sync' },
                  server: {
                    method: 'POST',
                    url: tool.url,
                    headers: { Authorization: `Bearer ${tool.token}` },
                    timeout_ms: 20000,
                  },
                },
              ],
            }
          : {}),
      },
      turn_detection: {
        end_of_speech: { type: 'vad', silence_duration_ms: settings.silenceMs },
        interruption: settings.interruption
          ? { mode: 'start_of_speech' }
          : { mode: 'off', when_off: 'append' },
      },
    },
  }
}
export async function agentDependencies(settings: VoiceSettings) {
  // Managed stages are billed/authenticated by Agora. Never resolve another
  // provider's credential here, including Sarvam or standalone OpenAI keys.
  buildAgent(settings, 'hi', true)
}
export async function savedTestAgent(
  settings: VoiceSettings,
  language: string,
  testSentence?: string,
) {
  const connection = await agoraClient(),
    { client, appId, certificate } = connection
  await agentDependencies(settings)
  const agentInput = buildAgent(settings, language, true, undefined, testSentence)
  const hash = createHash('sha256')
    .update(JSON.stringify({ appId, certificate, agentInput, version: 2 }))
    .digest('hex')
  const [cached] = await getPool().query<any[]>(
    'SELECT remoteId FROM dukaan_voice_agents WHERE configHash=? AND appId=?',
    [hash, appId],
  )
  if (cached[0]) return { ...connection, agentId: cached[0].remoteId as string }
  const agent = await agoraCall(() => client.v3.agents.create(agentInput, requestOptions))
  await getPool().execute(
    'INSERT INTO dukaan_voice_agents (configHash,appId,remoteId,createdAt) VALUES (?,?,?,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE remoteId=VALUES(remoteId)',
    [hash, appId, agent.agent_id],
  )
  return { ...connection, agentId: agent.agent_id }
}
export const rtcClientToken = (
  appId: string,
  certificate: string,
  channel: string,
  uid: string,
  seconds = 900,
) =>
  generateClientToken({
    appId,
    appCertificate: certificate,
    channelName: channel,
    uid,
    tokenExpire: seconds,
    privilegeExpire: seconds,
  })
export const rtcAgentToken = (
  appId: string,
  certificate: string,
  channel: string,
  uid: string,
  seconds = 900,
) =>
  generateConvoAIToken({
    appId,
    appCertificate: certificate,
    channelName: channel,
    uid,
    tokenExpire: seconds,
    privilegeExpire: seconds,
  })
export async function verifyAgora() {
  const { client } = await agoraClient()
  await agoraCall(() => client.v3.agents.list({ limit: 1 }, requestOptions))
  return {
    verification: 'credentials',
    message:
      'Agora Platform account access verified. Start a live session to verify RTC audio and agent presence.',
  }
}
export { requestOptions }
