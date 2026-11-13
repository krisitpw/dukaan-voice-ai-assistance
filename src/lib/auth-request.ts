export type AuthForm = {
  name: string
  shopName: string
  phone: string
  email: string
  password: string
}

/** Keep sign-in independent of registration fields and previously verified phone tokens. */
export function authenticationRequest(mode: 'login' | 'register', form: AuthForm, idToken = '') {
  if (mode === 'login')
    return { path: '/app-api/auth/login', body: { email: form.email, password: form.password } }
  return {
    path: '/app-api/auth/register',
    body: {
      name: form.name,
      shopName: form.shopName,
      phone: form.phone,
      email: form.email,
      password: form.password,
      ...(idToken ? { idToken } : {}),
    },
  }
}
