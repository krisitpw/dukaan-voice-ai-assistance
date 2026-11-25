import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredPublicOrigins } from '../next.config'

test('standalone public URLs allow only the configured tunnel host', () => {
  const origins = configuredPublicOrigins({
    APP_PUBLIC_URL: 'https://shop.ngrok-free.dev',
    NEXT_PUBLIC_SITE_URL: 'https://shop.ngrok-free.dev',
  })
  assert.deepEqual(origins.dev, ['shop.ngrok-free.dev'])
  assert.deepEqual(origins.actions, ['shop.ngrok-free.dev'])
  assert(!origins.dev.includes('*.ngrok-free.dev'))
})
test('Figma preview remains supported and dev hostname differs from action host with a port', () => {
  const origins = configuredPublicOrigins({
    FIGMA_PUBLIC_URL: 'https://preview.figma.site:8443',
    NEXT_PUBLIC_SITE_URL: 'http://localhost:3000',
  })
  assert.deepEqual(origins.dev, ['preview.figma.site', 'localhost'])
  assert.deepEqual(origins.actions, ['preview.figma.site:8443', 'localhost:3000'])
})
test('malformed, non-HTTP and credential-bearing public URLs cannot add origins', () => {
  assert.deepEqual(
    configuredPublicOrigins({
      APP_PUBLIC_URL: 'bad URL',
      FIGMA_PUBLIC_URL: 'ftp://files.example',
      NEXT_PUBLIC_SITE_URL: 'https://user:password@shop.example',
    }),
    { dev: [], actions: [] },
  )
})
