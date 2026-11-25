import test from 'node:test'
import assert from 'node:assert/strict'
import { createDraftAutosaveQueue, createVoiceSaveIntent } from '../src/lib/voice/draft-autosave'
import type { Draft } from '../src/lib/voice/repository'
import { isExplicitConfirmation } from '../src/lib/voice/catalog'

const draft = (revision = 2): Draft => ({
  resource: 'customers',
  revision,
  data: { name: 'Reviewed customer', phone: '+919000000001' },
  missing: [],
  summary: 'Review customer',
})

test('ordinary or grouped transcripts cannot strand an explicit save behind a guessed turn count', () => {
  const intent = createVoiceSaveIntent()
  const ready = { draft: draft(), confirmationRequested: true, toolExecuting: false }
  assert.equal(
    intent.take('session', ready),
    null,
    'A model save proposal alone never authorizes a write',
  )
  intent.request('session', 'customers')
  assert.deepEqual(intent.take('session', ready), ready.draft)
  assert.equal(
    intent.take('session', ready),
    null,
    'Repeated polls cannot repeat a voice confirmation',
  )
})
test('spoken save waits for tool completion, complete data and typed autosave, and cannot cross sessions/resources', () => {
  const intent = createVoiceSaveIntent(),
    ready = { draft: draft(), confirmationRequested: true }
  intent.request('session', 'customers', 1000)
  assert.equal(intent.take('other-session', ready, false, 1100), null)
  assert.equal(intent.take('session', { ...ready, toolExecuting: true }, false, 1100), null)
  assert.equal(
    intent.take('session', { ...ready, draft: { ...draft(), missing: ['phone'] } }, false, 1100),
    null,
  )
  assert.equal(intent.take('session', ready, true, 1100), null)
  assert.equal(
    intent.take('session', { ...ready, confirmationRequested: false }, false, 1100),
    null,
  )
  assert.deepEqual(intent.take('session', ready, false, 1200), ready.draft)
  intent.request('session', 'customers', 1000)
  assert.equal(
    intent.take('session', { ...ready, draft: { ...draft(), resource: 'bills' } }, false, 1100),
    null,
  )
  intent.request('session', 'customers', 1000)
  assert.equal(intent.take('session', ready, false, 32000), null)
})
test('autosave serializes rapid edits and advances only its own revision', async () => {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  const calls: Array<{ name: unknown; revision: number }> = [],
    notices: boolean[] = []
  const queue = createDraftAutosaveQueue(
    async (edits, revision) => {
      calls.push({ name: edits.name, revision })
      if (calls.length === 1) await wait
      return { ...draft(revision + 1), data: edits }
    },
    (_saved, pending) => notices.push(pending),
  )
  queue.queue({ name: 'First' }, 2)
  const saving = queue.flush()
  queue.queue({ name: 'Latest' }, 2)
  release()
  const saved = await saving
  assert.deepEqual(calls, [
    { name: 'First', revision: 2 },
    { name: 'Latest', revision: 3 },
  ])
  assert.equal(saved?.data.name, 'Latest')
  assert.deepEqual(notices, [true, false])
  assert.equal(queue.pending(), false)
})
test('failed autosave retains edits and stops; explicit retry or discard is required', async () => {
  let calls = 0,
    fail = true
  const queue = createDraftAutosaveQueue(async (edits) => {
    calls++
    if (fail) throw new Error('Draft changed elsewhere')
    return { ...draft(3), data: edits }
  })
  queue.queue({ name: 'Keep my correction' }, 2)
  await assert.rejects(queue.flush(), /changed elsewhere/)
  assert.equal(calls, 1)
  assert(queue.pending())
  fail = false
  assert.equal((await queue.flush())?.data.name, 'Keep my correction')
  queue.queue({ name: 'Discard only when requested' }, 3)
  queue.discard()
  assert(!queue.pending())
})

test('the advertised save/yes phrases are recognized without accepting negation or mixed changes', () => {
  for (const text of ['save', 'Save.', 'सेव', 'सहेजें', 'हाँ', 'yes', 'save customer', 'bill save karo'])
    assert(isExplicitConfirmation(text), text)
  for (const text of [
    'do not save',
    'save later',
    'सेव मत करो',
    'हाँ लेकिन कीमत बदलो',
    'save and change quantity',
  ])
    assert(!isExplicitConfirmation(text), text)
})
