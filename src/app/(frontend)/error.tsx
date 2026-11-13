'use client'

export default function AppError({
  unstable_retry,
}: {
  error: Error & { digest?: string }
  unstable_retry: () => void
}) {
  return (
    <main className="app-error">
      <div>D</div>
      <h1>We couldn’t load your shop</h1>
      <p>Your offline data remains safe. Retry when your connection is available.</p>
      <button onClick={() => unstable_retry()}>Try again</button>
    </main>
  )
}
