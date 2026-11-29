'use client'
import { useEffect, useRef, useState } from 'react'
import type { Plan, PlatformSetting } from '@/payload-types'
import type { PlatformShop, PlatformSubscription } from '@/lib/platform-console'
import { shopAPI } from '../shop/client'
import { Dialog, Field, ErrorState, input, primary, secondary, currency, muted } from './ui'

export const platformAPI = <T = any,>(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
) => shopAPI<T>(`/app-api/platform/${path}`, body, method, signal)
type FormProps = { close: () => void; onSaved: (message: string) => void }
export type SetupAccess = {
  delivery: 'manual' | 'email'
  setupURL?: string
  expiresAt: string
  message: string
}
export function AccessResult({ access, close }: { access: SetupAccess; close: () => void }) {
  const [message, setMessage] = useState('')
  return (
    <Dialog title="Account access prepared" close={close}>
      <p className={muted}>{access.message}</p>
      {access.setupURL && (
        <div className="mt-4 space-y-3">
          <Field label="One-use setup link">
            <input
              className={input}
              value={access.setupURL}
              readOnly
              autoComplete="off"
              spellCheck={false}
              onFocus={(e) => e.target.select()}
            />
          </Field>
          <button
            className={secondary}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(access.setupURL!)
                setMessage('Copied. Share privately with the owner.')
              } catch {
                setMessage('Select and copy the link manually.')
              }
            }}
          >
            Copy setup link
          </button>
          <p className={muted}>
            This link is shown only in this dialog. It is not saved in browser storage or audit
            logs. It expires in one hour and can be used once.
          </p>
        </div>
      )}
      {message && (
        <p role="status" className="mt-3 text-sm text-[#087C38]">
          {message}
        </p>
      )}
      <button className={`${primary} mt-5`} onClick={close}>
        Done
      </button>
    </Dialog>
  )
}
function useOptions<T>(resource: string, search: string, enabled = true) {
  const [options, setOptions] = useState<T[]>([]),
    [error, setError] = useState('')
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      platformAPI<{ docs: T[] }>(
        `${resource}?search=${encodeURIComponent(search)}&limit=50`,
        undefined,
        'GET',
        controller.signal,
      )
        .then((data) => {
          setOptions(data.docs)
          setError('')
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message)
        })
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [resource, search, enabled])
  return { options, error }
}
export function PlanFields({ initial }: { initial?: Plan | null }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan name">
          <input
            className={input}
            name="name"
            defaultValue={initial?.name}
            required
            maxLength={100}
          />
        </Field>
        <Field label="Plan code">
          <input
            className={input}
            name="code"
            pattern="[a-z0-9-]+"
            defaultValue={initial?.code}
            required
            maxLength={60}
          />
        </Field>
        <Field label="Price (INR)">
          <input
            className={input}
            name="price"
            type="number"
            min="0"
            step="0.01"
            defaultValue={initial?.price || 0}
            required
          />
        </Field>
        <Field label="Billing cycle">
          <select
            className={input}
            name="billingCycle"
            defaultValue={initial?.billingCycle || 'monthly'}
          >
            <option value="trial">Trial</option>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
        </Field>
        {(
          [
            { key: 'durationDays', label: 'Duration (days)', value: 30, min: 1 },
            { key: 'voiceMinutes', label: 'Voice minutes', value: 100, min: 0 },
            { key: 'aiRequests', label: 'AI requests', value: 500, min: 0 },
            { key: 'maxUsers', label: 'Maximum users', value: 1, min: 1 },
            { key: 'maxShops', label: 'Maximum shops', value: 1, min: 1 },
            { key: 'maxProducts', label: 'Maximum products', value: 1000, min: 0 },
            { key: 'maxBills', label: 'Maximum bills (all time)', value: 1000, min: 0 },
          ] as const
        ).map((f) => (
          <Field key={f.key} label={f.label}>
            <input
              name={f.key}
              className={input}
              type="number"
              step={f.key === 'voiceMinutes' ? '0.01' : '1'}
              min={f.min}
              max={f.key === 'durationDays' ? 3660 : undefined}
              defaultValue={initial?.[f.key] ?? f.value}
              required
            />
          </Field>
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        {(['whatsappEnabled', 'reportsEnabled', 'active'] as const).map((key) => (
          <label key={key} className="flex items-center gap-2 text-xs font-semibold">
            <input
              name={key}
              type="checkbox"
              className="size-4 accent-[#087C38]"
              defaultChecked={initial ? Boolean(initial[key]) : key !== 'whatsappEnabled'}
            />
            {key === 'active'
              ? 'Available'
              : key === 'reportsEnabled'
                ? 'Reports included'
                : 'WhatsApp included'}
          </label>
        ))}
      </div>
    </>
  )
}
export function PlanForm({ initial, close, onSaved }: FormProps & { initial?: Plan | null }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <Dialog
      title={initial ? 'Edit subscription plan' : 'Add subscription plan'}
      close={close}
      busy={busy}
    >
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const form = new FormData(e.currentTarget)
          setBusy(true)
          setError('')
          const data: Record<string, unknown> = {
            currency: 'INR',
            ...(initial ? { id: initial.id } : {}),
          }
          for (const key of ['name', 'code', 'billingCycle']) data[key] = form.get(key)
          for (const key of [
            'price',
            'durationDays',
            'voiceMinutes',
            'aiRequests',
            'maxUsers',
            'maxShops',
            'maxProducts',
            'maxBills',
          ])
            data[key] = Number(form.get(key))
          for (const key of ['whatsappEnabled', 'reportsEnabled', 'active'])
            data[key] = form.has(key)
          try {
            await platformAPI('plans', data)
            onSaved('Plan saved. Existing expiry dates were retained.')
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="rounded-xl bg-[#F3FAF5] p-3 text-xs leading-6 text-[#087C38]">
          Duration applies to new assignments. Existing expiry dates stay unchanged. Price,
          availability and usage limits use the current plan configuration for existing subscribers;
          limits are not snapshotted.
        </p>
        <fieldset disabled={busy} className="space-y-5">
          <PlanFields initial={initial} />
          <ErrorState error={error} />
          <button className={`${primary} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Save plan'}
          </button>
        </fieldset>
      </form>
    </Dialog>
  )
}
export function ShopProfileForm({ shop, close, onSaved }: FormProps & { shop: PlatformShop }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <Dialog title="Edit shop profile" close={close} busy={busy}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const data = Object.fromEntries(new FormData(e.currentTarget))
          setBusy(true)
          setError('')
          try {
            await platformAPI('shop-profile', { ...data, id: shop.id })
            onSaved('Shop profile updated.')
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          <Field label="Shop name">
            <input
              className={input}
              name="name"
              defaultValue={shop.name}
              required
              maxLength={160}
            />
          </Field>
          <Field label="Shop phone">
            <input
              className={input}
              type="tel"
              name="phone"
              defaultValue={shop.phone}
              required
              maxLength={30}
            />
          </Field>
          <Field label="Address">
            <textarea
              className={input}
              name="address"
              defaultValue={shop.address || ''}
              maxLength={500}
              rows={3}
            />
          </Field>
          <Field label="GSTIN (optional)">
            <input className={input} name="gstin" defaultValue={shop.gstin || ''} maxLength={20} />
          </Field>
          <Field label="Business type">
            <select
              name="businessType"
              className={input}
              defaultValue={shop.businessType || 'kirana'}
            >
              {['kirana', 'general', 'pharmacy', 'other'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </Field>
          <ErrorState error={error} />
          <button className={`${primary} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Save shop'}
          </button>
        </fieldset>
      </form>
    </Dialog>
  )
}
function PlanChoice({
  value,
  onChange,
  plans,
}: {
  value: string
  onChange: (v: string) => void
  plans: Plan[]
}) {
  const plan = plans.find((p) => p.id === value)
  return (
    <>
      <Field label="Assign plan">
        <select className={input} value={value} onChange={(e) => onChange(e.target.value)} required>
          <option value="">Select an active plan</option>
          {plans
            .filter((p) => p.active || p.id === value)
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {currency(p.price)} · {p.durationDays} days
              </option>
            ))}
        </select>
      </Field>
      {plan && (
        <div className="rounded-xl bg-[#F3FAF5] p-4 text-xs leading-6">
          <b>
            {plan.name} · {currency(plan.price)}
          </b>
          <p>
            {plan.voiceMinutes} voice minutes · {plan.aiRequests} AI requests
          </p>
          <p>
            {plan.maxProducts} products · {plan.maxBills} bills · {plan.maxUsers} users ·{' '}
            {plan.maxShops} shops
          </p>
          <p>
            WhatsApp: {plan.whatsappEnabled ? 'Included' : 'Not included'} · Reports:{' '}
            {plan.reportsEnabled ? 'Included' : 'Not included'}
          </p>
        </div>
      )}
    </>
  )
}
export function ProvisionShop({
  close,
  onSaved,
  onAccess,
}: {
  close: () => void
  onSaved: (id: string) => void
  onAccess: (a: SetupAccess) => void
}) {
  const [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [search, setSearch] = useState('')
  const [form, setForm] = useState({
    ownerName: '',
    email: '',
    ownerPhone: '',
    shopName: '',
    shopPhone: '',
    address: '',
    gstin: '',
    businessType: 'kirana',
    plan: '',
    startsAt: new Date().toISOString().slice(0, 10),
    paymentStatus: 'waived',
    amountPaid: '0',
    paymentReference: '',
    delivery: 'manual',
  })
  const { options: plans, error: optionError } = useOptions<Plan>('plans', search),
    submitting = useRef(false),
    selectedPlan = useRef<Plan | undefined>(undefined)
  const availablePlans =
    selectedPlan.current && !plans.some((p) => p.id === selectedPlan.current!.id)
      ? [selectedPlan.current, ...plans]
      : plans
  const set = (key: keyof typeof form, value: string) => setForm((f) => ({ ...f, [key]: value })),
    plan = availablePlans.find((p) => p.id === form.plan)
  const steps = ['Owner', 'Shop', 'Subscription', 'Account access', 'Review']
  const control = (
    key: keyof typeof form,
    label: string,
    type = 'text',
    required = true,
    maxLength = 160,
  ) => (
    <Field label={label}>
      <input
        className={input}
        type={type}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        required={required}
        maxLength={maxLength}
        autoComplete="off"
      />
    </Field>
  )
  return (
    <Dialog title="Add Shopkeeper" close={close} busy={busy}>
      <ol className="mb-5 flex justify-between gap-1" aria-label="Provisioning progress">
        {steps.map((s, i) => (
          <li
            key={s}
            aria-current={step === i ? 'step' : undefined}
            className={`flex flex-col items-center gap-1 text-[9px] ${step === i ? 'font-bold text-[#087C38]' : 'text-[#717B74]'}`}
          >
            <span
              className={`grid size-7 place-items-center rounded-full text-xs ${i <= step ? 'bg-[#E8F8EE] text-[#087C38]' : 'bg-[#f0f2f1]'}`}
            >
              {i + 1}
            </span>
            {s}
          </li>
        ))}
      </ol>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (submitting.current) return
          setError('')
          if (step < 4) {
            setStep(step + 1)
            return
          }
          submitting.current = true
          setBusy(true)
          try {
            const result = await platformAPI<{ doc: { shopId: string; access: SetupAccess } }>(
              'provision-shop',
              {
                ...form,
                startsAt: new Date(`${form.startsAt}T00:00:00+05:30`).toISOString(),
                amountPaid: Number(form.amountPaid),
                confirmed: true,
              },
            )
            onSaved(result.doc.shopId)
            onAccess(result.doc.access)
          } catch (err) {
            setError((err as Error).message)
          } finally {
            submitting.current = false
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          {step === 0 && (
            <>
              {control('ownerName', 'Owner full name')}
              {control('email', 'Email', 'email', true, 180)}
              {control('ownerPhone', 'Mobile number', 'tel', true, 30)}
              <p className={muted}>
                Use an international number, or a 10-digit Indian mobile number. Existing owners are
                not overwritten.
              </p>
            </>
          )}
          {step === 1 && (
            <>
              {control('shopName', 'Shop name')}
              {control('shopPhone', 'Shop phone', 'tel', true, 30)}
              <Field label="Full address, including city, state and PIN">
                <textarea
                  className={input}
                  value={form.address}
                  onChange={(e) => set('address', e.target.value)}
                  maxLength={500}
                  rows={3}
                />
              </Field>
              {control('gstin', 'GSTIN (optional)', 'text', false, 20)}
              <Field label="Business type">
                <select
                  className={input}
                  value={form.businessType}
                  onChange={(e) => set('businessType', e.target.value)}
                >
                  {['kirana', 'general', 'pharmacy', 'other'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
            </>
          )}
          {step === 2 && (
            <>
              <Field label="Find plan">
                <input
                  className={input}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search plans by name…"
                />
              </Field>
              <ErrorState error={optionError} />
              <PlanChoice
                value={form.plan}
                onChange={(v) => {
                  selectedPlan.current = availablePlans.find((p) => p.id === v)
                  set('plan', v)
                }}
                plans={availablePlans}
              />
              {control('startsAt', 'Subscription start (IST)', 'date')}
              <Field label="Payment status">
                <select
                  className={input}
                  value={form.paymentStatus}
                  onChange={(e) => {
                    set('paymentStatus', e.target.value)
                    if (e.target.value === 'waived') set('amountPaid', '0')
                  }}
                >
                  <option value="waived">Waived / complimentary</option>
                  <option value="paid">Paid — recorded manually</option>
                </select>
              </Field>
              <Field label="Amount received (INR)">
                <input
                  className={input}
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amountPaid}
                  disabled={form.paymentStatus === 'waived'}
                  onChange={(e) => set('amountPaid', e.target.value)}
                  required
                />
              </Field>
              {control('paymentReference', 'Payment / approval reference', 'text', true, 180)}
            </>
          )}
          {step === 3 && (
            <>
              <Field label="Setup-link delivery">
                <select
                  className={input}
                  value={form.delivery}
                  onChange={(e) => set('delivery', e.target.value)}
                >
                  <option value="manual">Display once for secure private sharing</option>
                  <option value="email">Send through configured email service</option>
                </select>
              </Field>
              <p className="rounded-xl bg-[#F3FAF5] p-4 text-xs leading-6 text-[#087C38]">
                The owner sets their own password through a one-use link that expires in one hour.
                No permanent password is displayed or emailed. Email requires a configured delivery
                service.
              </p>
            </>
          )}
          {step === 4 && (
            <>
              <h3 className="text-sm font-bold">Review and confirm</h3>
              <dl className="space-y-3 rounded-xl bg-[#F7F9F8] p-4 text-xs">
                {[
                  ['Owner', form.ownerName],
                  ['Email', form.email],
                  ['Mobile', form.ownerPhone],
                  ['Shop', form.shopName],
                  ['Shop phone', form.shopPhone],
                  ['Address', form.address || 'Not provided'],
                  ['GSTIN', form.gstin || 'Not provided'],
                  ['Plan', plan?.name || form.plan],
                  ['Start', form.startsAt],
                  ['Duration', plan ? `${plan.durationDays} days` : 'From selected plan'],
                  ['Payment', `${form.paymentStatus} · ${currency(Number(form.amountPaid))}`],
                  ['Reference', form.paymentReference],
                  ['Access', form.delivery === 'manual' ? 'Private setup link' : 'Email service'],
                ].map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[90px_1fr] gap-3">
                    <dt className="text-[#717B74]">{label}</dt>
                    <dd className="break-words font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              <label className="flex items-start gap-2 text-xs leading-6">
                <input type="checkbox" required className="mt-1 size-4 shrink-0 accent-[#087C38]" />
                I confirm these details and authorize provisioning this owner, shop and
                subscription.
              </label>
            </>
          )}
          <ErrorState error={error} />
          <div className="flex justify-between gap-2">
            <button
              type="button"
              className={secondary}
              disabled={busy || step === 0}
              onClick={() => setStep(step - 1)}
            >
              Back
            </button>
            <button className={primary} disabled={busy}>
              {busy ? 'Provisioning…' : step === 4 ? 'Confirm & provision' : 'Continue'}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  )
}
export function SubscriptionForm({
  initial,
  shopId,
  close,
  onSaved,
}: { initial?: PlatformSubscription; shopId?: string } & FormProps) {
  const [action, setAction] = useState<'assign' | 'extend' | 'cancel'>(
      initial ? 'extend' : 'assign',
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [shopSearch, setShopSearch] = useState(''),
    [planSearch, setPlanSearch] = useState(''),
    [shop, setShop] = useState(shopId || ''),
    [plan, setPlan] = useState('')
  const selectedPlan = useRef<Plan | undefined>(undefined)
  const { options: shops, error: shopError } = useOptions<PlatformShop>(
      'console-shops',
      shopSearch,
      action === 'assign',
    ),
    { options: plans, error: planError } = useOptions<Plan>(
      'plans',
      planSearch,
      action === 'assign',
    )
  return (
    <Dialog
      title={initial ? 'Manage subscription' : 'Assign subscription'}
      close={close}
      busy={busy}
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busy) return
          const f = new FormData(e.currentTarget)
          setBusy(true)
          setError('')
          try {
            const data =
              action === 'assign'
                ? {
                    action,
                    shop,
                    plan,
                    startsAt: new Date(`${f.get('startsAt')}T00:00:00+05:30`).toISOString(),
                    paymentStatus: f.get('paymentStatus'),
                    amountPaid: Number(f.get('amountPaid')),
                    paymentReference: f.get('paymentReference'),
                    confirmed: true,
                  }
                : action === 'extend'
                  ? {
                      action,
                      id: initial!.id,
                      endsAt: new Date(`${f.get('endsAt')}T23:59:59.999+05:30`).toISOString(),
                      expectedEndsAt: initial!.endsAt,
                      reason: f.get('reason'),
                      confirmed: true,
                    }
                  : { action, id: initial!.id, reason: f.get('reason'), confirmed: true }
            await platformAPI('subscription-action', data)
            onSaved('Subscription updated and audit recorded.')
          } catch (err) {
            setError((err as Error).message)
          } finally {
            setBusy(false)
          }
        }}
      >
        <fieldset disabled={busy} className="space-y-4">
          {initial && (
            <>
              <p className="text-sm font-bold">
                {initial.shopName} · {initial.planName}
              </p>
              <Field label="Operation">
                <select
                  className={input}
                  value={action}
                  onChange={(e) => setAction(e.target.value as typeof action)}
                >
                  <option value="extend">Extend expiry explicitly</option>
                  <option value="cancel">Cancel assignment</option>
                  <option value="assign">Assign / change plan</option>
                </select>
              </Field>
            </>
          )}
          {action === 'assign' ? (
            <>
              <Field label="Find shop">
                <input
                  className={input}
                  value={shopSearch}
                  onChange={(e) => setShopSearch(e.target.value)}
                  placeholder="Shop, owner, phone or email…"
                />
              </Field>
              <Field label="Shop">
                <select
                  className={input}
                  value={shop}
                  onChange={(e) => setShop(e.target.value)}
                  required
                >
                  <option value="">Select shop</option>
                  {shop && !shops.some((s) => s.id === shop) && (
                    <option value={shop}>Selected shop · {shop}</option>
                  )}
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {s.ownerName}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Find plan">
                <input
                  className={input}
                  value={planSearch}
                  onChange={(e) => setPlanSearch(e.target.value)}
                />
              </Field>
              <ErrorState error={shopError || planError} />
              <PlanChoice
                value={plan}
                onChange={(value) => {
                  selectedPlan.current = plans.find((p) => p.id === value) || selectedPlan.current
                  setPlan(value)
                }}
                plans={
                  selectedPlan.current && !plans.some((p) => p.id === selectedPlan.current!.id)
                    ? [selectedPlan.current, ...plans]
                    : plans
                }
              />
              <Field label="Start date (IST)">
                <input
                  type="date"
                  name="startsAt"
                  className={input}
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                />
              </Field>
              <Field label="Payment status">
                <select name="paymentStatus" className={input}>
                  <option value="waived">Waived / complimentary</option>
                  <option value="paid">Paid — recorded manually</option>
                </select>
              </Field>
              <Field label="Amount received (INR)">
                <input
                  type="number"
                  name="amountPaid"
                  className={input}
                  min="0"
                  step="0.01"
                  defaultValue="0"
                  required
                />
              </Field>
              <Field label="Payment / approval reference">
                <input className={input} name="paymentReference" required maxLength={180} />
              </Field>
              <p className={muted}>
                This explicitly replaces overlapping active/trial assignments when the new plan
                starts. Existing access is retained until a future start date. History and payments
                remain recorded. New limits apply from the assigned plan.
              </p>
            </>
          ) : (
            <>
              {action === 'extend' && (
                <Field label="New expiry date (IST)">
                  <input
                    className={input}
                    name="endsAt"
                    type="date"
                    required
                    min={initial!.endsAt.slice(0, 10)}
                  />
                </Field>
              )}
              <Field label="Reason">
                <textarea className={input} name="reason" required minLength={5} maxLength={180} />
              </Field>
              <p className={muted}>
                {action === 'extend'
                  ? 'An expired paid or waived subscription will regain access only after this explicit extension. Payment records are unchanged.'
                  : 'Cancellation ends entitlement immediately. It does not record a refund or delete history.'}
              </p>
            </>
          )}
          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" required className="size-4 accent-[#087C38]" />
            Confirm this privileged change.
          </label>
          <ErrorState error={error} />
          <button className={`${primary} w-full`} disabled={busy}>
            {busy ? 'Saving…' : 'Confirm subscription change'}
          </button>
        </fieldset>
      </form>
    </Dialog>
  )
}
export function SettingsForm({
  initial,
  onSaved,
}: {
  initial?: PlatformSetting
  onSaved: (message: string) => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const f = new FormData(e.currentTarget)
        setBusy(true)
        setError('')
        try {
          await platformAPI('settings', {
            registrationEnabled: f.has('registrationEnabled'),
            supportEmail: f.get('supportEmail'),
            maintenanceMessage: f.get('maintenanceMessage'),
          })
          onSaved('Platform settings saved.')
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      <h2 className="text-base font-bold">General settings</h2>
      <fieldset disabled={busy} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Platform name">
            <input className={input} value="Dukaan AI" readOnly />
          </Field>
          <Field label="Support email">
            <input
              className={input}
              type="email"
              name="supportEmail"
              defaultValue={initial?.supportEmail || ''}
              maxLength={254}
            />
          </Field>
          <Field label="Reporting timezone">
            <input className={input} value="Asia/Kolkata (IST)" readOnly />
          </Field>
        </div>
        <Field label="Maintenance / support message">
          <textarea
            className={input}
            name="maintenanceMessage"
            maxLength={500}
            rows={3}
            defaultValue={initial?.maintenanceMessage || ''}
          />
        </Field>
        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            name="registrationEnabled"
            className="size-4 accent-[#087C38]"
            defaultChecked={initial?.registrationEnabled !== false}
          />
          Allow new shopkeeper self-registration
        </label>
        <p className={muted}>
          The message is informational. It does not suspend existing shops. Platform name and
          reporting timezone are fixed in this application.
        </p>
        <ErrorState error={error} />
        <div className="flex justify-end">
          <button className={primary} disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
