/** Final speech turns must finish in order, especially item edits followed by save. */
export function createVoiceCommandQueue() {
  let pending: Promise<unknown> = Promise.resolve()
  return (run: () => Promise<void>) => {
    const next = pending.then(run)
    // A failed turn must not permanently block later commands or clarification.
    pending = next.catch(() => {})
    return next
  }
}
