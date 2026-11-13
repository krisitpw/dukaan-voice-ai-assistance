import { config } from 'dotenv'
config({ path: '.env.local', quiet: true })
const { getPool } = await import('../src/lib/mysql/database')
const { getStore } = await import('../src/lib/mysql/store')
try {
  const store = await getStore()
  if (
    !(
      await store.count({
        collection: 'plans',
        where: { code: { equals: 'free-trial' } },
        overrideAccess: true,
      })
    ).totalDocs
  ) {
    await store.create({
      collection: 'plans',
      overrideAccess: true,
      data: {
        name: 'Free Trial',
        code: 'free-trial',
        price: 0,
        currency: 'INR',
        billingCycle: 'trial',
        durationDays: 14,
        voiceMinutes: 30,
        aiRequests: 100,
        maxUsers: 1,
        maxShops: 1,
        maxProducts: 100,
        maxBills: 100,
        whatsappEnabled: false,
        reportsEnabled: true,
        active: true,
      },
    })
    console.log('Created the 14-day trial plan.')
  }
  if (!(await store.count({ collection: 'platform-settings', overrideAccess: true })).totalDocs)
    await store.create({
      collection: 'platform-settings',
      overrideAccess: true,
      data: {
        key: 'platform',
        registrationEnabled: true,
        supportEmail: '',
        maintenanceMessage: '',
      },
    })
  console.log('Starter settings verified; no business demo records added.')
} finally {
  await getPool().end()
}
