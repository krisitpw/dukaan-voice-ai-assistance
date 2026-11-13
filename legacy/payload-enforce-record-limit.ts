import type { CollectionBeforeValidateHook } from 'payload'
import { getUserShopId } from '../src/collections/access'
import { requireFeature } from '../src/lib/subscriptions'
import { ApiError } from '../src/lib/api-error'
export const enforceRecordLimit: CollectionBeforeValidateHook = async ({ req, operation, collection }) => { const shop = getUserShopId(req.user); if (!shop) return; const { plan } = await requireFeature(shop); if (operation !== 'create') return; const field = collection.slug === 'products' ? 'maxProducts' : collection.slug === 'bills' ? 'maxBills' : null; if (field && (await req.payload.count({ collection: collection.slug, where: { shop: { equals: shop } }, overrideAccess: true, req })).totalDocs >= Number(plan![field])) throw new ApiError(403, 'PLAN_LIMIT', 'Plan limit reached.') }
