import { errorResponse, ApiError } from '@/lib/app-auth'
export async function POST() {
  return errorResponse(
    new ApiError(
      403,
      'PLATFORM_ONLY',
      'Provider configuration and connection tests are managed in the Superadmin portal.',
    ),
  )
}
