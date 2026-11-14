'use client'

import { useState } from 'react'
import type { ProviderIntegration } from '@/lib/provider-catalog'

export default function ProviderDelete({
  integration,
  onDeleted,
}: {
  integration: ProviderIntegration
  onDeleted: () => Promise<void>
}) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const label = `${integration.provider} ${integration.capability.toUpperCase()}${integration.model ? ` · ${integration.model}` : ''}`
  async function remove() {
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/app-api/platform/integrations', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: integration.id }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error?.message || 'Unable to delete integration.')
      await onDeleted()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to delete integration.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="mt-3">
      {!confirming ? (
        <button
          type="button"
          className="rounded-lg px-2 py-2 text-xs font-semibold text-red-700 hover:bg-red-50"
          aria-label={`Delete ${label}`}
          onClick={() => setConfirming(true)}
        >
          Delete integration
        </button>
      ) : (
        <div
          role="alertdialog"
          aria-label={`Delete ${label}?`}
          aria-describedby={`delete-description-${integration.id}`}
          className="space-y-3 rounded-xl border border-red-100 bg-red-50 p-3 text-xs text-red-900"
        >
          <p className="font-bold">Delete {label}?</p>
          <p id={`delete-description-${integration.id}`} className="leading-5">
            This removes this integration entry. The shared provider key stays available to other
            entries.
            {integration.enabled &&
              integration.isDefault &&
              ' This is an enabled default. Its capability may stop working until you choose another enabled default.'}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(false)}
              className="rounded-lg border border-red-200 bg-white px-3 py-2"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void remove()}
              className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Deleting…' : 'Confirm delete'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
