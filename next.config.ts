import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

// Trust only explicitly configured hosts, including a standalone HTTPS tunnel.
// Next's dev check uses hostname; Server Actions uses host (including a port).
export function configuredPublicOrigins(env: Record<string, string | undefined>) {
  const urls = [env.FIGMA_PUBLIC_URL, env.APP_PUBLIC_URL, env.NEXT_PUBLIC_SITE_URL].flatMap(
    (value) => {
      if (!value) return []
      try {
        const url = new URL(value)
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
          ? [url]
          : []
      } catch {
        return []
      }
    },
  )
  return {
    dev: [...new Set(urls.map((url) => url.hostname))],
    actions: [...new Set(urls.map((url) => url.host))],
  }
}
const publicOrigins = configuredPublicOrigins(process.env)

const nextConfig: NextConfig = {
  distDir: process.env.DUKAAN_TEST_ISOLATION === '1' ? '.next-test' : '.next',
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    root: path.resolve(dirname),
  },
  images: {
    loader: 'custom',
    loaderFile: './figma-image-loader.ts',
  },
  // Standalone delivery must pass TypeScript validation.
  typescript: {
    ignoreBuildErrors: false,
    tsconfigPath:
      process.env.DUKAAN_TEST_ISOLATION === '1' ? 'tsconfig.disposable.json' : 'tsconfig.json',
  },
  // `next dev` serves the Make preview at a per-sandbox cross-origin host. Next
  // blocks its dev resources (`/_next/*`, HMR WebSocket, internal endpoints)
  // unless the origin is listed here, and a blocked HMR socket stalls Turbopack
  // so the Payload `/admin` panel renders blank in the preview iframe.
  // Dev-only - ignored by `next build`.
  //
  allowedDevOrigins: publicOrigins.dev,
  // Prerender source maps add ~100 MB per static build worker
  enablePrerenderSourceMaps: false,
  experimental: {
    agentUpgrade: 'security',
    // Caps static build workers (~250-380 MB each) to lower `next build` peak memory
    cpus: 2,
    // Payload Admin uses Next Server Actions. In the Make preview proxy, the
    // browser origin is the public sandbox host while `x-forwarded-host` points
    // at the local dev server. Use the exact configured public hosts, including
    // the platform-provisioned preview host and standalone tunnel when present.
    serverActions: {
      allowedOrigins: publicOrigins.actions,
    },
  },
  env: {
    NEXT_PUBLIC_SITE_URL:
      process.env.FIGMA_PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
    // NOTE: Do not add FIGMA_OAUTH_CLIENT_SECRET, FIGMA_CONTENT_API_ACCESS_KEY,
    // or any other credential here. Values placed in `env` are inlined into
    // the JavaScript bundle by Next.js at build time and become readable by
    // anyone who can load the app's client assets. Server-side code
    // (payload.config.ts, route handlers, server components) can still read
    // these values from `process.env.*` without declaring them here. Only
    // public, non-secret values that explicitly need to be available in
    // browser code should be added - and those should use the `NEXT_PUBLIC_*`
    // naming convention.
    FIGMA_CONTENT_API_CONTENT_SYSTEM_ID: process.env.FIGMA_CONTENT_API_CONTENT_SYSTEM_ID,
    FIGMA_CONTENT_API_URL: process.env.FIGMA_CONTENT_API_URL,
    FIGMA_OAUTH_CLIENT_ID: process.env.FIGMA_OAUTH_CLIENT_ID,
  },
}

export default nextConfig
