import type { Plan, Subscription } from '@/payload-types'
import type { SubscriptionOverview } from '@/lib/subscription-status'
const date = (value: string) =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(value)) + ' IST'
export default function SubscriptionStatusPanel({
  plan,
  subscription,
  overview,
  usage,
  plans,
}: {
  plan: Plan | null
  subscription: Subscription | null
  overview?: SubscriptionOverview
  usage: { aiRequests: number; voiceMinutes: number }
  plans: Plan[]
}) {
  const active = Boolean(plan && subscription)
  const state = overview?.state || (active ? 'active' : 'missing')
  const title = active
    ? plan!.name
    : state === 'expired'
      ? `${overview?.planName || 'Subscription'} expired`
      : state === 'upcoming'
        ? 'Subscription scheduled'
        : state === 'inactive'
          ? 'Subscription inactive'
          : 'Activation required'
  return (
    <section className="rounded-2xl bg-emerald-50 p-4" aria-label="Your subscription">
      <p className="text-xs font-bold uppercase text-emerald-700">Your subscription</p>
      <h2 className="mt-2 text-xl font-bold">{title}</h2>
      <p className="mt-2 text-xs leading-5 text-zinc-600">
        {active
          ? `Valid until ${date(subscription!.endsAt)}`
          : state === 'expired' && overview?.endsAt
            ? `Expired on ${date(overview.endsAt)}. Contact the administrator to renew. Your existing records remain available.`
            : state === 'upcoming' && overview?.startsAt
              ? `Starts ${date(overview.startsAt)}. Your existing records remain available.`
              : 'Your existing records remain available. Contact the administrator to activate a plan.'}
      </p>
      {!active && (
        <p className="mt-3 text-xs font-semibold text-emerald-800">
          {overview?.startsAt ? 'Usage during the previous subscription period' : 'Recorded usage'}{' '}
          · no active allowance
        </p>
      )}
      {[
        { label: 'AI requests', used: usage.aiRequests, max: plan?.aiRequests },
        {
          label: 'Voice minutes (estimated)',
          used: Math.ceil(usage.voiceMinutes),
          max: plan?.voiceMinutes,
        },
      ].map((meter) => (
        <div className="mt-3" key={meter.label}>
          <p className="flex justify-between gap-2 text-xs">
            <span>{meter.label}</span>
            <span>
              {meter.used}
              {active ? ` / ${meter.max}` : ' used'}
            </span>
          </p>
          {active && Number(meter.max) > 0 && (
            <progress
              aria-label={meter.label}
              className="mt-2 h-2 w-full accent-emerald-600"
              value={meter.used}
              max={meter.max}
            />
          )}
        </div>
      ))}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-bold">Available plans</summary>
        {plans.map((available) => (
          <p className="mt-3 rounded-xl bg-white p-3 text-xs" key={available.id}>
            <b>{available.name}</b> · ₹{available.price} / {available.billingCycle} ·{' '}
            {available.durationDays} days
            <br />
            {available.maxProducts} products · {available.maxBills} bills
            <br />
            Contact the administrator for activation or renewal.
          </p>
        ))}
      </details>
    </section>
  )
}
