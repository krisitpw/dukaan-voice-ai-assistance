'use client'
import { useState } from 'react'
import type { ProviderIntegration as PlatformIntegration } from '@/lib/provider-catalog'
export default function ProviderTest({
  integration,
  onSuccess,
  onFailure,
}: {
  integration: PlatformIntegration
  onSuccess: (message: string) => Promise<void>
  onFailure?: () => Promise<void>
}) {
  const [audio, setAudio] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const optionalAudio = integration.provider === 'deepgram'
  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError('')
        try {
          const data = new FormData()
          data.set('id', integration.id)
          if (audio) data.set('audio', audio)
          const response = await fetch('/app-api/platform/test', { method: 'POST', body: data })
          const result = await response.json()
          if (!response.ok) throw new Error(result.error?.message || 'Provider test failed.')
          await onSuccess(result.message || 'Speech recognition verified with your sample.')
        } catch (error) {
          await onFailure?.()
          setError(error instanceof Error ? error.message : 'Could not complete the test.')
        } finally {
          setBusy(false)
        }
      }}
    >
      <p className="text-sm leading-6 text-zinc-500">
        {optionalAudio
          ? 'Check your API key, or attach a short recording to test speech recognition too.'
          : 'Attach a short recording to verify speech recognition with your saved credentials.'}{' '}
        The recording is sent to the selected provider for this test and is not saved by Dukaan AI.
      </p>
      <label className="block text-xs font-bold text-zinc-600">
        Audio sample {optionalAudio ? '(optional)' : '(required)'}
        <input
          type="file"
          accept="audio/*"
          required={!optionalAudio}
          disabled={busy}
          onChange={(event) => setAudio(event.target.files?.[0] || null)}
          className="mt-2 block w-full min-w-0 rounded-xl border border-zinc-200 p-3 text-xs font-normal"
        />
      </label>
      <p className="text-xs text-zinc-500">
        Maximum 20 MB. A speech test may use provider credits.
      </p>
      {error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-xs text-red-700">
          {error}
        </p>
      )}
      <button
        disabled={busy}
        className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
      >
        {busy ? 'Testing…' : audio ? 'Test speech recognition' : 'Verify API key'}
      </button>
    </form>
  )
}
