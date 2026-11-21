'use client'
import { Icon, type IconName } from './ShopIcon'
import { useEffect, useState } from 'react'
import type { Customer } from '@/payload-types'
import ShopAccount from '../ShopAccount'
import { shopAPI, useChoices, input, button, Field, ErrorBox, Modal, download } from './client'
import { money } from '@/lib/shop-utils'
import { clearLocalData } from '@/lib/offline-store'
function InvoiceSettings() {
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  useEffect(() => {
    shopAPI('/app-api/shop-settings')
      .then((result) => setData(result.shop))
      .catch((error) => setError(error.message))
  }, [])
  return (
    <>
      <ErrorBox error={error} />
      {!data && !error && <p>Loading shop details…</p>}
      {data && (
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setError('')
            try {
              const form = new FormData(event.currentTarget)
              await shopAPI(
                '/app-api/shop-settings',
                Object.fromEntries(
                  ['name', 'phone', 'address', 'gstin', 'invoicePrefix'].map((key) => [
                    key,
                    String(form.get(key) || ''),
                  ]),
                ),
                'PATCH',
              )
              setMessage('Invoice settings saved. New invoice numbers use this prefix.')
            } catch (error) {
              setError(String(error))
            } finally {
              setBusy(false)
            }
          }}
        >
          {[
            ['name', 'Shop name'],
            ['phone', 'Business phone'],
            ['address', 'Address'],
            ['gstin', 'GSTIN (optional)'],
            ['invoicePrefix', 'Invoice prefix'],
          ].map(([name, label]) => (
            <Field key={name} label={label}>
              <input
                className={input}
                name={name}
                defaultValue={data[name] || ''}
                required={['name', 'phone', 'invoicePrefix'].includes(name)}
                maxLength={name === 'address' ? 500 : name === 'invoicePrefix' ? 12 : 160}
              />
            </Field>
          ))}
          <p className="text-xs leading-5 text-zinc-500">
            New bills receive server-assigned numbers. GSTIN is shown as a business identifier; no
            tax is added automatically.
          </p>
          {message && (
            <p role="status" className="text-sm text-emerald-700">
              {message}
            </p>
          )}
          <button className={`${button} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Save invoice settings'}
          </button>
        </form>
      )}
    </>
  )
}
export function WhatsAppSettings() {
  const [data, setData] = useState<any>(null),
    [customer, setCustomer] = useState(''),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [reply, setReply] = useState(''),
    [busy, setBusy] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const customers = useChoices('customers', customerSearch, [customer])
  useEffect(() => {
    shopAPI('/app-api/whatsapp/status')
      .then(setData)
      .catch((error) => setError(error.message))
  }, [])
  return (
    <div className="space-y-4">
      <ErrorBox error={error || customers.error} />
      {!data && !error && <p>Checking WhatsApp…</p>}
      {data && (
        <>
          <p className="rounded-xl bg-zinc-50 p-4 text-sm">
            Messaging credentials: <b>{data.configured ? 'Configured' : 'Not configured'}</b>
            <br />
            Delivery webhook: <b>{data.webhookConfigured ? 'Configured' : 'Not configured'}</b>
          </p>
          <p className="text-xs leading-5 text-zinc-500">
            Your administrator manages the shared business number.{' '}
            {!data.enabled && 'The platform service is not enabled. '}
            {!data.planAllowed && 'Your plan does not currently include WhatsApp. '} Your plan must
            include WhatsApp. Only customers who opted in can be selected. Free-form messages need
            an open Meta customer-service window.
          </p>
          <form
            className="space-y-3"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!confirm('Send this WhatsApp message to the selected customer?')) return
              setBusy(true)
              setError('')
              try {
                const result = await shopAPI('/app-api/whatsapp/send', { customer, message })
                setReply(result.message)
                setMessage('')
                setData(await shopAPI('/app-api/whatsapp/status'))
              } catch (error) {
                setError(String(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            <Field label="Search customers">
              <input
                className={input}
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
            </Field>
            <Field label="Customer">
              <select
                className={input}
                value={customer}
                onChange={(event) => setCustomer(event.target.value)}
                required
              >
                <option value="">Select an opted-in customer</option>
                {customers.records
                  .filter((customer) => customer.whatsappOptIn)
                  .map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name} · {customer.phone}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Message">
              <textarea
                className={input}
                rows={4}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                required
                maxLength={4096}
              />
            </Field>
            <button
              disabled={busy || !data.configured || !data.enabled || !data.planAllowed}
              className={`${button} w-full`}
            >
              {busy ? 'Sending…' : 'Send WhatsApp message'}
            </button>
          </form>
          {reply && (
            <p role="status" className="text-sm text-emerald-700">
              {reply}
            </p>
          )}
          <h3 className="text-sm font-bold">Recent delivery status</h3>
          {data.messages?.map((entry: any) => (
            <p
              className="flex justify-between gap-3 border-b py-2 text-xs"
              key={entry.providerMessageId}
            >
              <span>{new Date(entry.createdAt).toLocaleString('en-IN')}</span>
              <b>{entry.status}</b>
            </p>
          ))}
          {!data.messages?.length && (
            <p className="text-xs text-zinc-500">No messages sent from this shop yet.</p>
          )}
        </>
      )}
    </div>
  )
}
function BackupSettings() {
  const [backup, setBackup] = useState<unknown>(null),
    [preview, setPreview] = useState<any>(null),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false)
  return (
    <div className="space-y-4">
      <p className="text-sm leading-6 text-zinc-500">
        Export a private JSON backup of this shop’s business records. Restore is supported only into
        this same shop when it has no business records; existing data is never overwritten.
      </p>
      <button
        className={`${button} w-full`}
        onClick={async () => {
          try {
            await download(
              '/app-api/backup',
              `dukaan-backup-${new Date().toISOString().slice(0, 10)}.json`,
            )
            setMessage('Backup downloaded. Keep it private.')
          } catch (error) {
            setError(String(error))
          }
        }}
      >
        Download backup
      </button>
      <Field label="Choose a backup to preview">
        <input
          type="file"
          accept="application/json,.json"
          className={input}
          onChange={async (event) => {
            setPreview(null)
            setBackup(null)
            setError('')
            try {
              const file = event.target.files?.[0]
              if (!file) return
              if (file.size > 10 * 1024 * 1024)
                throw new Error('Backup must be smaller than 10 MB.')
              setBackup(JSON.parse(await file.text()))
            } catch (error) {
              setError(String(error))
            }
          }}
        />
      </Field>
      <button
        className="rounded-xl border px-4 py-2 text-sm font-bold"
        disabled={!backup || busy}
        onClick={async () => {
          setBusy(true)
          setError('')
          try {
            setPreview(await shopAPI('/app-api/backup', { action: 'preview', backup }))
          } catch (error) {
            setError(String(error))
          } finally {
            setBusy(false)
          }
        }}
      >
        Preview restore
      </button>
      {preview && (
        <section className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm">
          <h3 className="font-bold">Records to restore</h3>
          {Object.entries(preview.counts).map(([name, count]) => (
            <p key={name}>
              {name}: {String(count)}
            </p>
          ))}
          <button
            className={button}
            disabled={busy}
            onClick={async () => {
              if (!confirm('Restore the previewed backup into this empty shop?')) return
              setBusy(true)
              try {
                await shopAPI('/app-api/backup', { action: 'restore', backup })
                setPreview(null)
                setBackup(null)
                setMessage('Backup restored successfully.')
              } catch (error) {
                setError(String(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            Confirm restore
          </button>
        </section>
      )}
      <ErrorBox error={error} />
      {message && (
        <p role="status" className="text-sm text-emerald-700">
          {message}
        </p>
      )}
    </div>
  )
}
function DeviceSettings() {
  const [enabled, setEnabled] = useState(true),
    [spoken, setSpoken] = useState(true),
    [message, setMessage] = useState(''),
    [error, setError] = useState('')
  useEffect(() => {
    setEnabled(localStorage.getItem('dukaan-offline-enabled') !== 'false')
    setSpoken(localStorage.getItem('dukaan-spoken-replies') !== 'false')
  }, [])
  return (
    <div className="space-y-5">
      <p className="text-sm leading-6 text-zinc-500">
        Cached records are separated by account and shop on this device. Offline views are
        read-only; reconnect to save financial changes.
      </p>
      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            setEnabled(event.target.checked)
            localStorage.setItem('dukaan-offline-enabled', String(event.target.checked))
          }}
          className="accent-emerald-700"
        />
        Allow an offline cache on this device
      </label>
      <label className="flex items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={spoken}
          onChange={(event) => {
            setSpoken(event.target.checked)
            localStorage.setItem('dukaan-spoken-replies', String(event.target.checked))
          }}
          className="accent-emerald-700"
        />
        Speak assistant responses on this device
      </label>
      <button
        className="rounded-xl border px-4 py-2 text-sm"
        onClick={async () => {
          if (
            !confirm(
              'Clear cached records for this account on this device? Server records will be kept.',
            )
          )
            return
          try {
            await clearLocalData()
            setMessage('Local cache cleared. Server records are unchanged.')
          } catch (error) {
            setError(String(error))
          }
        }}
      >
        Clear this account’s local cache
      </button>
      <ErrorBox error={error} />
      {message && (
        <p role="status" className="text-sm text-emerald-700">
          {message}
        </p>
      )}
    </div>
  )
}
function PrivacySettings() {
  const [message, setMessage] = useState('')
  return (
    <div className="space-y-4 text-sm leading-6 text-zinc-600">
      <p>
        Your account is protected by server sessions. Platform credentials are never exposed to shop
        accounts. Financial and stock changes are validated on the server.
      </p>
      <button
        className="rounded-xl border px-4 py-2 text-sm"
        onClick={async () => {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
            stream.getTracks().forEach((track) => track.stop())
            setMessage('Microphone access works. No recording was kept.')
          } catch {
            setMessage(
              'Microphone access was denied or is unavailable. Update this site’s browser permission or type voice commands.',
            )
          }
        }}
      >
        Check microphone permission
      </button>
      <p>Sign out to lock the app. Sign in again with your password or linked verified phone.</p>
      <button
        className="rounded-xl bg-red-50 px-4 py-2 font-bold text-red-700"
        onClick={async () => {
          try {
            await shopAPI('/app-api/auth/logout', {}, 'POST')
            localStorage.removeItem('dukaan-device-workspace')
            window.location.assign('/')
          } catch (error) {
            setMessage(String(error))
          }
        }}
      >
        Lock app by signing out
      </button>
      {message && (
        <p role="status" className="rounded-xl bg-zinc-50 p-3 text-xs">
          {message}
        </p>
      )}
    </div>
  )
}
export default function SettingsModule({ header }: { header: React.ReactNode }) {
  const [panel, setPanel] = useState<string | null>(null)
  const items = [
    ['language', 'Language & account', 'Language, profile, subscription and phone OTP'],
    ['whatsapp', 'WhatsApp', 'Customer consent, messages and delivery status'],
    ['invoice', 'Invoice settings', 'Shop identity, GSTIN, address and numbering'],
    ['device', 'Local storage & voice', 'Read-only cache and spoken responses'],
    ['backup', 'Backup & restore', 'Download or preview a private shop backup'],
    ['privacy', 'Privacy & security', 'Microphone permissions and account lock'],
  ]
  return (
    <div>
      {header}
      <main className="content settings-content space-y-5">
        <div className="rounded-[20px] border border-green-100 bg-[#eff9f3] p-5">
          <span className="mb-3 inline-flex rounded-xl bg-white p-2 text-[var(--green)]">
            <Icon name="store" size={22} />
          </span>
          <h2 className="text-sm font-extrabold">Make Dukaan feel like yours</h2>
          <p className="mt-1 text-[11px] leading-5 text-[var(--muted)]">
            Your shop, your preferences. Everything in one place.
          </p>
        </div>
        {['GENERAL', 'DATA & PRIVACY'].map((group, index) => (
          <section key={group}>
            <h2 className="mb-2.5 px-1 text-[8px] font-bold tracking-[.16em] text-[var(--muted)]">
              {group}
            </h2>
            <div className="list-card">
              {items.slice(index * 3, index * 3 + 3).map(([key, title, description]) => (
                <button
                  key={key}
                  className="flex w-full items-center gap-3 border-b px-4 py-4 text-left transition last:border-0 hover:bg-[#f8fbf9]"
                  onClick={() => setPanel(key)}
                >
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#f1f5f2] text-[#617669]">
                    <Icon
                      name={
                        (
                          {
                            language: 'globe',
                            whatsapp: 'whatsapp',
                            invoice: 'bill',
                            device: 'database',
                            backup: 'cloud',
                            privacy: 'shield',
                          } as Record<string, IconName>
                        )[key]
                      }
                      size={19}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <b className="text-[11px] font-bold">{title}</b>
                    <small className="mt-1 block text-[9px] leading-4 text-[var(--muted)]">
                      {description}
                    </small>
                  </span>
                  <Icon name="chevron" size={17} />
                </button>
              ))}
            </div>
          </section>
        ))}
        <p className="pt-2 text-center text-[9px] text-[#9aa79f]">Dukaan AI · Made for Bharat</p>
      </main>
      {panel && (
        <Modal title={items.find((item) => item[0] === panel)![1]} close={() => setPanel(null)}>
          {panel === 'language' ? (
            <ShopAccount />
          ) : panel === 'whatsapp' ? (
            <WhatsAppSettings />
          ) : panel === 'invoice' ? (
            <InvoiceSettings />
          ) : panel === 'device' ? (
            <DeviceSettings />
          ) : panel === 'backup' ? (
            <BackupSettings />
          ) : (
            <PrivacySettings />
          )}
        </Modal>
      )}
    </div>
  )
}
