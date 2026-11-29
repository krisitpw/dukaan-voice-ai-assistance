'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  platformNavigation,
  platformHref,
  type PlatformIdentity,
  type PlatformLocation,
} from '@/lib/platform-console'
import { Icon } from '../shop/ShopIcon'
import { Brand, Badge, secondary } from './ui'

export default function PlatformShell({
  user,
  location,
  navigate,
  logout,
  loggingOut,
  children,
}: {
  user: PlatformIdentity
  location: PlatformLocation
  navigate: (value: PlatformLocation) => void
  logout: () => void
  loggingOut: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(false),
    drawer = useRef<HTMLElement>(null)
  const title = platformNavigation.find((item) => item.id === location.view)!.label
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null,
      overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    drawer.current?.querySelector<HTMLElement>('a')?.focus()
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
      if (e.key === 'Tab') {
        const nodes = Array.from(
          drawer.current?.querySelectorAll<HTMLElement>('a,button') || [],
        ).filter((n) => n.getClientRects().length)
        const first = nodes[0],
          last = nodes.at(-1)
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener('keydown', key)
      previous?.focus()
    }
  }, [open])
  const go = (value: PlatformLocation) => {
    setOpen(false)
    navigate(value)
  }
  return (
    <div className="min-h-dvh bg-[#F7F9F8] text-[#17231C]">
      <a
        href="#platform-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-white focus:p-3"
      >
        Skip to content
      </a>
      {open && (
        <button
          aria-label="Close navigation overlay"
          className="fixed inset-0 z-50 bg-[#17231C]/30 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={drawer}
        id="platform-navigation"
        aria-label="Platform navigation"
        className={`${open ? 'flex' : 'hidden'} fixed inset-y-0 left-0 z-[60] w-64 flex-col border-r border-[#E4EAE5] bg-white lg:flex lg:w-56`}
      >
        <div className="flex shrink-0 items-center justify-between px-5 py-6">
          <a
            href={platformHref({ view: 'overview' })}
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
                e.preventDefault()
                go({ view: 'overview' })
              }
            }}
            aria-label="Dukaan AI platform overview"
          >
            <Brand />
          </a>
          <button
            aria-label="Close navigation"
            className="grid size-9 place-items-center rounded-lg text-xl lg:hidden"
            onClick={() => setOpen(false)}
          >
            ×
          </button>
        </div>
        <nav className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          {platformNavigation.map((item, index) => (
            <div key={item.id}>
              {(index === 0 || platformNavigation[index - 1].group !== item.group) && (
                <p className="mb-2 mt-5 px-3 text-[8px] font-extrabold uppercase tracking-[.13em] text-[#717B74]">
                  {item.group}
                </p>
              )}
              <a
                href={platformHref({ view: item.id })}
                aria-current={location.view === item.id ? 'page' : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
                  e.preventDefault()
                  go({ view: item.id })
                }}
                className={`my-0.5 flex min-h-11 items-center gap-3 rounded-lg px-3 text-xs font-semibold transition ${location.view === item.id ? 'bg-[#E8F8EE] text-[#087C38]' : 'text-[#526058] hover:bg-[#F3FAF5]'}`}
              >
                <Icon name={item.icon} size={17} />
                {item.label}
                {location.view === item.id && (
                  <span className="ml-auto size-1.5 rounded-full bg-[#16A34A]" />
                )}
              </a>
            </div>
          ))}
        </nav>
        <a
          href="/"
          className="flex min-h-14 items-center gap-3 border-t border-[#E4EAE5] px-5 text-xs font-semibold text-[#717B74]"
        >
          <Icon name="store" size={17} />
          Open shopkeeper app
        </a>
      </aside>
      <div className="min-w-0 lg:pl-56">
        <header className="sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-[#E4EAE5] bg-white/95 px-4 backdrop-blur-sm sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-label="Open navigation"
              aria-expanded={open}
              aria-controls="platform-navigation"
              className={`${secondary} px-2 lg:hidden`}
              onClick={() => setOpen(true)}
            >
              <Icon name="box" size={18} />
            </button>
            <nav aria-label="Breadcrumb" className="truncate text-xs">
              <span className="text-[#717B74]">Platform</span>
              <span className="mx-3 text-[#b0b8b3]">/</span>
              <b>{title}</b>
              {location.shop && <span className="ml-2 text-[#717B74]">/ Shop details</span>}
            </nav>
          </div>
          <div className="flex shrink-0 items-center gap-4">
            <span className="hidden sm:block">
              <Badge>Superadmin portal</Badge>
            </span>
            <details className="relative">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-[#087C38]">
                <span className="grid size-9 place-items-center rounded-full bg-[#d9f6e4] text-xs font-extrabold text-[#064E36]">
                  {user.name
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((s) => Array.from(s)[0])
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="hidden max-w-32 truncate text-xs font-bold sm:block">
                  {user.name}
                </span>
                <Icon name="chevron" size={13} />
              </summary>
              <div className="absolute right-0 top-12 w-60 rounded-xl border border-[#E4EAE5] bg-white p-3 shadow-xl">
                <p className="break-words text-xs font-bold">{user.name}</p>
                <p className="mt-1 break-words text-[10px] text-[#717B74]">{user.email}</p>
                <p className="mt-3 text-[10px] text-[#717B74]">Platform administrator</p>
                <button
                  className={`${secondary} mt-3 w-full`}
                  disabled={loggingOut}
                  onClick={logout}
                >
                  {loggingOut ? 'Signing out…' : 'Sign out'}
                </button>
              </div>
            </details>
          </div>
        </header>
        <main
          id="platform-content"
          tabIndex={-1}
          className="mx-auto max-w-[1520px] px-4 py-6 outline-none sm:px-7 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
    </div>
  )
}
