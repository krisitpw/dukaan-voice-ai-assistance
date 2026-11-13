import { getStore } from '@/lib/mysql/store'
import { errorResponse, requireAppUser } from '@/lib/app-auth'
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(),
      { id } = await params,
      store = await getStore()
    const customer = await store.findByID({
      collection: 'customers',
      id,
      user,
      overrideAccess: false,
      depth: 0,
    })
    const [bills, payments] = await Promise.all([
      store.find({
        collection: 'bills',
        where: { customer: { equals: id } },
        user,
        overrideAccess: false,
        pagination: false,
        depth: 0,
      }),
      store.find({
        collection: 'payments',
        where: { customer: { equals: id } },
        user,
        overrideAccess: false,
        pagination: false,
        depth: 0,
      }),
    ])
    const openingPayments = payments.docs
      .filter((payment) => !payment.bill)
      .reduce(
        (sum, payment) =>
          sum + (payment.direction === 'refunded' ? -payment.amount : payment.amount),
        0,
      )
    const due =
      Number(customer.openingBalance || 0) +
      bills.docs
        .filter((bill) => bill.paymentStatus !== 'cancelled')
        .reduce((sum, bill) => sum + Number(bill.balanceDue || 0), 0) -
      openingPayments
    return Response.json(
      {
        ok: true,
        customer,
        bills: bills.docs,
        payments: payments.docs,
        balance: Math.round(due * 10000) / 10000,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
