import { schemas } from './mysql/schema'

export const billCustomerDetails = schemas.customers.omit({ whatsappOptIn: true })
export const billDraftSchema = schemas.bills.omit({ invoiceNumber: true }).extend({
  customerDetails: billCustomerDetails.nullish(),
})
