'use client'
import { useEffect, useRef, useState } from 'react'
import type { Draft } from '@/lib/voice/repository'
import { createDraftAutosaveQueue } from '@/lib/voice/draft-autosave'

export function useDraftAutosave(
  persist: ((edits: Record<string, unknown>, revision: number) => Promise<Draft>) | undefined,
  onSaved: (draft: Draft, pending: boolean) => void,
  onPending?: (pending: boolean) => void,
  onFlushReady?: (flush: (() => Promise<unknown>) | null) => void,
) {
  const callbacks = useRef({ persist, onSaved, onPending })
  callbacks.current = { persist, onSaved, onPending }
  const [status, setStatus] = useState(''),
    [error, setError] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alive = useRef(true)
  const failed = useRef(false)
  const queue = useRef<ReturnType<typeof createDraftAutosaveQueue> | null>(null)
  queue.current ||= createDraftAutosaveQueue(
    (edits, revision) => callbacks.current.persist!(edits, revision),
    (draft, pending) => {
      callbacks.current.onSaved(draft, pending)
      if (!pending) callbacks.current.onPending?.(false)
    },
  )
  const flush = async () => {
    if (timer.current) clearTimeout(timer.current)
    if (!persist || !queue.current!.pending()) return undefined
    failed.current = false
    if (alive.current) {
      setStatus('ड्राफ्ट सुरक्षित कर रहे हैं…')
      setError('')
    }
    try {
      const draft = await queue.current!.flush()
      if (alive.current) setStatus('ड्राफ्ट सुरक्षित है · रिकॉर्ड सेव करने के लिए “सेव” कहें या बटन दबाएँ।')
      return draft
    } catch (failure) {
      failed.current = true
      if (alive.current) {
        setStatus('')
        setError((failure as Error).message)
      }
      throw failure
    }
  }
  const latestFlush = useRef(flush)
  latestFlush.current = flush
  useEffect(() => {
    onFlushReady?.(() => latestFlush.current())
    return () => onFlushReady?.(null)
  }, [onFlushReady])
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (timer.current) clearTimeout(timer.current)
      // Complete the last draft-only edit on navigation; conflicts never overwrite a new draft.
      if (callbacks.current.persist && !failed.current && queue.current!.pending())
        void queue.current!.flush().catch(() => {})
    }
  }, [])
  return {
    schedule(edits: Record<string, unknown>, revision: number) {
      if (!persist) return
      failed.current = false
      callbacks.current.onPending?.(true)
      queue.current!.queue(edits, revision)
      setStatus('ड्राफ्ट में बदलाव बाकी हैं…')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        void flush().catch(() => {})
      }, 600)
    },
    discard() {
      if (timer.current) clearTimeout(timer.current)
      queue.current!.discard()
      failed.current = false
      callbacks.current.onPending?.(false)
      setStatus('')
      setError('')
    },
    flush,
    status,
    error,
  }
}
