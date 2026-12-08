import { applyD1Migrations, env, type D1Migration } from 'cloudflare:test'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import worker, { type Bindings } from '../src/index'

const bindings = {
  ...(env as Bindings),
  ACCESS_SERVICE_CLIENT_ID: 'synthetic-client',
  ACCESS_VIEW_EMAILS: 'viewer@example.invalid',
}
const db = bindings.DB
const issuer = `https://${bindings.ACCESS_TEAM_DOMAIN}`
const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)
const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
let keys: CryptoKeyPair
let otherKeys: CryptoKeyPair
let publicJwk: JsonWebKey
let ingestJwt: string
let viewJwt: string

function base64url(data: Uint8Array) {
  return btoa(String.fromCharCode(...data)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

async function jwt(view = false, overrides: Record<string, unknown> = {}, pair = keys) {
  const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)))
  const header = encode({ alg: 'RS256', typ: 'JWT', kid: 'test-key' })
  const payload = encode({
    iss: issuer,
    aud: [view ? bindings.ACCESS_VIEW_AUD : bindings.ACCESS_INGEST_AUD],
    exp: Math.floor(Date.now() / 1000) + 3600,
    nbf: Math.floor(Date.now() / 1000) - 60,
    ...(view ? { email: bindings.ACCESS_VIEW_EMAILS } : { common_name: bindings.ACCESS_SERVICE_CLIENT_ID }),
    ...overrides,
  })
  const signature = await crypto.subtle.sign(algorithm.name, pair.privateKey, new TextEncoder().encode(`${header}.${payload}`))
  return `${header}.${payload}.${base64url(new Uint8Array(signature))}`
}

beforeAll(async () => {
  const migrations = (env as { TEST_MIGRATIONS: D1Migration[] }).TEST_MIGRATIONS
  await applyD1Migrations(db, migrations)
  keys = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  otherKeys = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  publicJwk = await crypto.subtle.exportKey('jwk', keys.publicKey)
  ingestJwt = await jwt()
  viewJwt = await jwt(true)
})

beforeEach(async () => {
  await db.batch(['activity', 'daily', 'last_seen', 'seen_requests', 'codexbar_captures']
    .map((table) => db.prepare(`DELETE FROM ${table}`)))
  vi.stubGlobal('fetch', async (url: string) => {
    expect(url).toBe(issuer + '/cdn-cgi/access/certs')
    return Response.json({ keys: [{ ...publicJwk, kid: 'test-key', alg: 'RS256' }] })
  })
})
afterEach(() => vi.unstubAllGlobals())

function request(path: string, body?: unknown, options: { machine?: string; token?: string | null; db?: D1Database } = {}) {
  const token = options.token === undefined ? (path.startsWith('/v1') ? ingestJwt : viewJwt) : options.token
  const headers = new Headers({ 'content-type': 'application/json' })
  if (options.machine !== '') headers.set('X-Agent-Usage-Machine', options.machine ?? 'synthetic-test')
  if (token) headers.set('Cf-Access-Jwt-Assertion', token)
  return worker.fetch(new Request('https://worker.invalid' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  }), { ...bindings, DB: options.db ?? db })
}

const send = (body: unknown, options?: Parameters<typeof request>[2]) => request('/v1/metrics', body, options)
const ingest = (body: unknown) => request('/v1/import/codexbar', body)
const attr = (key: string, stringValue: string) => ({ key, value: { stringValue } })
const nano = (ms: number) => String(BigInt(ms) * 1_000_000n)
const timestamp = Date.parse(day + 'T00:01:00+09:00')
const point = {
  timeUnixNano: nano(timestamp),
  startTimeUnixNano: nano(timestamp - 120_000),
  attributes: [attr('model', 'test-model'), attr('session.id', 'test-session')],
}
const metric = (name: string, dataPoints: unknown[], aggregationTemporality = 1, type = 'sum') =>
  ({ name, [type]: { aggregationTemporality, dataPoints } })
const otlp = (metrics: unknown[], attributes = [attr('agent_usage.project', 'test-project')]) =>
  ({ resourceMetrics: [{ resource: { attributes }, scopeMetrics: [{ metrics }] }] })
const claude = (asInt: unknown = '100', timeUnixNano = point.timeUnixNano, temporality = 1) =>
  metric('claude_code.token.usage', [{ ...point, timeUnixNano, asInt, attributes: [...point.attributes, attr('type', 'input')] }], temporality)
const codex = (values = { input: 100, output: 10, total: 110 } as Record<string, number>, model = 'test-model') => ({
  name: 'codex.turn.token_usage',
  histogram: {
    aggregationTemporality: 1,
    dataPoints: Object.entries(values).map(([type, sum]) => ({
      ...point, sum, attributes: [attr('model', model), attr('token_type', type)],
    })),
  },
})
const capture = (tokens = 100, captured_at = 100, models = 1) => ({
  tool: 'claude', captured_at,
  days: [{
    day, outputTokens: 0, cacheReadTokens: 0,
    modelBreakdowns: Array.from({ length: models }, (_, i) => ({ modelName: `model-${i}`, totalTokens: tokens, cost: 0.5 })),
  }],
})
async function rows(table: string) {
  return (await db.prepare(`SELECT * FROM ${table}`).all<Record<string, unknown>>()).results
}
async function empty() {
  for (const table of ['daily', 'activity', 'last_seen', 'seen_requests', 'codexbar_captures']) expect(await rows(table)).toEqual([])
}

describe('OTLP', () => {
  it('writes Claude daily tokens, cost and activity', async () => {
    const result = await send(otlp([
      claude(),
      metric('claude_code.cost.usage', [{ ...point, asDouble: 0.5 }]),
      metric('claude_code.active_time.total', [{ ...point, asDouble: 12, attributes: [...point.attributes, attr('type', 'user')] }]),
    ]))
    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({})
    expect(await rows('daily')).toMatchObject([{ day, kind: 'cost_usd', value: 0.5 }, { day, kind: 'input', value: 100 }])
    expect(await rows('activity')).toMatchObject([
      { bucket: day + 'T00:00', kind: 'active_user_s', value: 12 },
      { kind: 'cost_usd', value: 0.5 },
      { kind: 'tokens', value: 100, project: 'test-project', session_key: 'test-session' },
    ])
    const activity = await request(`/api/activity?from=${day}T00:00&to=${day}T00:05`)
    expect(await activity.json()).toEqual({ activity: await rows('activity') })
  })

  it('normalizes Codex without double-counting reasoning or total and saves reported microdollars', async () => {
    expect((await send(otlp([
      codex({ input: 100, cached_input: 40, cache_write_input: 60, output: 10, reasoning_output: 3, total: 110 }),
      metric('codex.turn.cost_microusd', [{ ...point, asInt: '500000' }]),
    ], [attr('agent_usage.launch_id', 'test-launch')]))).status).toBe(200)
    expect(Object.fromEntries((await rows('daily')).map(({ kind, value }) => [kind, value]))).toEqual({
      input: 0, cache_read: 40, cache_write: 60, output: 10, reasoning: 3, reported_cost_usd: 0.5,
    })
    expect(await rows('activity')).toMatchObject([{ kind: 'tokens', value: 110, session_key: 'test-launch' }])
  })

  it.each([
    ['mismatched total', otlp([codex({ input: 100, output: 10, total: 109 })])],
    ['negative uncached input', otlp([codex({ input: 100, output: 10, total: 110, cache_write_input: 101 })])],
    ['missing Codex series', otlp([codex({ input: 100, output: 10 })])],
    ['negative value', otlp([claude(-1)])],
    ['non-finite value', otlp([claude('1e400')])],
    ['cumulative target', otlp([claude('100', point.timeUnixNano, 2)])],
  ])('rejects %s without writes', async (_, body) => {
    expect((await send(body)).status).toBe(400)
    await empty()
  })

  it('ignores cumulative diagnostics', async () => {
    expect((await send(otlp([metric('diagnostics', [], 2), claude()]))).status).toBe(200)
    expect(await rows('daily')).toMatchObject([{ kind: 'input', value: 100 }])
  })

  it('leaves liveness unchanged for diagnostics alone', async () => {
    await db.prepare('INSERT INTO last_seen VALUES (?,?,?)').bind('synthetic-test', 'claude', 1).run()
    const previous = await rows('last_seen')
    expect((await send(otlp([metric('diagnostics', [], 2)]))).status).toBe(200)
    expect(await rows('last_seen')).toEqual(previous)
  })

  it('accepts missing optional Codex series and clears unknown session and project', async () => {
    expect((await send(otlp([codex()]))).status).toBe(200)
    expect(await rows('activity')).toMatchObject([{ kind: 'tokens', value: 110, project: '', session_key: '' }])
  })

  it('keeps Codex series separate by interval and attributes', async () => {
    const points = codex().histogram.dataPoints
    expect((await send(otlp([metric('codex.turn.token_usage', [
      ...points,
      ...points.map((point) => ({ ...point, attributes: [...point.attributes, attr('session_source', 'other')] })),
      ...points.map((point) => ({ ...point, timeUnixNano: nano(timestamp + 60_000) })),
    ], 1, 'histogram')]))).status).toBe(200)
    expect(await rows('activity')).toMatchObject([{ value: 330 }])
  })

  it('deduplicates sequential and concurrent retries and keeps machines independent', async () => {
    const body = otlp([claude()])
    const responses = await Promise.all([send(body), send(body)])
    expect(responses.map((response) => response.status)).toEqual([200, 200])
    expect((await send(body)).status).toBe(200)
    expect(await rows('daily')).toMatchObject([{ value: 100 }])
    expect((await send(body, { machine: 'synthetic-other' })).status).toBe(200)
    expect(await rows('daily')).toMatchObject([{ value: 100 }, { value: 100 }])
  })

  it('keeps request bodies and headers out of failure logs', async () => {
    const spies = (['warn', 'error', 'info', 'log', 'debug'] as const)
      .map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    const machine = 'synthetic-log-machine'
    const project = 'synthetic-log-project'
    const body = (value: number) => otlp([claude(value)], [attr('agent_usage.project', project)])
    const failedDb = {
      prepare: db.prepare.bind(db),
      batch: async () => { throw new Error('synthetic database failure') },
    } as unknown as D1Database
    try {
      expect((await send(body(-1), { machine })).status).toBe(400)
      expect((await send(body(1), { machine, db: failedDb })).status).toBe(503)
      for (const spy of spies) {
        for (const args of spy.mock.calls) {
          const output = JSON.stringify(args, (_, value) => {
            if (value instanceof Request) return Object.fromEntries(value.headers)
            if (value instanceof Headers) return Object.fromEntries(value)
            if (value instanceof Error) return value.message
            return value
          })
          for (const value of [project, machine, ingestJwt]) expect(output).not.toContain(value)
        }
      }
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  it('returns 503 and rolls back deduplication when the batch fails', async () => {
    const failing = {
      prepare: db.prepare.bind(db),
      batch: (statements: D1PreparedStatement[]) =>
        db.batch([...statements, db.prepare('INSERT INTO seen_requests VALUES (NULL,0)')]),
    } as D1Database
    const body = otlp([claude()])
    expect((await send(body, { db: failing })).status).toBe(503)
    await empty()
    expect((await send(body)).status).toBe(200)
    expect(await rows('daily')).toMatchObject([{ value: 100 }])
  })

  it('uses interval end in JST and ignores datapoints a day into the future', async () => {
    expect((await send(otlp([claude(), claude('7', nano(Date.now() + 86_500_000))]))).status).toBe(200)
    expect(await rows('daily')).toMatchObject([{ day, value: 100 }])
  })

  it('records liveness for zero activity', async () => {
    const body = otlp([claude('0')])
    expect((await send(body)).status).toBe(200)
    expect(await rows('activity')).toEqual([])
    expect(await rows('last_seen')).toMatchObject([{ tool: 'claude', received_at: expect.any(Number) }])
    await db.prepare('UPDATE last_seen SET received_at = 0').run()
    expect((await send(body)).status).toBe(200)
    expect((await rows('last_seen'))[0].received_at).toBeGreaterThan(0)
  })

  it('rejects requests without a machine header', async () => {
    expect((await send(otlp([claude()]), { machine: '' })).status).toBe(400)
    await empty()
  })

  it('discards project paths and sender identity attributes', async () => {
    expect((await send(otlp([claude()], [
      attr('agent_usage.project', '/synthetic/private'),
      attr('user.email', 'synthetic@example.invalid'),
      attr('host.id', 'synthetic-host-id'),
    ]))).status).toBe(200)
    expect(await rows('activity')).toMatchObject([{ project: '' }])
  })
})

describe('captures and summaries', () => {
  it.each([
    ['codex', undefined, 150],
    ['claude', 100, 50],
    ['claude', 200, 0],
  ] as const)('stores %s uncached input with cacheCreationTokens=%s as %i', async (tool, cacheCreationTokens, input) => {
    const entry = capture(500, 100, 2).days[0]
    const result = await ingest({
      tool, captured_at: 100,
      days: [{ ...entry, cacheReadTokens: 800, cacheCreationTokens, outputTokens: 50 }],
    })
    expect(result.status).toBe(200)
    expect(await rows('daily')).toContainEqual(expect.objectContaining({ model: '*', kind: 'input', value: input }))
  })

  it('rejects a negative model total before storing the capture', async () => {
    const body = capture(100, 100, 2)
    body.days[0].modelBreakdowns[0].totalTokens = -1
    expect((await ingest(body)).status).toBe(400)
    await empty()
  })

  it('selects each source by the strict 1% threshold and reselects after late telemetry', async () => {
    const source = async () => {
      const response = await request('/api/summary?range=30d&group=model')
      expect(response.status).toBe(200)
      return (await response.json<{ sources: { source: string }[] }>()).sources[0].source
    }
    expect((await ingest(capture(105))).status).toBe(200)
    expect(await source()).toBe('codexbar')
    expect((await send(otlp([claude()]))).status).toBe(200)
    expect(await source()).toBe('codexbar')
    expect((await ingest(capture(101, 101))).status).toBe(200)
    expect(await source()).toBe('otel')
    expect((await ingest(capture(105, 102))).status).toBe(200)
    expect(await source()).toBe('codexbar')
    expect((await send(otlp([claude('10')]))).status).toBe(200)
    expect(await source()).toBe('otel')
    await db.prepare("DELETE FROM daily WHERE source='codexbar'").run()
    expect(await source()).toBe('otel')
  })

  it('replaces models, reports skipped days, and keeps the newer concurrent capture', async () => {
    const body = capture(100, 100, 2)
    expect((await ingest(body)).status).toBe(200)
    const original = await rows('daily')
    expect((await ingest(body)).status).toBe(200)
    expect(await rows('daily')).toEqual(original)
    const newer = capture(120, 120, 1)
    expect((await ingest(newer)).status).toBe(200)
    expect(await (await ingest(body)).json()).toEqual({ skipped_days: [day] })
    const latest = await rows('daily')
    expect(latest.some((row) => row.model === 'model-1')).toBe(false)
    await Promise.all([ingest(body), ingest(capture(130, 130, 1))])
    expect(await rows('daily')).toMatchObject(latest.map((row) => row.kind === 'input' || row.kind === 'total'
      ? { ...row, value: 130 } : row))
    const response = await request('/api/summary?range=month&group=model')
    expect(await response.json()).toMatchObject({
      period: { input: 130, total: 130, cost_usd: 0.5 },
      totals: [{ key: 'model-0', input: null, total: 130, cost_usd: 0.5 }],
    })
  })

  it('rejects eight capture days without writing any of them', async () => {
    const body = capture()
    body.days = Array.from({ length: 8 }, (_, i) => ({ ...body.days[0], day: `2026-11-0${i + 1}` }))
    expect((await ingest(body)).status).toBe(413)
    await empty()
  })

  it('rejects 41 statements atomically and accepts 40 statements across seven days', async () => {
    const make = (models: number) => ({
      ...capture(),
      days: Array.from({ length: 7 }, (_, i) => ({
        ...capture(10, 100, i === 0 ? models : 17).days[0],
        day: new Date(Date.parse(day) - i * 86_400_000).toISOString().slice(0, 10),
      })),
    })
    expect((await ingest(make(55))).status).toBe(413)
    await empty()
    expect((await ingest(make(48))).status).toBe(200)
    expect(await rows('codexbar_captures')).toHaveLength(7)
    expect(await rows('daily')).toHaveLength(7 * 4 + 2 * (48 + 6 * 17))
  })

  it('prices known Codex models and identifies unpriced tokens', async () => {
    const cost = metric('codex.turn.cost_microusd', [{
      ...point, attributes: [attr('model', 'gpt-6.2-sol')], asInt: '900000',
    }])
    expect((await send(otlp([
      codex({ input: 100, output: 10, total: 110, cached_input: 40, cache_write_input: 10 }, 'gpt-6.2-sol'),
      codex(undefined, 'codex-auto-review'), cost,
    ]))).status).toBe(200)
    const response = await request('/api/summary?range=30d&group=model')
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({
      period: { cost_usd: 0.000229, unpriced_tokens: 110 },
      totals: [
        { key: 'codex-auto-review', cost_usd: null, unpriced_tokens: 110 },
        { key: 'gpt-6.2-sol', cost_usd: 0.000229, cost_sources: ['price_table'], unpriced_tokens: 0 },
      ],
    })
    expect(result).toHaveProperty('days', expect.arrayContaining([expect.objectContaining({ day })]))
    expect(result).toHaveProperty('days.length', 30)
  })
})

describe('Access and maintenance', () => {
  it.each([
    ['missing token', '/v1/metrics', (): null => null],
    ['wrong signature', '/v1/metrics', () => jwt(false, {}, otherKeys)],
    ['wrong issuer', '/v1/metrics', () => jwt(false, { iss: 'https://wrong.invalid' })],
    ['expired token', '/v1/metrics', () => jwt(false, { exp: 1 })],
    ['missing expiration', '/v1/metrics', () => jwt(false, { exp: undefined })],
    ['future token', '/v1/metrics', () => jwt(false, { nbf: Math.floor(Date.now() / 1000) + 60 })],
    ['viewing audience on ingress', '/v1/metrics', () => viewJwt],
    ['ingress audience on viewing', '/api/summary', () => ingestJwt],
    ['wrong service client', '/v1/metrics', () => jwt(false, { common_name: 'other-client' })],
    ['disallowed email', '/api/summary', () => jwt(true, { email: 'other@example.invalid' })],
  ] as const)('rejects %s with 403', async (_, path, token) => {
    expect((await request(path, path.startsWith('/v1') ? otlp([claude()]) : undefined, { token: await token() })).status).toBe(403)
    await empty()
  })

  it('prunes only requests older than seven days', async () => {
    const now = Math.floor(Date.now() / 1000)
    await db.prepare('INSERT INTO seen_requests VALUES (?,?),(?,?)')
      .bind('expired', now - 604801, 'boundary', now - 604800).run()
    await worker.scheduled({ scheduledTime: now * 1000 } as ScheduledController, bindings)
    expect(await rows('seen_requests')).toMatchObject([{ hash: 'boundary' }])
  })
})
