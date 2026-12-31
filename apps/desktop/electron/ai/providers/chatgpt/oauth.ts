import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import type { Profile, Tokens } from './credentials'
import { applicationName } from '../../../projects/profileMode.ts'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const tokenEndpoint = `${issuer}/api/accounts/oauth/token`
const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))
const scope = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'
const random = () => randomBytes(32).toString('base64url')
const clientIdValid = (value: string) => /^oaiapp_[A-Za-z0-9_-]{1,240}$/.test(value)
export class OAuthError extends Error { readonly code: string; constructor(code: string, message: string) { super(message); this.code = code } }
export const planEnabled = (tokens?: Tokens) => !!tokens?.scopes.includes('chatgpt.tokens.use.direct') && !!tokens.access && !!tokens.refresh
export function authorizationUrl(hostId: string, clientId: string | undefined, redirectUri: string, state: string, nonce: string, verifier: string, previous?: Profile) {
  const params = new URLSearchParams({ client_id: clientId ?? 'dynamic_agent_client', ext_agent_host_id: hostId,
    response_type: 'code', redirect_uri: redirectUri, scope, resource, state, nonce, code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url') })
  if (!clientId) params.set('agent_name_hint', applicationName)
  else if (previous?.tokens?.idToken) params.set('id_token_hint', previous.tokens.idToken)
  if (previous?.tokens && !planEnabled(previous.tokens)) params.set('prompt', 'consent')
  return `${issuer}/api/accounts/authorize?${params}`
}
async function tokenRequest(params: URLSearchParams, signal?: AbortSignal) {
  const response = await fetch(tokenEndpoint, { method: 'POST', redirect: 'error', body: params, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30_000)]) : AbortSignal.timeout(30_000) })
  const body = await response.json().catch(() => null) as Record<string, unknown> | null
  if (!response.ok) throw new OAuthError(typeof body?.error === 'string' ? body.error : 'token_request_failed', `ChatGPT authorization could not complete (HTTP ${response.status}).`)
  if (!body) throw new Error('ChatGPT returned an invalid token response.')
  return body
}
function parseTokens(body: Record<string, unknown>, previous?: Tokens): Tokens {
  const scopes = typeof body.scope === 'string' ? body.scope.split(/\s+/).filter(Boolean) : previous?.scopes ?? []
  const direct = scopes.includes('chatgpt.tokens.use.direct')
  if (direct && (typeof body.access_token !== 'string' || typeof body.refresh_token !== 'string' || typeof body.expires_in !== 'number' || body.expires_in <= 0 || String(body.token_type).toLowerCase() !== 'bearer')) throw new Error('ChatGPT plan access did not return renewable credentials.')
  const earliest = typeof body.earliest_refresh_at === 'number' ? body.earliest_refresh_at * 1000 : typeof body.earliest_refresh_at === 'string' ? Date.parse(body.earliest_refresh_at) : 0
  return { access: typeof body.access_token === 'string' ? body.access_token : '', refresh: typeof body.refresh_token === 'string' ? body.refresh_token : '', idToken: typeof body.id_token === 'string' ? body.id_token : previous?.idToken,
    expiresAt: Date.now() + (typeof body.expires_in === 'number' ? body.expires_in * 1000 : 0), earliestRefreshAt: Number.isFinite(earliest) ? earliest : 0, scopes }
}
export async function authorize(hostId: string, previous: Profile | undefined, open: (url: string) => Promise<void>, onRegistration: (clientId: string) => Promise<void>, signal: AbortSignal) {
  const state = random(), nonce = random(), verifier = random()
  let finish!: (result: { code: string; clientId: string }) => void, fail!: (error: Error) => void
  const callback = new Promise<{ code: string; clientId: string }>((resolve, reject) => { finish = resolve; fail = reject })
  // Attach a handler before opening the browser; callback timeout/error can occur while opening it.
  void callback.catch(() => undefined)
  let consumed = false
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.setHeader('Cache-Control', 'no-store')
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (req.method !== 'GET' || url.pathname !== '/auth/callback' || url.searchParams.get('state') !== state || consumed) { res.statusCode = 400; res.end('Invalid authorization callback.'); return }
    consumed = true
    const code = url.searchParams.get('code'), issued = url.searchParams.get('client_id'), clientId = issued ?? previous?.clientId
    if (url.searchParams.has('error') || !code || !clientId || !clientIdValid(clientId) || (previous?.clientId && previous.clientId !== clientId)) {
      res.statusCode = 400; res.end('Authorization did not complete. Return to TideCode.'); fail(new Error('ChatGPT sign-in was declined or returned an invalid callback.')); return
    }
    res.end('Authorization received. Return to ' + applicationName + '.'); finish({ code, clientId })
  })
  const abort = () => fail(new Error('ChatGPT sign-in was cancelled.'))
  const timer = setTimeout(() => fail(new Error('ChatGPT sign-in timed out.')), 5 * 60_000)
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('Could not start the sign-in callback.')
    const redirectUri = `http://127.0.0.1:${address.port}/auth/callback`
    await open(authorizationUrl(hostId, previous?.clientId, redirectUri, state, nonce, verifier, previous))
    const { code, clientId } = await callback
    await onRegistration(clientId)
    const body = await tokenRequest(new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirectUri, resource }), signal)
    const tokens = parseTokens(body)
    if (!tokens.idToken) throw new Error('ChatGPT did not return a verifiable identity.')
    const { payload } = await jwtVerify(tokens.idToken, jwks, { issuer, audience: clientId, requiredClaims: ['exp', 'sub', 'nonce'] })
    if (payload.nonce !== nonce || typeof payload.sub !== 'string' || (previous?.subject && payload.sub !== previous.subject)) throw new Error('ChatGPT identity verification failed.')
    return { clientId, subject: payload.sub, email: payload.email_verified === true && typeof payload.email === 'string' ? payload.email : undefined, tokens }
  } finally { clearTimeout(timer); signal.removeEventListener('abort', abort); server.closeAllConnections(); server.close() }
}
export async function refresh(profile: Profile): Promise<Tokens> {
  if (!profile.tokens?.refresh) throw new Error('Sign in again to renew ChatGPT access.')
  return parseTokens(await tokenRequest(new URLSearchParams({ grant_type: 'refresh_token', client_id: profile.clientId, refresh_token: profile.tokens.refresh, resource })), profile.tokens)
}
export async function revoke(profile: Profile) {
  if (!profile.tokens?.refresh) return
  const metadata = await fetch(`${issuer}/.well-known/openid-configuration`, { redirect: 'error', signal: AbortSignal.timeout(10_000) }).then(r => r.json())
  const url = new URL(metadata.revocation_endpoint)
  if (url.origin !== issuer || url.username || url.password) throw new Error('Invalid revocation endpoint.')
  const response = await fetch(url, { method: 'POST', redirect: 'error', body: new URLSearchParams({ token: profile.tokens.refresh, token_type_hint: 'refresh_token', client_id: profile.clientId }), signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error('Could not confirm remote disconnection.')
}
