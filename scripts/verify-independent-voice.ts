import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
const { getPool } = await import('../src/lib/mysql/database')
const base = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
  live = process.env.VOICE_LIVE === '1'
const blockers: string[] = []
let cookie = '',
  userId = '',
  shopId = '',
  checks = 0
const sessions = new Set<string>()
async function call(path: string, body?: unknown, method?: string) {
  const response = await fetch(base + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      Origin: base,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
  })
  return {
    status: response.status,
    response,
    data: response.headers.get('content-type')?.includes('json') ? await response.json() : null,
  }
}
function ok(value: unknown, label: string) {
  assert(value, label)
  checks++
  console.log('PASS ' + label)
}
try {
  const registered = await call('/app-api/auth/register', {
    name: 'Independent engine fixture',
    shopName: 'Temporary engine test shop',
    phone: '+919000000088',
    email: `engines-${randomUUID()}@example.invalid`,
    password: randomBytes(24).toString('base64url'),
  })
  assert.equal(registered.status, 201)
  userId = registered.data.user.id
  cookie = registered.response.headers
    .getSetCookie()
    .map((v) => v.split(';')[0])
    .join('; ')
  shopId = (await call('/app-api/auth/me')).data.user.shop
  const ready = await call('/app-api/voice/session/status')
  ok(
    ready.status === 200 &&
      ready.data.engines.sarvam &&
      ready.data.engines.agora &&
      Array.isArray(ready.data.engines.sarvam.ttsIssues),
    'separate authenticated engine readiness',
  )
  ok(
    (await call('/app-api/voice/engines')).status === 401,
    'shop user cannot modify engine administration',
  )
  ok(
    (await call('/app-api/voice/engines/logs')).status === 401,
    'shop user cannot read platform conversation logs',
  )
  ok(
    (
      await call('/app-api/voice/session/start', {
        engine: 'sarvam',
        transport: 'agora',
        requestId: randomUUID(),
      })
    ).status === 422,
    'crossed engine/transport rejected',
  )
  ok(
    (
      await call('/app-api/voice/session/start', {
        engine: 'agora',
        asrProvider: 'sarvam',
        requestId: randomUUID(),
      })
    ).status === 422,
    'Sarvam cannot enter Agora session settings',
  )
  let requestId = randomUUID(),
    start = await call('/app-api/voice/session/start', {
      engine: 'sarvam',
      requestId,
      mode: 'test',
      language: 'hi',
    })
  assert.equal(start.status, 200, start.data?.error?.message)
  const sarvamId = start.data.sessionId
  sessions.add(sarvamId)
  ok(
    start.data.engine === 'sarvam' && !start.data.token && !start.data.appId,
    'Sarvam session has no Agora token or App ID',
  )
  ok(
    (
      await call('/app-api/voice/session/start', {
        engine: 'sarvam',
        requestId,
        mode: 'test',
        language: 'hi',
      })
    ).data.sessionId === sarvamId,
    'Sarvam start replay is idempotent',
  )
  ok(
    (
      await call('/app-api/voice/session/start', {
        engine: 'agora',
        requestId: randomUUID(),
        mode: 'test',
      })
    ).status === 409,
    'active Sarvam must stop before switching to Agora',
  )
  ok(
    (await call('/app-api/voice/session/refresh-token', { sessionId: sarvamId })).status === 409,
    'Sarvam cannot request an Agora RTC token',
  )
  if (live && process.env.VOICE_LIVE_NATIVE_ONLY !== '1') {
    for (const [name, sku, price] of [
      ['Rice', 'RICE', 60],
      ['Sugar', 'SUGAR', 45],
    ] as const) {
      const result = await call('/app-api/data/products', {
        name,
        sku,
        unit: 'kg',
        salePrice: price,
        stock: 10,
      })
      assert.equal(result.status, 201)
    }
    for (const text of ['रमेश का बिल बनाओ।', 'दो किलो चावल और एक किलो चीनी जोड़ो।']) {
      const result = await call('/app-api/voice/conversation/turn', {
        sessionId: sarvamId,
        turnId: randomUUID(),
        text,
      })
      assert.equal(result.status, 200, result.data?.error?.message)
    }
    const draft = (await call(`/app-api/voice/session/status?sessionId=${sarvamId}`)).data.draft
    ok(
      draft && draft.data.customerName === 'रमेश',
      'Sarvam LLM preserves customer across real turns',
    )
    const total = draft.data.items.reduce(
      (sum: number, item: any) => sum + item.quantity * item.unitPrice,
      0,
    )
    ok(total === 165, 'Sarvam LLM uses actual fixture catalog prices for ₹165 draft')
    ok(
      (
        await call('/app-api/voice/conversation/confirm', {
          sessionId: sarvamId,
          revision: draft.revision,
          confirmation: 'हाँ',
        })
      ).status === 403,
      'Sarvam test mode cannot save a complete bill',
    )
    const streamed = await call('/app-api/voice/conversation/audio', {
      sessionId: sarvamId,
      text: 'आपका कुल बिल एक हजार दो सौ पचास रुपये है। क्या मैं इसे सेव कर दूँ?',
    })
    assert.equal(streamed.status, 200, streamed.data?.error?.message)
    const bytes = await streamed.response.arrayBuffer()
    ok(
      bytes.byteLength > 1000 && streamed.response.headers.get('Content-Type')?.includes('audio'),
      'actual Sarvam binary speech stream through authenticated route',
    )
  }
  ok(
    (await call('/app-api/voice/session/stop', { sessionId: sarvamId })).status === 200,
    'Sarvam session stops',
  )
  sessions.delete(sarvamId)
  if (live) {
    const native = await call('/app-api/voice/session/start', {
      engine: 'agora',
      requestId: randomUUID(),
      mode: 'test',
      language: 'hi',
    })
    assert.equal(native.status, 200, native.data?.error?.message)
    const id = native.data.sessionId
    sessions.add(id)
    ok(
      native.data.engine === 'agora' &&
        native.data.token &&
        native.data.settings.asrProvider === 'deepgram' &&
        native.data.settings.llmProvider === 'openai' &&
        native.data.settings.ttsProvider === 'openai',
      'Agora accepts only its managed independent stages',
    )
    ok(
      (
        await call('/app-api/voice/conversation/turn', {
          sessionId: id,
          turnId: randomUUID(),
          text: 'नमस्ते',
        })
      ).status === 409,
      'Agora cannot invoke Sarvam conversation interpreter',
    )
    ok(
      (await call('/app-api/voice/conversation/audio', { sessionId: id, text: 'नमस्ते' })).status ===
        409,
      'Agora cannot invoke Sarvam speech generation',
    )
    const status = await call(`/app-api/voice/session/status?sessionId=${id}`)
    ok(
      status.status === 200 && status.data.agentJoined === null,
      'remote status does not pretend browser RTC audio was observed',
    )
    const renewed = await call('/app-api/voice/session/refresh-token', { sessionId: id })
    if (renewed.status === 200) ok(true, 'actual Agora token renewal accepted')
    else {
      let ended = await call(`/app-api/voice/session/status?sessionId=${id}`)
      for (
        let attempt = 0;
        attempt < 5 &&
        ended.status === 200 &&
        ended.data.status !== 'stopped' &&
        !['FAILED', 'STOPPED'].includes(ended.data.remoteStatus);
        attempt++
      ) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        ended = await call(`/app-api/voice/session/status?sessionId=${id}`)
      }
      ok(
        ended.status === 200 &&
          (ended.data.status === 'stopped' ||
            ['FAILED', 'STOPPED'].includes(ended.data.remoteStatus)),
        'native terminal failure is reported instead of a fake successful renewal',
      )
      blockers.push(
        ended.data.remoteFailure ||
          'Agora RTC session ended before renewal; native audio is unverified.',
      )
    }
    ok(
      (await call('/app-api/voice/session/stop', { sessionId: id })).status === 200,
      'Agora session cleanup accepts an already-ended remote task',
    )
    ok(
      (await call('/app-api/voice/session/stop', { sessionId: id })).status === 200,
      'Agora stop replay is idempotent',
    )
    sessions.delete(id)
    const back = await call('/app-api/voice/session/start', {
      engine: 'sarvam',
      requestId: randomUUID(),
      mode: 'test',
    })
    assert.equal(back.status, 200)
    sessions.add(back.data.sessionId)
    ok(
      back.data.engine === 'sarvam' && back.data.sessionId !== sarvamId && !back.data.token,
      'switching Agora to Sarvam creates a fresh isolated session',
    )
  }
  console.log(
    `${checks} independent engine HTTP checks passed. Live providers: ${live}. Real microphone/speaker: NOT tested.`,
  )
  if (blockers.length) {
    console.log(JSON.stringify({ nativeBlockers: blockers, microphoneSpeakerVerified: false }))
    process.exitCode = 2
  }
} finally {
  let safe = true
  for (const id of sessions) {
    try {
      const stopped = await call('/app-api/voice/session/stop', { sessionId: id })
      if (stopped.status !== 200) safe = false
    } catch {
      safe = false
    }
  }
  const db = getPool()
  if (userId && safe) {
    if (!shopId) {
      const [rows] = await db.query<any[]>('SELECT id FROM dukaan_shops WHERE owner=?', [userId])
      shopId = rows[0]?.id
    }
    if (shopId) {
      await db.execute(
        'DELETE a FROM dukaan_voice_actions a INNER JOIN dukaan_voice_sessions s ON a.sessionId=s.id WHERE s.shop=?',
        [shopId],
      )
      await db.execute('DELETE FROM dukaan_voice_sessions WHERE shop=?', [shopId])
      for (const table of [
        'whatsapp_messages',
        'bill_items',
        'inventory_movements',
        'payments',
        'expenses',
        'bills',
        'customers',
        'products',
        'subscriptions',
        'audit_logs',
        'usage_events',
        'invoice_counters',
      ])
        await db.execute(`DELETE FROM dukaan_${table} WHERE shop=?`, [shopId])
      await db.execute('UPDATE dukaan_users SET shop=NULL WHERE id=?', [userId])
      await db.execute('DELETE FROM dukaan_shops WHERE id=? AND owner=?', [shopId, userId])
    }
    await db.execute('DELETE FROM dukaan_users WHERE id=?', [userId])
    await db.execute('DELETE FROM dukaan_shop_auth_user WHERE id=?', [userId])
    console.log('Removed only temporary engine fixtures.')
  } else if (!safe)
    console.log(
      'Remote stop requires retry. Preserved fixture/session for safe cleanup; duration limit still applies.',
    )
  await db.end()
}
