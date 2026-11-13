import { getStore } from '@/lib/mysql/store'
import { errorResponse, requireAppUser } from '@/lib/app-auth'
import { getUserShopId } from '@/collections/access'
import { invoicePDF } from '@/lib/invoice-pdf'
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser(),
      { id } = await params,
      store = await getStore()
    const [bill, shop] = await Promise.all([
      store.findByID({ collection: 'bills', id, depth: 1, user, overrideAccess: false }),
      store.findByID({
        collection: 'shops',
        id: getUserShopId(user)!,
        user,
        overrideAccess: false,
        depth: 0,
      }),
    ])
    const bytes = await invoicePDF(bill, shop)
    return new Response(Buffer.from(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${bill.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
