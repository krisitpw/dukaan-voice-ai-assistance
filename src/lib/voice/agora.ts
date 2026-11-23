import 'server-only'
import { createHash } from 'node:crypto'
import {
  AgoraClient,
  Area,
  generateClientToken,
  generateConvoAIToken,
  secretRef,
} from 'agora-agents'
import { resolveCredential, credentialStatus } from '../provider-credentials'
import { ApiError } from '../api-error'
import { timed } from '../performance'
import { validateAgoraProjectCredentials } from '../integration-validation'
import { getPool } from '../mysql/database'
import type { VoiceSettings } from './catalog'
import { voicePrompt } from './prompt'
import { agoraToolArguments } from './agora-tool'
import { z } from 'zod'
import { activeMurfIntegration, type MurfIntegration } from '../murf'
import { MURF_AGORA_SECRET_KEY, MURF_AGORA_SECRET_SET } from '../murf-contract'
// Ephemeral sessions accept PublicAgentInput, which deliberately excludes the
// saved-agent metadata field `agent_name`.
export type AgentInput = Parameters<AgoraClient['v3']['sessions']['startEphemeral']>[0]['agent']
const requestOptions = { timeoutInSeconds: 30, maxRetries: 0 }
export type AgoraDiagnosticContext = { requestId?: string; stage?: string }

function upstreamFailure(error: unknown) {
  const value = error as {
    statusCode?: unknown
    body?: { reason?: unknown; detail?: unknown }
    reason?: unknown
    detail?: unknown
    requestId?: unknown
    message?: unknown
  }
  const status = typeof value?.statusCode === 'number' ? value.statusCode : null
  const reason =
    typeof value?.reason === 'string'
      ? value.reason
      : typeof value?.body?.reason === 'string'
        ? value.body.reason
        : null
  const rawDetail =
    typeof value?.detail === 'string'
      ? value.detail
      : typeof value?.body?.detail === 'string'
        ? value.body.detail
        : status !== null
          ? `Agora returned HTTP ${status}${reason ? ` (${reason})` : ''}.`
          : typeof value?.message === 'string'
            ? value.message
            : 'Agora request failed.'
  // Error details can echo request values. Keep useful diagnostics while removing
  // credential-like values, long opaque tokens, and query-string contents.
  const message = rawDetail
    .replace(
      /(api[_ -]?key|access[_ -]?token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi,
      '$1=[redacted]',
    )
    .replace(/\b[A-Za-z0-9_-]{24,}\b/g, '[redacted]')
    .replace(/([?&][^=&#]+)=([^&#\s]*)/g, '$1=[redacted]')
    .slice(0, 500)
  return {
    status,
    reason,
    message,
    agoraRequestId: typeof value?.requestId === 'string' ? value.requestId.slice(0, 120) : null,
  }
}

export function reportAgoraStartupFailure(error: unknown, context: AgoraDiagnosticContext) {
  const upstream = upstreamFailure(error)
  const diagnostic = {
    provider: 'agora',
    requestId: context.requestId || 'unknown',
    stage: context.stage || 'provider_request',
    timestamp: new Date().toISOString(),
    httpStatus: upstream.status,
    agoraCode: upstream.reason,
    agoraRequestId: upstream.agoraRequestId,
    message: upstream.message,
  }
  console.error('[Agora voice startup]', diagnostic)
  const status =
    upstream.status && upstream.status >= 400 && upstream.status <= 599 ? upstream.status : 502
  const code = upstream.reason
    ? `AGORA_${upstream.reason.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`
    : 'AGORA_REQUEST_FAILED'
  return new ApiError(
    status,
    code,
    upstream.reason === 'InvalidPermission'
      ? `Agora rejected project authentication during ${diagnostic.stage}. Verify the App ID, active App Certificate, or paired Customer ID and Customer Secret.`
      : upstream.message === 'Agora request failed.'
        ? `Agora request failed during ${diagnostic.stage}. Check the diagnostic request ID.`
        : upstream.message,
    diagnostic,
  )
}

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
export async function agoraCall<T>(
  run: () => Promise<T>,
  context?: AgoraDiagnosticContext,
): Promise<T> {
  try {
    return await timed('provider', run)
  } catch (error) {
    if (error instanceof ApiError) throw error
    // SDK errors may carry upstream bodies and request headers. Never return them.
    const upstream = upstreamFailure(error)
    if (
      upstream.status === 400 &&
      upstream.reason === 'InvalidFieldValue' &&
      upstream.message.includes('/pipeline/llm/url') &&
      upstream.message.includes('not approved')
    )
      throw context
        ? reportAgoraStartupFailure(error, context)
        : new ApiError(
            422,
            'AGORA_ENDPOINT_NOT_APPROVED',
            'Agora has not approved the selected LLM endpoint. Review the Agora managed configuration.',
          )
    if (context) throw reportAgoraStartupFailure(error, context)
    if (upstream.status === 401 || upstream.status === 403)
      throw new ApiError(
        upstream.status,
        'AGORA_AUTH_FAILED',
        `Agora rejected authentication (${upstream.status}). Verify the App ID, active App Certificate, or paired REST customer credentials.`,
        { provider: 'agora', httpStatus: upstream.status, agoraCode: upstream.reason },
      )

    throw new ApiError(
      upstream.status && upstream.status >= 400 && upstream.status <= 599 ? upstream.status : 502,
      upstream.reason
        ? `AGORA_${upstream.reason.replace(/[^A-Za-z0-9]+/g, '_').toUpperCase()}`
        : 'AGORA_REQUEST_FAILED',
      upstream.message,
      {
        provider: 'agora',
        httpStatus: upstream.status,
        agoraCode: upstream.reason,
        agoraRequestId: upstream.agoraRequestId,
      },
    )
  }
}
export function buildAgent(
  settings: VoiceSettings,
  language: string,
  test: boolean,
  tool?: { url: string; token: string },
  testSentence?: string,
  murf?: MurfIntegration,
  localFallback = false,
): AgentInput {
  if (settings.asrProvider !== 'ares' || settings.llmProvider !== 'openai')
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'Agora voice sessions require Agora ARES speech recognition and Agora-managed OpenAI understanding. Sarvam cannot be placed in an Agora pipeline.',
    )
  if (settings.ttsProvider !== 'murf')
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'Agora voice sessions use Murf for Hindi speech output.',
    )
  if (!murf)
    throw new ApiError(
      422,
      'MURF_CONFIGURATION',
      'Configure and enable the Murf TTS integration first.',
    )
  return {
    instructions: voicePrompt(language, test, localFallback),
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
        credential: { mode: 'managed' },
        vendor: 'ares',
        language: language === 'en' ? 'en-IN' : 'hi-IN',
        params: {
          keywords: [
            'दुकान दोस्त',
            'चीनी',
            'चावल',
            'आटा',
            'दाल',
            'तेल',
            'रमेश',
            'उधार',
            'बिल',
            'भुगतान',
            'नकद',
            'यूपीआई',
          ],
        },
      },
      tts: {
        vendor: 'murf',
        credential: {
          mode: 'byok',
          fields: { api_key: secretRef(MURF_AGORA_SECRET_SET, MURF_AGORA_SECRET_KEY) },
        },
        url: murf.baseUrl,
        params: {
          voiceId: murf.voiceId,
          locale: murf.locale,
          rate: murf.rate,
          pitch: murf.pitch,
          model: murf.model,
          sample_rate: murf.sampleRate,
        },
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
                  parameters: z.toJSONSchema(agoraToolArguments),
                  execution: { mode: 'sync' },
                  server: {
                    method: 'POST',
                    url: tool.url,
                    headers: { Authorization: `Bearer ${tool.token}` },
                    body: {
                      arguments: '{{args.command}}',
                      draftRevision: '{{args.draftRevision}}',
                      toolCallId: '{{tool_call_id}}',
                    },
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
export async function ensureMurfAgoraSecret(
  client: Awaited<ReturnType<typeof agoraClient>>['client'],
  appId: string,
  value: string,
  context: AgoraDiagnosticContext,
) {
  const setName = MURF_AGORA_SECRET_SET
  try {
    await client.secrets.get({ appid: appId, name: setName }, requestOptions)
  } catch (error) {
    const upstream = upstreamFailure(error)
    if (upstream.status !== 404 || upstream.reason !== 'ResourceNotFound')
      throw reportAgoraStartupFailure(error, { ...context, stage: 'murf_secret_lookup' })
    try {
      await client.secrets.create(
        { appid: appId, name: setName, secrets: { [MURF_AGORA_SECRET_KEY]: value } },
        requestOptions,
      )
      return
    } catch (createError) {
      const createFailure = upstreamFailure(createError)
      if (createFailure.status !== 409 || createFailure.reason !== 'SecretSetAlreadyExists')
        throw reportAgoraStartupFailure(createError, { ...context, stage: 'murf_secret_create' })
      // Another request created the shared secret set between lookup and create.
    }
  }
  await agoraCall(
    () =>
      client.secrets.setKey(
        { appid: appId, name: setName, key: MURF_AGORA_SECRET_KEY, value },
        requestOptions,
      ),
    { ...context, stage: 'murf_secret_write' },
  )
}

export async function agentDependencies(
  settings: VoiceSettings,
  context: AgoraDiagnosticContext = {},
) {
  if (settings.ttsProvider !== 'murf') {
    // Managed stages are billed/authenticated by Agora. Never resolve another
    // provider's credential here, including Sarvam or standalone OpenAI keys.
    buildAgent(settings, 'hi', true)
    return undefined
  }
  const murf = await activeMurfIntegration(true)
  const key = await resolveCredential('murf', 'MURF_API_KEY')
  const { client, appId } = await agoraClient()
  await ensureMurfAgoraSecret(client, appId, key, context)
  buildAgent(settings, 'hi', true, undefined, undefined, murf)
  return murf
}
export async function savedTestAgent(
  settings: VoiceSettings,
  language: string,
  testSentence?: string,
  context: AgoraDiagnosticContext = {},
) {
  const connection = await agoraClient(),
    { client, appId, certificate } = connection
  const murf = await agentDependencies(settings, context)
  const agentInput = {
    ...buildAgent(settings, language, true, undefined, testSentence, murf),
    agent_name: 'Dukaan Agora Assistant',
  }
  const hash = createHash('sha256')
    .update(JSON.stringify({ appId, certificate, agentInput, version: 2 }))
    .digest('hex')
  const [cached] = await getPool().query<any[]>(
    'SELECT remoteId FROM dukaan_voice_agents WHERE configHash=? AND appId=?',
    [hash, appId],
  )
  if (cached[0]) return { ...connection, agentId: cached[0].remoteId as string }
  const agent = await agoraCall(() => client.v3.agents.create(agentInput, requestOptions), {
    ...context,
    stage: 'agent_creation',
  })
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
