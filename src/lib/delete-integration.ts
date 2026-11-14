import 'server-only'
import { ApiError } from './api-error'
import { type Actor, MySQLStore } from './mysql/store'

// Dedicated, audited workflow; generic platform record deletion stays forbidden.
export async function deleteIntegration(store: MySQLStore, user: Actor, id: string) {
  if (user.collection !== 'superadmins' || user.active !== true)
    throw new ApiError(403, 'FORBIDDEN', 'Active platform administrator access is required.')
  return store.transaction(async (tx) => {
    await tx
      .getTransactionConnection()
      .query("SELECT id FROM dukaan_platform_settings WHERE `key`='platform' FOR UPDATE")
    const integration = await tx.findByID({
      collection: 'platform-integrations',
      id,
      user,
      overrideAccess: false,
      depth: 0,
    })
    await tx.delete({ collection: 'platform-integrations', id, overrideAccess: true })
    await tx.create({
      collection: 'platform-audit-logs',
      overrideAccess: true,
      data: {
        actor: user.id,
        action: 'integrations.delete',
        metadata: {
          id,
          provider: integration.provider,
          capability: integration.capability,
          model: integration.model,
          wasDefault: integration.isDefault,
          sharedCredentialsPreserved: true,
        },
      },
    })
    return { id }
  })
}
