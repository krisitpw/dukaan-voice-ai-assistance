import { ApiError, errorResponse, requireAppUser } from '@/lib/app-auth'
import { assertSameOrigin } from '@/lib/voice/http'

// Older clients used standalone Murf audio here. Live Agora now owns all speech.
export async function POST(request: Request) {
  try {
    assertSameOrigin(request)
    await requireAppUser()
    throw new ApiError(
      410,
      'AGORA_PIPELINE_REQUIRED',
      'Use the connected Agora agent for voice receipts. The saved result remains available in the application.',
    )
  } catch (error) {
    return errorResponse(error)
  }
}
