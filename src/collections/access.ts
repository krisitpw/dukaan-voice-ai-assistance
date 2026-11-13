import type { Access, FieldAccess } from 'payload'
import type { User, Shop } from '@/payload-types'

type AppUser = {
  id: User['id']
  collection?: string
  shop?: Shop['id'] | { id: Shop['id'] } | null
  role?: string
}

export const isAppUser = (user: unknown): user is AppUser =>
  Boolean(user && typeof user === 'object' && (user as AppUser).collection === 'users')

export const getUserShopId = (user: unknown) => {
  if (!isAppUser(user) || !user.shop) return null
  return typeof user.shop === 'object' ? user.shop.id : user.shop
}

export const ownProfile: Access = ({ req }) => {
  if (!isAppUser(req.user)) return false
  return { id: { equals: req.user.id } }
}

export const tenantRead: Access = ({ req }) => {
  const shop = getUserShopId(req.user)
  return shop ? { shop: { equals: shop } } : false
}

export const tenantCreate: Access = ({ req }) => Boolean(getUserShopId(req.user))

export const tenantWrite: Access = ({ req }) => {
  const shop = getUserShopId(req.user)
  return shop ? { shop: { equals: shop } } : false
}

export const serverOnlyField: FieldAccess = () => false
