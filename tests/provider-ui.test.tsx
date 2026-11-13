import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import ProviderEditor, { initialProviderSelection } from '../src/components/ProviderEditor'
import type { ProviderIntegration } from '../src/lib/provider-catalog'

test('Deepgram setup renders password entry and repairs incompatible model in the form', () => {
  const integration = {
    id: 'existing',
    provider: 'deepgram',
    capability: 'stt',
    model: 'gpt-4o-mini',
    enabled: true,
    isDefault: true,
    createdAt: '',
    updatedAt: '',
  } as ProviderIntegration
  const selected = initialProviderSelection(integration)
  assert.equal(selected.capability, 'stt')
  assert.equal(selected.model, 'nova-3')
  const markup = renderToStaticMarkup(
    <ProviderEditor integration={integration} onSaved={async () => {}} />,
  )
  assert.match(markup, /type="password"/)
  assert.match(markup, /API key/)
  assert.match(markup, /value="nova-3"/)
  assert.doesNotMatch(markup, /value="gpt-4o-mini"/)
  assert.match(markup, /Leave a field blank to keep/)
  assert.match(markup, /Save provider/)
  assert.doesNotMatch(markup, /option value="llm"/)
})
