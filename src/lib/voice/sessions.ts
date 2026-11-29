import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { getPool } from '../mysql/database'
import { getStore, type MySQLStore } from '../mysql/store'
import { ApiError } from '../api-error'
import { requireEnabledProvider } from '../provider-manager'
import { requireFeature, usageSummary } from '../subscriptions'
import { requireVoiceAllowance } from './allowance'
import { credentialStatus } from '../provider-credentials'
import type { MurfIntegration } from '../murf'
import { getEngineSettings } from './engine-settings'
import { sarvamSnapshot, agoraSnapshot, comparisonSentences } from './engines'
import { voiceSettingsSchema, startSessionSchema } from './catalog'
import {
  agoraClient,
  agoraCall,
  reportAgoraStartupFailure,
  isEndedAgoraSession,
  agentDependencies,
  buildAgent,
  savedTestAgent,
  rtcClientToken,
  rtcAgentToken,
  requestOptions,
} from './agora'
import {
  loadSession,
  findActiveVoiceSession,
  readConversation,
  conversationView,
  restoreDraftIntoSession,
  saveConversation,
  shopOf,
  type VoiceUser,
  type VoiceSession,
} from './repository'
import { resolveToolOrigin, verifyPublicToolOrigin } from './tool-origin'
import { correlatePerformance } from '../performance'
export async function startVoiceSession(user: VoiceUser, input: unknown) {
  const submitted = startSessionSchema.parse(input)
  const diagnostics = { requestId: submitted.requestId }
  const requestHash = createHash('sha256').update(JSON.stringify(submitted)).digest('hex')
  const engine = submitted.engine || (submitted.transport === 'agora' ? 'agora' : 'sarvam')
  const transport = engine === 'agora' ? 'agora' : 'browser'
  if (submitted.transport && submitted.transport !== transport)
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'The transport does not belong to the selected engine.',
    )
  const toolOrigin = engine === 'agora' && submitted.mode === 'shop' ? resolveToolOrigin() : null
  if (toolOrigin?.mode === 'remote') await verifyPublicToolOrigin(toolOrigin.origin)
  if (
    submitted.asrProvider &&
    !(engine === 'sarvam' ? submitted.asrProvider === 'sarvam' : submitted.asrProvider === 'ares')
  )
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'ASR must belong to the selected independent engine.',
    )
  if (
    submitted.testSentence &&
    (submitted.mode !== 'test' ||
      !(comparisonSentences as readonly string[]).includes(submitted.testSentence))
  )
    throw new ApiError(422, 'INVALID_SAMPLE', 'Choose a listed comparison sentence in test mode.')
  const engineSettings = await getEngineSettings(engine)
  if (engine === 'sarvam') {
    const { sarvamEngineSchema } = await import('./engines')
    Object.assign(
      engineSettings,
      sarvamEngineSchema.parse({
        ...engineSettings,
        ...(submitted.standaloneModel ? { ttsModel: submitted.standaloneModel } : {}),
        ...(submitted.standaloneVoice ? { voice: submitted.standaloneVoice } : {}),
        ...(submitted.asrModel ? { asrModel: submitted.asrModel } : {}),
        ...(submitted.asrLanguage ? { language: submitted.asrLanguage } : {}),
      }),
    )
  }
  if (
    engine === 'agora' &&
    (submitted.standaloneModel ||
      submitted.standaloneVoice ||
      submitted.nativeVoice ||
      submitted.asrLanguage ||
      submitted.asrModel)
  )
    throw new ApiError(
      422,
      'ENGINE_MISMATCH',
      'Configure Agora models in its independent settings; Sarvam overrides cannot enter an Agora session.',
    )
  const body = { ...submitted, transport },
    settings = engine === 'sarvam' ? sarvamSnapshot(engineSettings) : agoraSnapshot(engineSettings),
    shop = shopOf(user),
    id = randomUUID(),
    channel = 'dukaan_' + id.replaceAll('-', '')
  let agoraMurfSettings: MurfIntegration | undefined
  if (engine === 'sarvam') {
    for (const capability of ['stt', 'llm', 'tts'] as const)
      await requireEnabledProvider('sarvam', capability)
    if (!(await credentialStatus('sarvam')).configured)
      throw new ApiError(503, 'SARVAM_NOT_CONFIGURED', 'Save the independent Sarvam API key first.')
  }
  if (body.transport === 'agora') {
    const enabled = await (
      await getStore()
    ).count({
      collection: 'platform-integrations',
      overrideAccess: true,
      where: {
        provider: { equals: 'agora' },
        capability: { equals: 'transport' },
        enabled: { equals: true },
      },
    })
    if (!enabled.totalDocs)
      throw new ApiError(
        503,
        'TRANSPORT_DISABLED',
        'Enable Agora transport in the existing Superadmin provider settings before testing.',
      )
    try {
      agoraMurfSettings = await agentDependencies(settings, diagnostics)
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw reportAgoraStartupFailure(error, { ...diagnostics, stage: 'provider_configuration' })
    }
  }
  const localToolFallback = toolOrigin?.mode === 'local'
  await getPool().execute(
    "UPDATE dukaan_voice_sessions SET context=CASE WHEN JSON_UNQUOTE(JSON_EXTRACT(config,'$.hasDraft'))='0' THEN NULL ELSE context END,toolHash=NULL WHERE expiresAt<UTC_TIMESTAMP(3) AND (context IS NOT NULL OR toolHash IS NOT NULL)",
  )
  const row = await (
    await getStore()
  ).withShopLock(shop, async (store) => {
    const cx = store.getTransactionConnection()
    const [previous] = await cx.query<any[]>(
      'SELECT id FROM dukaan_voice_sessions WHERE shop=? AND userId=? AND requestId=?',
      [shop, user.id, body.requestId],
    )
    if (previous[0]) return loadSession(user, previous[0].id, store, false, true)
    const active = await findActiveVoiceSession(user, store)
    if (active)
      throw new ApiError(
        409,
        'SESSION_ACTIVE',
        'End your existing voice session before starting another one.',
        active,
      )
    const { subscription, plan } = await requireFeature(shop, undefined, store),
      usage = await usageSummary(shop, subscription!.startsAt, store)
    const seconds = Math.min(
      settings.maxSessionSeconds,
      requireVoiceAllowance(plan!, usage, subscription!.endsAt, body.transport === 'agora'),
    )
    const duration = body.transport === 'agora' ? seconds : settings.maxSessionSeconds
    await cx.execute(
      'INSERT INTO dukaan_voice_sessions (id,shop,userId,requestId,transport,mode,status,config,channel,clientUid,agentUid,expiresAt,createdAt,updatedAt) VALUES (?,?,?,?,?,?,?,?,?,?,?,DATE_ADD(UTC_TIMESTAMP(3), INTERVAL ? SECOND),UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))',
      [
        id,
        shop,
        user.id,
        body.requestId,
        body.transport,
        body.mode,
        body.transport === 'agora' ? 'starting' : 'active',
        JSON.stringify({
          engine,
          engineSettings,
          requestHash,
          settings,
          language: body.language,
          ...(localToolFallback ? { localToolFallback: true } : {}),
          ...(submitted.autoSaveOrdinaryBills === true && body.mode === 'shop'
            ? { autoSaveOrdinaryBills: true }
            : {}),
        }),
        channel,
        'u_' + id.replaceAll('-', '').slice(0, 18),
        'a_' + id.replaceAll('-', '').slice(0, 18),
        duration,
      ],
    )
    const row = await loadSession(user, id, store)
    const initialContext = body.restoreDraftFrom
      ? await restoreDraftIntoSession(user, body.restoreDraftFrom, row, store)
      : { history: [], revision: 0 }
    if (body.transport === 'agora') {
      const event = await store.create({
        collection: 'usage-events',
        overrideAccess: true,
        data: { shop, capability: 'stt', provider: 'agora', units: seconds, success: false },
      })
      const llmEvent = await store.create({
        collection: 'usage-events',
        overrideAccess: true,
        data: { shop, capability: 'llm', provider: 'agora-session', units: 1, success: false },
      })
      await saveConversation(store, row, {
        ...initialContext,
        usageId: event.id,
        llmUsageId: llmEvent.id,
      })
    }
    return row
  })
  correlatePerformance({ sessionId: row.id, action: 'start' })
  if (row.id !== id) {
    if (
      new Date(row.expiresAt).getTime() <= Date.now() ||
      !['starting', 'active'].includes(row.status)
    )
      throw new ApiError(
        409,
        'SESSION_CLOSED',
        'This start request belongs to a closed session. Use a new request for a new conversation.',
      )
    if (
      (row.config.requestHash && row.config.requestHash !== requestHash) ||
      row.transport !== body.transport ||
      row.mode !== body.mode
    )
      throw new ApiError(
        409,
        'REQUEST_CHANGED',
        'A start request ID cannot be reused for different options.',
      )
    if (row.transport === 'agora' && !row.remoteId)
      throw new ApiError(
        409,
        'START_PENDING',
        'That session start is pending or failed. Check status instead of starting another remote session.',
      )
    return sessionClient(user, row)
  }
  if (body.transport === 'browser') return sessionClient(user, row)
  let remoteId: string | undefined
  let startupStage = 'credential_validation'
  try {
    const connection = await agoraClient(),
      { client, appId, certificate } = connection
    startupStage = 'rtc_agent_token_generation'
    const token = rtcAgentToken(appId, certificate, row.channel, row.agentUid)
    const transport = {
      type: 'rtc' as const,
      channel: row.channel,
      uid: row.agentUid,
      subscribe_uids: [row.clientUid],
      token,
      audio_scenario: 'aiserver' as const,
    }
    const lifecycle = {
      idle_timeout_ms: settings.idleSeconds * 1000,
      max_duration_ms: Math.max(1000, new Date(row.expiresAt).getTime() - Date.now()),
    }
    const common = {
      transport,
      lifecycle,
      data_policy: { retention: 'none' as const },
      idempotencyKey: row.id,
    }
    let remote
    if (body.mode === 'test') {
      startupStage = 'agent_creation'
      const saved = await savedTestAgent(settings, body.language, body.testSentence, diagnostics)
      startupStage = 'session_start'
      remote = await agoraCall(
        () => client.v3.sessions.start({ ...common, agent_id: saved.agentId }, requestOptions),
        { ...diagnostics, stage: startupStage },
      )
    } else {
      const secret = localToolFallback ? null : randomBytes(32).toString('base64url')
      if (secret) {
        const hash = createHash('sha256').update(secret).digest('hex')
        await getPool().execute('UPDATE dukaan_voice_sessions SET toolHash=? WHERE id=?', [
          hash,
          row.id,
        ])
      }
      const agent = buildAgent(
        settings,
        body.language,
        false,
        localToolFallback
          ? undefined
          : {
              url: `${toolOrigin?.mode === 'remote' ? toolOrigin.origin : ''}/app-api/voice/tools/${row.id}`,
              token: secret!,
            },
        undefined,
        agoraMurfSettings,
        localToolFallback,
      )
      // Ephemeral configuration binds the tool capability to this shop/user/session.
      startupStage = 'session_start'
      remote = await agoraCall(
        () => client.v3.sessions.startEphemeral({ ...common, agent }, requestOptions),
        { ...diagnostics, stage: startupStage },
      )
    }
    remoteId = remote.agent_session_id
    await getPool().execute(
      'UPDATE dukaan_voice_sessions SET remoteId=?,status=?,config=?,updatedAt=UTC_TIMESTAMP(3) WHERE id=?',
      [remoteId, 'active', JSON.stringify({ ...row.config, appId }), row.id],
    )
    const startedContext = readConversation(await loadSession(user, row.id))
    if (startedContext.llmUsageId)
      await (
        await getStore()
      ).update({
        collection: 'usage-events',
        id: startedContext.llmUsageId,
        data: { success: true },
        overrideAccess: true,
      })
    row.remoteId = remoteId
    row.status = 'active'
    row.config.appId = appId
    return sessionClient(user, row)
  } catch (error) {
    const startupError =
      error instanceof ApiError || !error
        ? error
        : reportAgoraStartupFailure(error, { ...diagnostics, stage: startupStage })
    if (remoteId) {
      try {
        const { client } = await agoraClient()
        await client.v3.sessions.stop({ agentSessionId: remoteId }, requestOptions)
      } catch {
        /* Remote duration and idle limits remain the hard stop. */
      }
    }
    await getPool().execute(
      "UPDATE dukaan_voice_sessions SET status='failed',updatedAt=UTC_TIMESTAMP(3) WHERE id=?",
      [row.id],
    )
    const context = readConversation(await loadSession(user, row.id, undefined, false, true))
    if (context.llmUsageId)
      await (
        await getStore()
      ).update({
        collection: 'usage-events',
        id: context.llmUsageId,
        data: { units: 0, success: false, errorCode: 'AGORA_START_FAILED' },
        overrideAccess: true,
      })
    if (context.usageId)
      await (
        await getStore()
      ).update({
        collection: 'usage-events',
        id: context.usageId,
        data: { units: 0, success: false, errorCode: 'AGORA_START_FAILED' },
        overrideAccess: true,
      })
    throw startupError
  }
}
export async function resumeVoiceSession(
  user: VoiceUser,
  id: string,
  mode: 'shop' | 'test',
  store?: MySQLStore,
  expectedEngine?: 'agora' | 'sarvam',
) {
  const row = await loadSession(user, id, store)
  if (expectedEngine && row.config.engine !== expectedEngine)
    throw new ApiError(
      409,
      'SESSION_ENGINE_MISMATCH',
      'The previous conversation uses a different voice engine. Close it explicitly or reconnect from its separate testing screen; no engine was switched.',
    )
  if (!['active', 'RUNNING'].includes(row.status))
    throw new ApiError(
      409,
      'SESSION_NOT_READY',
      'The previous session is not ready to reconnect. Close it before starting another.',
    )
  if (row.mode !== mode)
    throw new ApiError(
      409,
      'SESSION_MODE_MISMATCH',
      'The previous conversation uses a different mode. Close it before starting another.',
    )
  await requireFeature(shopOf(user), undefined, store)
  if (row.transport === 'agora') {
    const current = await voiceSessionStatus(user, id)
    if (current.status === 'stopped' || current.expired)
      throw new ApiError(
        409,
        'SESSION_CLOSED',
        'The previous voice session ended. Close it and start a new conversation.',
      )
  }
  const context = readConversation(row)
  return {
    ...(await sessionClient(user, row)),
    ...conversationView(context),
    language: row.config.language || user.language || 'hi',
    lastResponse:
      [...context.history]
        .reverse()
        .find(
          (message) =>
            message.role === 'assistant' && !message.content.startsWith('Backend confirmed'),
        )?.content || null,
  }
}
export async function sessionClient(user: VoiceUser, row: VoiceSession) {
  if (!row.config.engine)
    throw new ApiError(
      409,
      'LEGACY_SESSION',
      'End the previous voice session and start an independent engine session.',
    )
  if (row.transport === 'browser')
    return {
      ok: true,
      sessionId: row.id,
      engine: row.config.engine || 'sarvam',
      transport: row.transport,
      localToolFallback: false,
      mode: row.mode,
      status: row.status,
      expiresAt: new Date(row.expiresAt).toISOString(),
      settings: row.config.engineSettings,
      ...conversationView(readConversation(row)),
    }
  const { appId, certificate } = await agoraClient()
  if (row.config.appId && row.config.appId !== appId)
    throw new ApiError(
      409,
      'PROJECT_CHANGED',
      'The Agora project changed. End the old session before reconnecting.',
    )
  return {
    ok: true,
    sessionId: row.id,
    engine: 'agora',
    transport: 'agora',
    mode: row.mode,
    status: row.status,
    appId,
    channel: row.channel,
    uid: row.clientUid,
    agentUid: row.agentUid,
    localToolFallback: row.config.localToolFallback === true,
    token: rtcClientToken(appId, certificate, row.channel, row.clientUid),
    tokenExpiresAt: Date.now() + 900000,
    expiresAt: new Date(row.expiresAt).toISOString(),
    settings: row.config.engineSettings,
    ...conversationView(readConversation(row)),
  }
}
export async function stopVoiceSession(
  user: VoiceUser,
  id: string,
  remoteAlreadyEnded = false,
  remoteFailed = false,
  preserveDraft = false,
) {
  const row = await loadSession(user, id, undefined, false, true)
  if (row.status === 'stopped') {
    if (!preserveDraft && row.context)
      await getPool().execute(
        'UPDATE dukaan_voice_sessions SET context=NULL,updatedAt=UTC_TIMESTAMP(3) WHERE id=? AND shop=? AND userId=?',
        [id, row.shop, row.userId],
      )
    return { ok: true, status: 'stopped' }
  }
  if (row.remoteId && !remoteAlreadyEnded) {
    const { client, appId } = await agoraClient()
    if (row.config.appId && row.config.appId !== appId)
      throw new ApiError(
        409,
        'PROJECT_CHANGED',
        'Restore the previous Agora project credentials to stop this session safely.',
      )
    await agoraCall(async () => {
      try {
        await client.v3.sessions.stop({ agentSessionId: row.remoteId! }, requestOptions)
      } catch (error) {
        if (!isEndedAgoraSession(error)) throw error
        // Already-ended is an idempotent stop, not a second failure. Retrieve
        // the archived state where available to avoid charging a failed launch.
        try {
          const remote = await client.v3.sessions.get(
            { agentSessionId: row.remoteId! },
            requestOptions,
          )
          remoteFailed = remote.status === 'FAILED'
        } catch (lookup) {
          if (!isEndedAgoraSession(lookup)) throw lookup
        }
      }
    })
  }

  await (
    await getStore()
  ).withShopLock(row.shop, async (store) => {
    const locked = await loadSession(user, id, store, true, true)
    if (locked.status === 'stopped') return
    const context = readConversation(locked)
    if (context.usageId)
      await store.update({
        collection: 'usage-events',
        id: context.usageId,
        data: {
          units: remoteFailed
            ? 0
            : Math.max(
                1,
                Math.min(
                  (Date.now() - new Date(row.createdAt).getTime()) / 1000,
                  (new Date(row.expiresAt).getTime() - new Date(row.createdAt).getTime()) / 1000,
                ),
              ),
          success: !remoteFailed,
          ...(remoteFailed ? { errorCode: 'AGORA_AGENT_FAILED' } : {}),
        },
        overrideAccess: true,
      })
    if (remoteFailed && context.llmUsageId)
      await store.update({
        collection: 'usage-events',
        id: context.llmUsageId,
        data: { success: false, units: 0, errorCode: 'AGORA_AGENT_FAILED' },
        overrideAccess: true,
      })
    if (preserveDraft && context.draft) await saveConversation(store, locked, context)
    await store
      .getTransactionConnection()
      .execute(
        `UPDATE dukaan_voice_sessions SET status='stopped',context=${preserveDraft && context.draft ? 'context' : 'NULL'},toolHash=NULL,updatedAt=UTC_TIMESTAMP(3) WHERE id=?`,
        [id],
      )
  })
  return { ok: true, status: 'stopped' }
}
export async function voiceSessionStatus(user: VoiceUser, id: string, checkRemote = true) {
  correlatePerformance({ sessionId: id, action: 'status' })
  const row = await loadSession(user, id, undefined, false, true)
  let remoteStatus: string | undefined
  let remoteFailure: string | undefined
  if (checkRemote && row.remoteId && row.status !== 'stopped') {
    const { client } = await agoraClient()
    const remote = await agoraCall(() =>
      client.v3.sessions.get({ agentSessionId: row.remoteId! }, requestOptions),
    )
    remoteStatus = remote.status
    if (remote.status === 'FAILED')
      remoteFailure = String((remote as any).message || '').includes('RTC connection error')
        ? 'Agora could not join its RTC channel. Check the Agora RTC project configuration, active certificate and network access. Sarvam is independent of this error.'
        : 'The Agora managed agent failed. Check its project permissions, managed model access and account quota.'
    if (['STOPPED', 'FAILED'].includes(remote.status)) {
      await stopVoiceSession(user, id, true, remote.status === 'FAILED', true)
      row.status = 'stopped'
    }
  }
  const context = readConversation(row)
  return {
    ok: true,
    sessionId: row.id,
    engine: row.config.engine || 'legacy',
    status: row.status,
    remoteStatus,
    remoteFailure,
    mode: row.mode,
    transport: row.transport,
    expiresAt: new Date(row.expiresAt).toISOString(),
    ...conversationView(context),
    expired: new Date(row.expiresAt).getTime() < Date.now(),
    toolExecuting: Boolean(
      row.status === 'active' &&
      row.config.toolActivity &&
      Date.now() - Number(row.config.toolActivity.startedAt) < 25000,
    ),
    navigation: context.navigation || null,
    lastResponse:
      [...context.history]
        .reverse()
        .find(
          (message) =>
            message.role === 'assistant' && !message.content.startsWith('Backend confirmed'),
        )?.content || null,
    agentJoined: null,
    notice:
      'Remote session status alone does not prove RTC presence or audio. Client observations report those separately.',
  }
}
export async function refreshVoiceToken(user: VoiceUser, id: string) {
  const row = await loadSession(user, id)
  if (row.status !== 'active' || row.transport !== 'agora' || !row.remoteId)
    throw new ApiError(409, 'SESSION_CLOSED', 'Only an active RTC session can renew its token.')
  const { client, appId, certificate } = await agoraClient()
  if (row.config.appId !== appId)
    throw new ApiError(409, 'PROJECT_CHANGED', 'Agora project changed. Restart your conversation.')
  await agoraCall(async () => {
    try {
      await client.v3.sessions.update(
        {
          agentSessionId: row.remoteId!,
          transport: { token: rtcAgentToken(appId, certificate, row.channel, row.agentUid) },
        },
        requestOptions,
      )
    } catch (error) {
      if (!isEndedAgoraSession(error)) throw error
      const remote = await client.v3.sessions.get({ agentSessionId: row.remoteId! }, requestOptions)
      if (['FAILED', 'STOPPED'].includes(remote.status)) {
        await stopVoiceSession(user, id, true, remote.status === 'FAILED', true)
        throw new ApiError(
          409,
          'SESSION_CLOSED',
          'The Agora agent ended before token renewal. Review its RTC status and start a new session.',
        )
      }
      throw new ApiError(
        409,
        'SESSION_NOT_READY',
        'Agora has no active RTC task to renew yet. Wait for observed agent presence or end this session and retry.',
      )
    }
  })
  return sessionClient(user, row)
}
