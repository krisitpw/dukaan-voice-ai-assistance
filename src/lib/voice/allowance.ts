import { ApiError } from '../api-error'

type PlanAllowance = { name: string; voiceMinutes: number; aiRequests: number }
type Usage = { voiceMinutes: number; aiRequests: number }

export function requireVoiceAllowance(
  plan: PlanAllowance,
  usage: Usage,
  periodEndsAt: string,
  needsAIRequest: boolean,
) {
  const remainingSeconds = Math.max(
    0,
    Math.floor((plan.voiceMinutes - usage.voiceMinutes) * 60 + 1e-8),
  )
  const resource =
    remainingSeconds < 10
      ? 'voice_minutes'
      : needsAIRequest && usage.aiRequests >= plan.aiRequests
        ? 'ai_requests'
        : null
  if (!resource) return remainingSeconds

  const voice = resource === 'voice_minutes'
  const included = voice ? plan.voiceMinutes : plan.aiRequests
  const used = voice ? Math.round(usage.voiceMinutes * 100) / 100 : usage.aiRequests
  const remaining = voice ? remainingSeconds / 60 : Math.max(0, included - used)
  throw new ApiError(
    403,
    'USAGE_LIMIT',
    voice
      ? `${plan.name}: ${used} of ${included} included voice minutes used. ${remainingSeconds > 0 ? `Only ${remainingSeconds} seconds remain; starting a session requires 10 seconds.` : 'No voice time remains.'} Contact your administrator to renew or change your plan.`
      : `${plan.name}: ${used} of ${included} included AI requests used. Contact your administrator to renew or change your plan.`,
    { resource, planName: plan.name, included, used, remaining, periodEndsAt },
  )
}
