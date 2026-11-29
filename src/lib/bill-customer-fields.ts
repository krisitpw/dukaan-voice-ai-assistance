import { schemas } from './mysql/schema'
import { z } from 'zod'

export const billCustomerDetails = schemas.customers.omit({ whatsappOptIn: true }).extend({
  phone: schemas.customers.shape.phone.pipe(
    z.string().regex(/^\+[1-9]\d{6,14}$/, 'Enter a valid customer mobile number.'),
  ),
})
export const billDraftSchema = schemas.bills.omit({ invoiceNumber: true }).extend({
  customerDetails: billCustomerDetails.nullish(),
})
