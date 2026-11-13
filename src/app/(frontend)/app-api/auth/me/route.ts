import { errorResponse, requireAppUser } from '@/lib/app-auth'

export async function GET() {
  try {
    const user = await requireAppUser()
    return Response.json({
      ok: true,
      user: { id: user.id, email: user.email, name: user.name, role: user.role, shop: user.shop },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
