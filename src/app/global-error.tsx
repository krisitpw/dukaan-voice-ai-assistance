'use client'

export default function GlobalError({
  unstable_retry,
}: {
  error: Error & { digest?: string }
  unstable_retry: () => void
}) {
  return (
    <html lang="en">
      <body
        style={{
          alignItems: 'center',
          background: '#f8fbf9',
          color: '#132118',
          display: 'flex',
          fontFamily: 'system-ui, sans-serif',
          justifyContent: 'center',
          margin: 0,
          minHeight: '100vh',
          padding: 24,
        }}
      >
        <main style={{ maxWidth: 420, textAlign: 'center' }}>
          <div
            style={{
              background: '#16a34a',
              borderRadius: 18,
              color: 'white',
              display: 'grid',
              fontSize: 28,
              height: 64,
              margin: '0 auto 20px',
              placeItems: 'center',
              width: 64,
            }}
          >
            D
          </div>
          <title>Dukaan AI — Something went wrong</title>
          <h1 style={{ fontSize: 24 }}>Dukaan AI needs another try</h1>
          <p style={{ color: '#718078', fontSize: 14, lineHeight: 1.6 }}>
            Your local data is safe. Check your connection and retry.
          </p>
          <button
            onClick={() => unstable_retry()}
            style={{
              background: '#16a34a',
              border: 0,
              borderRadius: 12,
              color: 'white',
              fontWeight: 700,
              marginTop: 12,
              padding: '13px 22px',
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  )
}
