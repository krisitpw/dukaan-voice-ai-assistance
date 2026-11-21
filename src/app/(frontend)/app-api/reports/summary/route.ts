import { getStore } from '@/lib/mysql/store'
import { ApiError, errorResponse, requireAppUser } from '@/lib/app-auth'
import { requireFeature } from '@/lib/subscriptions'
import { getUserShopId } from '@/collections/access'
import { periodRange, indiaDay, csvCell } from '@/lib/shop-utils'
export async function GET(request: Request) {
  try {
    const user = await requireAppUser()
    await requireFeature(getUserShopId(user)!, 'reportsEnabled')
    const url = new URL(request.url),
      defaults = periodRange('Day'),
      from = url.searchParams.get('from') || defaults.from,
      to = url.searchParams.get('to') || defaults.to
    if (
      !Number.isFinite(Date.parse(from)) ||
      !Number.isFinite(Date.parse(to)) ||
      Date.parse(from) > Date.parse(to) ||
      Date.parse(to) - Date.parse(from) > 366 * 86400000
    )
      throw new ApiError(422, 'INVALID_RANGE', 'Choose a valid range of up to 366 days.')
    if (url.searchParams.get('format') !== 'csv')
      return Response.json(
        { ok: true, ...(await (await getStore()).reportSummary(user, from, to)) },
        { headers: { 'Cache-Control': 'private, no-store' } },
      )
    const store = await getStore(),
      [billResult, expenseResult] = await Promise.all([
        store.find({
          collection: 'bills',
          where: {
            and: [
              { createdAt: { greater_than_equal: from } },
              { createdAt: { less_than_equal: to } },
            ],
          },
          user,
          overrideAccess: false,
          pagination: false,
          depth: 0,
        }),
        store.find({
          collection: 'expenses',
          where: {
            and: [
              { expenseDate: { greater_than_equal: from } },
              { expenseDate: { less_than_equal: to } },
            ],
          },
          user,
          overrideAccess: false,
          pagination: false,
          depth: 0,
        }),
      ])
    const bills = billResult.docs.filter((bill) => bill.paymentStatus !== 'cancelled'),
      expenses = expenseResult.docs
    const sales = bills.reduce((sum, bill) => sum + Number(bill.total || 0), 0),
      expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0),
      dues = bills.reduce((sum, bill) => sum + Number(bill.balanceDue || 0), 0)
    if (url.searchParams.get('format') === 'csv') {
      const rows: unknown[][] = [
        ['Type', 'Date', 'Reference', 'Description', 'Amount', 'Balance due', 'Status'],
        ...bills.map((bill) => [
          'Sale',
          bill.createdAt,
          bill.invoiceNumber,
          bill.customerName || 'Walk-in',
          bill.total,
          bill.balanceDue,
          bill.paymentStatus,
        ]),
        ...expenses.map((expense) => [
          'Expense',
          expense.expenseDate,
          expense.id,
          expense.description,
          expense.amount,
          '',
          expense.category,
        ]),
      ]
      return new Response('\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n'), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="dukaan-report.csv"',
          'Cache-Control': 'private, no-store',
        },
      })
    }
    const daily = new Map<string, { date: string; sales: number; expenses: number }>()
    for (
      let day = Date.parse(indiaDay(from) + 'T00:00:00Z');
      day <= Date.parse(indiaDay(to) + 'T00:00:00Z');
      day += 86400000
    ) {
      const key = new Date(day).toISOString().slice(0, 10)
      daily.set(key, { date: key, sales: 0, expenses: 0 })
    }
    for (const bill of bills) {
      const bucket = daily.get(indiaDay(bill.createdAt))
      if (bucket) bucket.sales += Number(bill.total || 0)
    }
    for (const expense of expenses) {
      const bucket = daily.get(indiaDay(expense.expenseDate))
      if (bucket) bucket.expenses += expense.amount
    }
    return Response.json(
      {
        ok: true,
        range: { from, to },
        sales,
        expenses: expenseTotal,
        grossProfit: sales - expenseTotal,
        dues,
        billCount: bills.length,
        averageBill: bills.length ? sales / bills.length : 0,
        daily: [...daily.values()],
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    )
  } catch (error) {
    return errorResponse(error)
  }
}
