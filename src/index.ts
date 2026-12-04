import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { jwk } from 'hono/jwk'
import type { JWTPayload } from 'hono/utils/jwt/types'
import { dayMs, InvalidRequest, label } from './db'
import { importCapture } from './import'
import { metrics } from './metrics'
import { activity, summary } from './read'

export type Bindings = {
  DB: D1Database
  ACCESS_TEAM_DOMAIN: string
  ACCESS_VIEW_AUD: string
  ACCESS_INGEST_AUD: string
  ACCESS_SERVICE_CLIENT_ID: string
  ACCESS_VIEW_EMAILS: string
}
type Env = { Bindings: Bindings; Variables: { jwtPayload: JWTPayload } }

function access(ingest: boolean) {
  return createMiddleware<Env>(async (c, next) => {
    const token = c.req.header('Cf-Access-Jwt-Assertion')
    const issuer = `https://${c.env.ACCESS_TEAM_DOMAIN}`
    const aud = ingest ? c.env.ACCESS_INGEST_AUD : c.env.ACCESS_VIEW_AUD
    if (!token || !aud || !c.env.ACCESS_TEAM_DOMAIN) return c.body(null, 403)
    const verifier = jwk({
      alg: ['RS256'],
      headerName: 'Cf-Access-Jwt-Assertion',
      jwks_uri: issuer + '/cdn-cgi/access/certs',
      verification: { aud, iss: issuer, exp: true, nbf: true },
    })
    const request = c.req.raw
    // Hono の Bearer 形式に合わせる際に受信 body を複製しないよう、検証用 Request を使う。
    c.req.raw = new Request(request.url, { headers: { 'Cf-Access-Jwt-Assertion': 'Bearer ' + token } })
    try {
      await verifier(c, async () => {})
    } catch {
      return c.body(null, 403)
    } finally {
      c.req.raw = request
    }
    const claims = c.get('jwtPayload')
    if (typeof claims.exp !== 'number' || !Number.isFinite(claims.exp)
      || (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || !Number.isFinite(claims.nbf)))) {
      return c.body(null, 403)
    }
    const permitted = ingest
      ? Boolean(c.env.ACCESS_SERVICE_CLIENT_ID) && claims.common_name === c.env.ACCESS_SERVICE_CLIENT_ID
      : typeof claims.email === 'string' && claims.email.length > 0
        && (c.env.ACCESS_VIEW_EMAILS ?? '').split(',').map((email) => email.trim()).includes(claims.email)
    if (!permitted) return c.body(null, 403)
    await next()
  })
}

const app = new Hono<Env>()
app.use('/v1/*', access(true))
app.use('/api/*', access(false))
app.post('/v1/metrics', (c) => {
  const machine = c.req.header('X-Agent-Usage-Machine')
  if (!label(machine)) throw new InvalidRequest('machine header required')
  return metrics(c.env.DB, machine, c.req.raw)
})
app.post('/v1/import/codexbar', async (c) => {
  const machine = c.req.header('X-Agent-Usage-Machine')
  if (!label(machine)) throw new InvalidRequest('machine header required')
  return importCapture(c.env.DB, machine, await c.req.json())
})
app.get('/api/summary', async (c) => c.json(await summary(c.env.DB, c.req.query('range') ?? 'month', c.req.query('group') ?? 'machine')))
app.get('/api/activity', async (c) => c.json(await activity(c.env.DB, c.req.query('from') ?? '', c.req.query('to') ?? '')))
app.onError((error, c) => {
  if (error instanceof InvalidRequest || error instanceof SyntaxError) {
    const reason = error instanceof InvalidRequest ? error.message : 'invalid JSON'
    console.warn(reason)
    return c.json({ error: reason }, 400)
  }
  console.error('request processing failed')
  return c.json({ error: 'request processing failed' }, 503)
})

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Bindings) {
    await env.DB.prepare('DELETE FROM seen_requests WHERE received_at < ?')
      .bind(Math.floor((controller.scheduledTime - 7 * dayMs) / 1000)).run()
  },
}
