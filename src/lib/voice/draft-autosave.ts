import type { Draft } from './repository'

/** Serialize edits and rebase only changes queued against this queue's own saved revision. */
export function createDraftAutosaveQueue(
  save: (edits: Record<string, unknown>, revision: number) => Promise<Draft>,
  saved: (draft: Draft, pending: boolean) => void = () => {},
) {
  let queued: { edits: Record<string, unknown>; revision: number } | null = null
  let running: Promise<Draft | undefined> | null = null
  let latest: Draft | undefined
  const flush = async (): Promise<Draft | undefined> => {
    if (running) return running
    if (!queued) return latest
    const execute = async () => {
      while (queued) {
        const current = queued
        queued = null
        try {
          latest = await save(current.edits, current.revision)
          const next = queued as { edits: Record<string, unknown>; revision: number } | null
          if (next && next.revision === current.revision) next.revision = latest.revision
          saved(latest, Boolean(queued))
        } catch (error) {
          queued ||= current
          throw error // Preserve unsaved edits; never retry a conflict automatically.
        }
      }
      return latest
    }
    running = execute()
    try {
      return await running
    } finally {
      running = null
    }
  }
  return {
    queue: (edits: Record<string, unknown>, revision: number) => {
      queued = { edits: structuredClone(edits), revision }
    },
    flush,
    discard: () => {
      queued = null
    },
    pending: () => Boolean(queued || running),
  }
}

/** A transcript is authorization to save, not proof that a tool result exists. */
export function createVoiceSaveIntent() {
  let intent: { sessionId: string; resource?: string; expiresAt: number } | null = null
  return {
    request(sessionId: string, resource?: string, now = Date.now()) {
      intent = { sessionId, resource, expiresAt: now + 30000 }
    },
    clear() {
      intent = null
    },
    pending() {
      return Boolean(intent)
    },
    take(
      sessionId: string,
      result: { confirmationRequested?: boolean; draft?: Draft | null; toolExecuting?: boolean },
      editing = false,
      now = Date.now(),
    ) {
      if (intent && now > intent.expiresAt) intent = null
      if (
        !intent ||
        intent.sessionId !== sessionId ||
        editing ||
        result.toolExecuting ||
        !result.confirmationRequested ||
        !result.draft ||
        result.draft.missing.length
      )
        return null
      if (intent.resource && intent.resource !== result.draft.resource) {
        intent = null
        return null
      }
      intent = null
      return result.draft
    },
  }
}
