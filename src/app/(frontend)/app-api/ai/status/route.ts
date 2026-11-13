import { errorResponse, requireAppUser } from '@/lib/app-auth'
import { providerStatus, type Provider } from '@/lib/provider-manager'
import { getStore } from '@/lib/mysql/store'
import { isAIProvider, modelIssue } from '@/lib/provider-catalog'
export async function GET() {
  try {
    const user = await requireAppUser()
    const store = await getStore(),
      result = await store.find({
        collection: 'platform-integrations',
        where: { enabled: { equals: true }, isDefault: { equals: true } },
        overrideAccess: true,
        pagination: false,
        depth: 0,
      })
    const services: Record<
      string,
      { ready: boolean; provider?: string; issue?: string; basicAvailable?: boolean }
    > = {}
    for (const capability of ['stt', 'llm', 'tts']) {
      const integration = result.docs.find((item) => item.capability === capability)
      if (!integration || !isAIProvider(integration.provider)) {
        services[capability] = {
          ready: false,
          ...(capability === 'llm' ? { basicAvailable: true } : {}),
          issue: `No default ${capability.toUpperCase()} service is enabled. Ask your platform administrator to configure it.`,
        }
        continue
      }
      const status = await providerStatus(integration.provider),
        issue = modelIssue(integration.provider, capability, integration.model || '')
      services[capability] = {
        ready: status.configured && !issue,
        provider: integration.provider,
        ...(!status.configured
          ? {
              issue: `The ${capability.toUpperCase()} provider needs credentials. Contact your platform administrator.`,
            }
          : issue
            ? { issue }
            : {}),
      }
    }
    return Response.json(
      { ok: true, language: user.language, services },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
