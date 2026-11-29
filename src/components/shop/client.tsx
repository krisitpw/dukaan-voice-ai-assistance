'use client'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, type IconName } from './ShopIcon'
import type { Config } from '@/payload-types'
import { readLocal, saveLocal } from '@/lib/offline-store'
export type Resource = 'products' | 'customers' | 'bills' | 'expenses' | 'payments'
export type RecordFor<C extends Resource> = Config['collections'][C]
export function notifyShopRecordsChanged() {
  window.dispatchEvent(new Event('dukaan-records-changed'))
}
export function useRecordUpdates(onChange: () => void) {
  const latest = useRef(onChange)
  latest.current = onChange
  useEffect(() => {
    const update = () => latest.current()
    window.addEventListener('dukaan-records-changed', update)
    return () => window.removeEventListener('dukaan-records-changed', update)
  }, [])
}
export async function shopAPI<T = any>(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(path, {
    method: method || (body ? 'POST' : 'GET'),
    cache: 'no-store',
    signal,
    ...(body
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(result?.error?.message || 'Request failed. Please retry.') as Error & {
      code?: string
      details?: unknown
      status?: number
    }
    error.code = result?.error?.code
    error.details = result?.error?.details
    error.status = response.status
    throw error
  }
  if (result === null) throw new Error('Invalid server response. Please retry.')
  return result as T
}
export function useList<C extends Resource>(resource: C, query = '', page = 1) {
  const [data, setData] = useState<{ docs: RecordFor<C>[]; totalDocs: number; totalPages: number }>(
      { docs: [], totalDocs: 0, totalPages: 1 },
    ),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [offline, setOffline] = useState(false),
    [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((value) => value + 1), [])
  useRecordUpdates(refresh)
  useEffect(() => {
    let current = true
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setOffline(false)
    setData({ docs: [], totalDocs: 0, totalPages: 1 })
    shopAPI(
      `/app-api/data/${resource}?limit=20&page=${page}&${query}`,
      undefined,
      'GET',
      controller.signal,
    )
      .then(async (result) => {
        if (!current) return
        setData(result)
        if (localStorage.getItem('dukaan-offline-enabled') !== 'false')
          await saveLocal(resource, result.docs).catch(() => {})
      })
      .catch(async (error) => {
        if (!current) return
        if (!navigator.onLine && localStorage.getItem('dukaan-offline-enabled') !== 'false') {
          const docs = await readLocal<RecordFor<C>>(resource).catch(() => [])
          if (current) {
            setData({ docs, totalDocs: docs.length, totalPages: 1 })
            setOffline(true)
          }
        } else setError(error.message)
      })
      .finally(() => {
        if (current) setLoading(false)
      })
    return () => {
      current = false
      controller.abort()
    }
  }, [resource, query, page, version])
  return { ...data, loading, error, offline, refresh }
}
export function useAll<C extends Resource>(resource: C) {
  const [records, setRecords] = useState<RecordFor<C>[]>([]),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0)
  const refresh = useCallback(() => setVersion((value) => value + 1), [])
  useRecordUpdates(refresh)
  useEffect(() => {
    let current = true
    const controller = new AbortController()
    setError('')
    void (async () => {
      try {
        const docs: RecordFor<C>[] = []
        let page = 1
        while (current) {
          const result = await shopAPI(
            `/app-api/data/${resource}?limit=100&page=${page}&sort=${resource === 'products' || resource === 'customers' ? 'name' : '-createdAt'}`,
            undefined,
            'GET',
            controller.signal,
          )
          docs.push(...result.docs)
          if (!result.hasNextPage) break
          page++
        }
        if (current) {
          setRecords(docs)
          setError('')
        }
      } catch (error) {
        if (current) setError(error instanceof Error ? error.message : 'Unable to load choices.')
      }
    })()
    return () => {
      current = false
      controller.abort()
    }
  }, [resource, version])
  return { records, error, refresh }
}
export async function download(path: string, filename: string) {
  const response = await fetch(path, { cache: 'no-store' })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error?.message || 'Download failed.')
  }
  const url = URL.createObjectURL(await response.blob()),
    a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export const input =
  'mt-1.5 w-full min-w-0 min-h-11 rounded-xl border border-[var(--line)] bg-[#f8faf9] px-3.5 py-3 text-[13px] font-medium text-[var(--ink)] placeholder:text-[#9aa59e] transition focus:border-[var(--green)] focus:bg-white focus:outline-none focus:ring-4 focus:ring-green-50 disabled:opacity-50'
export const button =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[var(--green)] px-4 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-[var(--green-dark)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600 disabled:cursor-not-allowed disabled:opacity-50'
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 text-[11px] font-bold text-[#52655a]">
      {label}
      {children}
    </label>
  )
}
export function ErrorBox({ error, retry }: { error: string; retry?: () => void }) {
  return error ? (
    <div role="alert" className="my-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">
      {error}
      {retry && (
        <button onClick={retry} className="ml-3 font-bold underline">
          Retry
        </button>
      )}
    </div>
  ) : null
}
export function ListState({
  loading,
  error,
  offline,
  retry,
}: {
  loading: boolean
  error: string
  offline: boolean
  retry: () => void
}) {
  return (
    <>
      {loading && (
        <p role="status" className="p-4 text-sm text-zinc-500">
          Loading records…
        </p>
      )}
      <ErrorBox error={error} retry={retry} />
      {offline && (
        <p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
          Offline · showing cached records. Connect to save changes.
        </p>
      )}
    </>
  )
}
export function Pager({
  page,
  pages,
  total,
  onPage,
}: {
  page: number
  pages: number
  total: number
  onPage: (page: number) => void
}) {
  return (
    <div className="my-5 flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500">
      <span>
        {total} records · Page {page} of {pages}
      </span>
      <div className="flex gap-2">
        <button
          className="rounded-lg border px-3 py-2 disabled:opacity-30"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          className="rounded-lg border px-3 py-2 disabled:opacity-30"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}
export function Modal({
  title,
  close,
  children,
  closeDisabled = false,
}: {
  title: string
  close: () => void
  children: React.ReactNode
  closeDisabled?: boolean
}) {
  const dialog = useRef<HTMLElement>(null),
    onClose = useRef(close),
    dismissalDisabled = useRef(closeDisabled),
    titleId = useId()
  onClose.current = close
  dismissalDisabled.current = closeDisabled
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.current?.focus()
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (!dismissalDisabled.current) onClose.current()
      }
      if (event.key === 'Tab' && dialog.current) {
        const elements = Array.from(
          dialog.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]',
          ),
        ).filter((element) => element.getClientRects().length)
        const first = elements[0],
          last = elements.at(-1)
        if (!first) {
          event.preventDefault()
          dialog.current.focus()
          return
        }
        if (
          event.shiftKey &&
          (document.activeElement === first || document.activeElement === dialog.current)
        ) {
          event.preventDefault()
          last?.focus()
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || document.activeElement === dialog.current)
        ) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', handler)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', handler)
      previous?.focus()
    }
  }, [])
  const icon: IconName = /stock|product/i.test(title)
    ? 'box'
    : /customer|ledger|payment/i.test(title)
      ? 'user'
      : /expense/i.test(title)
        ? 'wallet'
        : /bill|invoice/i.test(title)
          ? 'bill'
          : 'settings'
  const content = (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-[#132118]/35 p-0 backdrop-blur-sm sm:items-center sm:p-6">
      <section
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[28px] bg-white shadow-2xl outline-none sm:rounded-[28px]"
      >
        <div className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-[#dce5df] sm:hidden" />
        <header className="flex shrink-0 items-center gap-3 border-b px-5 py-5 sm:px-6">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-[#ecf8f0] text-[var(--green)]">
            <Icon name={icon} size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[8px] font-extrabold uppercase tracking-[.18em] text-[var(--muted)]">
              YOUR SHOP, SIMPLIFIED
            </p>
            <h2 id={titleId} className="text-base font-extrabold tracking-tight">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            disabled={closeDisabled}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f4f7f5] text-[#6d7d73] transition hover:bg-[#e8eeea]"
            onClick={close}
          >
            <span aria-hidden="true" className="text-xl leading-none">
              ×
            </span>
          </button>
        </header>
        <div className="overflow-y-auto overscroll-contain px-5 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
          {children}
        </div>
      </section>
    </div>
  )
  return typeof document === 'undefined' ? content : createPortal(content, document.body)
}
export function ModuleIntro({
  title,
  description,
  icon,
}: {
  title: string
  description: string
  icon: IconName
}) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-green-100 bg-green-50 text-[var(--green)]">
        <Icon name={icon} size={22} />
      </span>
      <div>
        <h2 className="text-sm font-extrabold">{title}</h2>
        <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">{description}</p>
      </div>
    </div>
  )
}
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: IconName
  title: string
  description: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
      <span className="mb-2 grid h-12 w-12 place-items-center rounded-2xl bg-[#f0f8f3] text-[var(--green)]">
        <Icon name={icon} size={24} />
      </span>
      <h3 className="text-xs font-extrabold">{title}</h3>
      <p className="max-w-64 text-[11px] leading-5 text-[var(--muted)]">{description}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}
export const secondaryButton =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[var(--line)] bg-white px-3 py-2 text-xs font-bold text-[#52655a] transition hover:bg-[#f4f8f5] disabled:opacity-40'
export const tabs = 'inline-flex flex-wrap gap-1 rounded-xl bg-[#edf2ef] p-1'
export const tab = (active: boolean) =>
  `rounded-lg px-4 py-2 text-[11px] font-bold transition ${active ? 'bg-white text-[var(--green-dark)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--green-dark)]'}`

/** Bounded, cancellable server-side choices; selected records survive a changed search. */
export function useChoices<C extends 'products' | 'customers'>(
  resource: C,
  search: string,
  selectedIds: string[] = [],
  enabled = true,
) {
  const [records, setRecords] = useState<RecordFor<C>[]>([]),
    [error, setError] = useState(''),
    [version, setVersion] = useState(0)
  const key = JSON.stringify([...new Set(selectedIds.filter(Boolean))].sort())
  useRecordUpdates(() => setVersion((v) => v + 1))
  useEffect(() => {
    if (!enabled) {
      setRecords([])
      return
    }
    let current = true
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void shopAPI(
        `/app-api/data/${resource}?limit=30&sort=name&search=${encodeURIComponent(search)}`,
        undefined,
        'GET',
        controller.signal,
      )
        .then(async (result) => {
          const docs = result.docs as RecordFor<C>[]
          const missing = (JSON.parse(key) as string[]).filter(
            (id) => !docs.some((doc) => doc.id === id),
          )
          const selected = await Promise.all(
            missing.map((id) =>
              shopAPI(
                `/app-api/data/${resource}/${encodeURIComponent(id)}`,
                undefined,
                'GET',
                controller.signal,
              ).then((result) => result.doc as RecordFor<C>),
            ),
          )
          if (current) {
            setRecords([...docs, ...selected])
            setError('')
          }
        })
        .catch((e) => {
          if (current && e.name !== 'AbortError') setError(e.message)
        })
    }, 200)
    return () => {
      current = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [resource, search, key, version, enabled])
  return { records, error }
}
