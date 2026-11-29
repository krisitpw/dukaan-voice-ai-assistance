import test from 'node:test'
import assert from 'node:assert/strict'
import { platformHref, readPlatformLocation, platformNavigation } from '../src/lib/platform-console'
import { platformFilters, requirePlatformActor } from '../src/lib/platform-data'
import {
  provisionShopInput,
  shopProfileInput,
  subscriptionActionInput,
} from '../src/lib/platform-operations'

test('platform URLs preserve every module, shop detail and tab across refresh/history parsing', () => {
  for (const item of platformNavigation) {
    const href = platformHref({ view: item.id })
    assert.equal(readPlatformLocation(new URL(href, 'http://localhost').search).view, item.id)
  }
  const location = { view: 'shops' as const, shop: 'shop / test', tab: 'subscription' }
  assert.deepEqual(
    readPlatformLocation(new URL(platformHref(location), 'http://localhost').search),
    { ...location, plan: undefined },
  )
  assert.equal(readPlatformLocation('?view=unknown').view, 'overview')
  assert.equal(readPlatformLocation('?view=audit&shop=private').shop, undefined)
})
test('platform read boundary rejects anonymous, shop and inactive administrator actors', () => {
  for (const actor of [
    { id: 'x' },
    { id: 'x', collection: 'users', active: true },
    { id: 'x', collection: 'superadmins', active: false },
  ])
    assert.throws(() => requirePlatformActor(actor))
  assert.doesNotThrow(() =>
    requirePlatformActor({ id: 'x', collection: 'superadmins', active: true }),
  )
})
test('platform filters bound pagination and dates and use IST calendar boundaries', () => {
  const f = platformFilters(
    new URL('http://localhost/?from=2026-11-01&to=2026-11-29&limit=20&page=2'),
  )
  assert.equal(f.from.toISOString(), '2026-10-31T18:30:00.000Z')
  assert.equal(f.to.toISOString(), '2026-11-29T18:29:59.999Z')
  for (const query of [
    'page=Infinity',
    'page=1.5',
    'limit=501',
    'from=bad',
    'from=2026-02-30',
    'from=2026-11-29&to=2026-11-01',
    'from=2020-01-01&to=2026-11-29',
    'capability=unsafe',
  ])
    assert.throws(() => platformFilters(new URL(`http://localhost/?${query}`)))
})
test('provisioning strictly validates ownership fields, explicit confirmation and payment claims', () => {
  const input = {
    ownerName: 'Owner',
    email: 'Owner@example.invalid',
    ownerPhone: '9876543210',
    shopName: 'Shop',
    shopPhone: '9876543210',
    address: '',
    gstin: '',
    businessType: 'kirana',
    plan: 'p',
    startsAt: new Date().toISOString(),
    paymentStatus: 'waived',
    amountPaid: 0,
    paymentReference: 'Approved trial',
    delivery: 'manual',
    confirmed: true,
  }
  const parsed = provisionShopInput.parse(input)
  assert.equal(parsed.email, 'owner@example.invalid')
  assert.equal(parsed.ownerPhone, '+919876543210')
  for (const bad of [
    { ...input, confirmed: false },
    { ...input, amountPaid: 1 },
    { ...input, role: 'superadmin' },
    { ...input, password: 'injected' },
    { ...input, ownerPhone: 'invalid' },
  ])
    assert.equal(provisionShopInput.safeParse(bad).success, false)
  assert.equal(
    shopProfileInput.safeParse({
      id: 'shop',
      name: 'Shop',
      phone: '+919876543210',
      address: '',
      gstin: '',
      businessType: 'kirana',
      owner: 'new-owner',
    }).success,
    false,
  )
  assert.equal(
    subscriptionActionInput.safeParse({
      action: 'cancel',
      id: 'sub',
      reason: 'Reason',
      confirmed: false,
    }).success,
    false,
  )
})
