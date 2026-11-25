import { billCustomerDetails } from './bill-customer-fields'
import { ApiError } from './api-error'
import { customerPhoneCandidates } from './customer-phone'
import type { MySQLStore } from './mysql/store'
import type { VoiceUser } from './voice/repository'
import { writeAudit } from './audit'

/** Caller must hold the existing shop transaction/lock. Never commits independently. */
export async function resolveBillCustomer(
  store: MySQLStore,
  user: VoiceUser,
  input: Record<string, unknown>,
) {
  const { customerDetails, ...data } = input
  if (customerDetails) {
    if (data.customer)
      throw new ApiError(
        422,
        'CUSTOMER_CHOICE_REQUIRED',
        'Select an existing customer or enter a new customer, not both.',
      )
    const details = billCustomerDetails.parse(customerDetails)
    const matches = await store.find({
      collection: 'customers',
      user,
      overrideAccess: false,
      depth: 0,
      limit: 2,
      where: {
        or: customerPhoneCandidates(details.phone).map((phone) => ({ phone: { equals: phone } })),
      },
    })
    if (matches.docs.length > 1)
      throw new ApiError(
        422,
        'AMBIGUOUS_CUSTOMER',
        'Multiple customers have this mobile. Select the correct existing customer.',
      )
    const existing = matches.docs[0]
    if (
      existing &&
      existing.name.normalize('NFKC').trim().toLowerCase() !==
        details.name.normalize('NFKC').trim().toLowerCase()
    )
      throw new ApiError(
        422,
        'CUSTOMER_PHONE_EXISTS',
        'This mobile belongs to an existing customer. Select that customer or correct the mobile.',
      )
    const customer =
      existing ||
      (await store.create({ collection: 'customers', data: details, user, overrideAccess: false }))
    if (!existing)
      await writeAudit({
        store,
        user,
        action: 'create',
        resource: 'customers',
        resourceId: customer.id,
      })
    return { ...data, customer: customer.id, customerName: customer.name }
  }
  if (data.customer) {
    const customer = await store.findByID({
      collection: 'customers',
      id: String(data.customer),
      user,
      overrideAccess: false,
      depth: 0,
    })
    return { ...data, customerName: customer.name }
  }
  if (data.customerName) {
    const matches = await store.find({
      collection: 'customers',
      user,
      overrideAccess: false,
      depth: 0,
      limit: 2,
      where: { name: { equals: String(data.customerName) } },
    })
    if (matches.docs.length !== 1)
      throw new ApiError(
        422,
        matches.docs.length ? 'AMBIGUOUS_CUSTOMER' : 'CUSTOMER_NOT_FOUND',
        'Select an existing customer, enter the new customer’s name and mobile, or explicitly choose walk-in before saving.',
      )
    return { ...data, customer: matches.docs[0].id, customerName: matches.docs[0].name }
  }
  return data
}
