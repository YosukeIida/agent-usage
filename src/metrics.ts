import type { Tool } from './api'
import { dayMs, InvalidRequest, jst, label, nonnegative, tokenKinds, upserts } from './db'

type Attribute = { key: string; value: { stringValue?: string } }
type Point = {
  attributes?: Attribute[]
  startTimeUnixNano?: string
  timeUnixNano: string
  sum?: number | string
  asInt?: number | string
  asDouble?: number | string
}
type Series = { aggregationTemporality: number; dataPoints: Point[] }
type Metric = { name: string; sum?: Series; histogram?: Series }
type Resource = {
  resource?: { attributes?: Attribute[] }
  scopeMetrics?: { metrics?: Metric[] }[]
}
type Group = {
  point: Point
  model: string
  session: string
  project: string
  values: Map<string, number>
}

const claudeKinds = new Map([
  ['input', 'input'], ['output', 'output'], ['cacheRead', 'cache_read'], ['cacheCreation', 'cache_write'],
])
const codexTypes = new Set(['input', 'output', 'total', 'cached_input', 'cache_write_input', 'reasoning_output'])
const activeKinds = new Map([['user', 'active_user_s'], ['cli', 'active_cli_s']])

function list<T>(value: T[] | undefined): T[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry))) {
    throw new InvalidRequest('invalid OTLP list')
  }
  return value
}

function attribute(attributes: Attribute[] | undefined, key: string) {
  return list(attributes).find((attribute) => attribute.key === key)?.value?.stringValue
}

function aggregated(rows: Map<string, number>, key: string[], value: number) {
  const id = JSON.stringify(key)
  rows.set(id, nonnegative((rows.get(id) ?? 0) + value))
}

export async function metrics(db: D1Database, machine: string, request: Request) {
  const body = new Uint8Array(await request.arrayBuffer())
  const prefix = new TextEncoder().encode(machine + '\n')
  const bytes = new Uint8Array(prefix.length + body.length)
  bytes.set(prefix)
  bytes.set(body, prefix.length)
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
    (byte) => byte.toString(16).padStart(2, '0')).join('')
  const now = Date.now()
  const daily = new Map<string, number>()
  const activity = new Map<string, number>()
  const tools = new Set<Tool>()
  let payload: { resourceMetrics?: Resource[] }
  try {
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
  } catch {
    throw new InvalidRequest('invalid JSON')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new InvalidRequest('invalid OTLP envelope')

  function record(point: Point, tool: Tool, model: string, session: string, project: string, kind: string, value: number) {
    if (typeof point.timeUnixNano !== 'string' || !/^\d+$/.test(point.timeUnixNano)) {
      throw new InvalidRequest('invalid datapoint timestamp')
    }
    const end = Number(BigInt(point.timeUnixNano) / 1_000_000n)
    if (end >= now + dayMs) return
    const bucket = jst(Math.floor(end / 300_000) * 300_000).slice(0, 16)
    if (!kind.startsWith('active_')) aggregated(daily, [bucket.slice(0, 10), machine, tool, model, 'otel', kind], value)
    const activityKind = tokenKinds.some((tokenKind) => tokenKind === kind) ? 'tokens' : kind
    if (value > 0 && activityKind !== 'reasoning' && activityKind !== 'reported_cost_usd') {
      aggregated(activity, [bucket, machine, tool, project, session, activityKind], value)
    }
  }

  for (const resource of list(payload.resourceMetrics)) {
    const attributes = resource.resource?.attributes
    const resourceProject = attribute(attributes, 'agent_usage.project')
    const launch = attribute(attributes, 'agent_usage.launch_id')
    for (const scope of list(resource.scopeMetrics)) {
      const groups = new Map<string, Group>()
      for (const metric of list(scope.metrics)) {
        const codexTokens = metric.name === 'codex.turn.token_usage'
        const codexCost = metric.name === 'codex.turn.cost_microusd'
        const claudeTokens = metric.name === 'claude_code.token.usage'
        const claudeCost = metric.name === 'claude_code.cost.usage'
        const activeTime = metric.name === 'claude_code.active_time.total'
        if (!(codexTokens || codexCost || claudeTokens || claudeCost || activeTime)) continue

        const tool = codexTokens || codexCost ? 'codex' : 'claude'
        const series = codexTokens ? metric.histogram : metric.sum
        if (series?.aggregationTemporality !== 1 || !Array.isArray(series.dataPoints)) {
          throw new InvalidRequest('expected delta datapoints')
        }
        tools.add(tool)
        for (const point of list(series.dataPoints)) {
          const model = attribute(point.attributes, 'model') ?? (activeTime ? '*' : undefined)
          if (!label(model)) throw new InvalidRequest('invalid model')
          const sessionCandidate = tool === 'codex' ? launch : attribute(point.attributes, 'session.id')
          const session = label(sessionCandidate) ? sessionCandidate : ''
          const projectCandidate = tool === 'claude'
            ? attribute(point.attributes, 'agent_usage.project') ?? resourceProject : resourceProject
          const project = label(projectCandidate) && (tool === 'claude' || session) ? projectCandidate : ''
          const value = nonnegative(codexTokens ? point.sum : point.asInt ?? point.asDouble)
          if (codexTokens) {
            const type = attribute(point.attributes, 'token_type')
            if (!type || !codexTypes.has(type)) throw new InvalidRequest('unknown Codex token type')
            const other = (point.attributes ?? []).filter(({ key }) => key !== 'token_type')
              .map(({ key, value }) => [key, value])
              .sort(([a], [b]) => String(a).localeCompare(String(b)))
            const key = JSON.stringify([point.startTimeUnixNano, point.timeUnixNano, other])
            const group = groups.get(key) ?? { point, model, session, project, values: new Map() }
            if (group.values.has(type)) throw new InvalidRequest('duplicate Codex token type')
            group.values.set(type, value)
            groups.set(key, group)
            continue
          }
          const type = attribute(point.attributes, 'type') ?? ''
          const kind = claudeTokens ? claudeKinds.get(type)
            : activeTime ? activeKinds.get(type)
              : codexCost ? 'reported_cost_usd' : 'cost_usd'
          if (!kind) throw new InvalidRequest('unknown Claude value type')
          record(point, tool, model, session, project, kind, codexCost ? value / 1_000_000 : value)
        }
      }

      for (const { point, model, session, project, values } of groups.values()) {
        const input = values.get('input')
        const output = values.get('output')
        const total = values.get('total')
        if (input === undefined || output === undefined || total === undefined) {
          throw new InvalidRequest('missing Codex token series')
        }
        if (total !== input + output) throw new InvalidRequest('Codex total differs from input plus output')
        const read = values.get('cached_input') ?? 0
        const write = values.get('cache_write_input') ?? 0
        const uncached = input - read - write
        if (uncached < 0) throw new InvalidRequest('Codex cache counts exceed input')
        for (const [kind, value] of Object.entries({
          input: uncached, output, cache_read: read, cache_write: write, reasoning: values.get('reasoning_output') ?? 0,
        })) {
          record(point, 'codex', model, session, project, kind, value)
        }
      }
    }
  }

  const seconds = Math.floor(now / 1000)
  const decodeRows = (map: Map<string, number>) => Array.from(map, ([key, value]) => [...JSON.parse(key), value])
  const liveness = upserts(db, 'last_seen', Array.from(tools, (tool) => [machine, tool, seconds]))
  const statements = [
    db.prepare('INSERT INTO seen_requests VALUES (?, ?)').bind(hash, seconds),
    ...upserts(db, 'daily', decodeRows(daily)),
    ...upserts(db, 'activity', decodeRows(activity)),
    ...liveness,
  ]
  if (statements.length > 40) return Response.json({ error: 'too many statements' }, { status: 413 })
  try {
    await db.batch(statements)
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('UNIQUE constraint failed: seen_requests.hash')) throw error
    if (liveness.length) await db.batch(liveness)
  }
  return Response.json({})
}
