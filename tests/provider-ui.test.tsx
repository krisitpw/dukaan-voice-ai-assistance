import test from 'node:test'
import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import ProviderEditor, { initialProviderSelection } from '../src/components/ProviderEditor'
import ProviderDelete from '../src/components/ProviderDelete'
import type { ProviderIntegration } from '../src/lib/provider-catalog'

test('each provider entry has a capability-specific delete action without exposing credentials', () => {
  const markup = renderToStaticMarkup(
    <ProviderDelete
      integration={
        {
          id: 'duplicate',
          provider: 'sarvam',
          capability: 'tts',
          model: 'bulbul:v3',
          enabled: false,
          isDefault: false,
        } as ProviderIntegration
      }
      onDeleted={async () => {}}
    />,
  )
  assert.match(markup, /Delete integration/)
  assert.match(markup, /Delete sarvam TTS/)
  assert.doesNotMatch(markup, /Confirm delete/)
})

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

test('Agora recovery opens the correct provider without an existing integration and explains saved credential precedence', () => {
  assert.equal(initialProviderSelection(null, 'agora').provider, 'agora')
  assert.equal(initialProviderSelection(null, 'agora').capability, 'transport')
  const markup = renderToStaticMarkup(
    <ProviderEditor defaultProvider="agora" onSaved={async () => {}} />,
  )
  assert.match(markup, /Repair Agora authentication/)
  assert.match(markup, /Saved values take precedence/)
  assert.match(markup, /temporary RTC token is not an App Certificate/)
  assert.match(markup, /Test Agora account/)
  assert.match(markup, /REST customer ID/)
  assert.match(markup, /https:\/\/console.agora.io/)
})

test('Murf setup keeps its API key masked and exposes the Hindi TTS controls', () => {
  assert.equal(initialProviderSelection().provider, 'murf')
  const selected = initialProviderSelection(null, 'murf')
  assert.equal(selected.provider, 'murf')
  assert.equal(selected.capability, 'tts')
  assert.equal(selected.model, 'FALCON')
  const markup = renderToStaticMarkup(
    <ProviderEditor defaultProvider="murf" onSaved={async () => {}} />,
  )
  assert.match(markup, /Murf AI credentials/)
  assert.match(markup, /type="password"/)
  assert.match(markup, /FALCON \(Falcon 2\.1 streaming\)/)
  assert.match(markup, /Murf Hindi voice/)
  assert.match(markup, /Namrita/)
  assert.match(markup, /hi-IN/)
  assert.match(markup, /WebSocket endpoint/)
  assert.match(markup, /Speech rate/)
  assert.match(markup, /Pitch/)
  assert.match(markup, /Sample rate/)
})
