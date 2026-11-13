import test from 'node:test'
import assert from 'node:assert/strict'
import { authenticationRequest } from '../src/lib/auth-request'
const form = {
  name: 'Shop owner',
  shopName: 'My shop',
  phone: '+919000000001',
  email: 'owner@example.invalid',
  password: 'test password with spaces ',
}

test('sign-in drops registration fields and stale phone verification tokens', () => {
  const request = authenticationRequest('login', form, 'previous-registration-token')
  assert.equal(request.path, '/app-api/auth/login')
  assert.deepEqual(Object.keys(request.body).sort(), ['email', 'password'])
  assert.equal(request.body.password, form.password)
})
test('registration retains its required fields and optional verified phone token', () => {
  const request = authenticationRequest('register', form, 'verified-token')
  assert.equal(request.path, '/app-api/auth/register')
  assert.deepEqual(request.body, { ...form, idToken: 'verified-token' })
  assert(!('idToken' in authenticationRequest('register', form).body))
})
