import { dayMs, InvalidRequest, isDay, jst, tokenKinds, type Tool } from './db'
import priceTable from './prices.json'

type Prices = Record<string, Record<(typeof tokenKinds)[number], number>>
type Daily = {
  day: string
  machine: string
  tool: Tool
  model: string
  source: 'otel' | 'codexbar'
  kind: string
  value: number
}
type Usage = ReturnType<typeof emptyUsage>

function emptyUsage() {
  return {
    input: 0 as number | null, cache_read: 0 as number | null,
    cache_write: 0 as number | null, output: 0 as number | null,
    reasoning: 0 as number | null, total: 0, cost_usd: null as number | null,
    unpriced_tokens: 0, cost_sources: [] as string[],
  }
}

function add(to: Usage, from: Usage) {
  for (const kind of [...tokenKinds, 'reasoning'] as const) {
    to[kind] = to[kind] === null || from[kind] === null ? null : to[kind] + from[kind]
  }
  to.total += from.total
  if (from.cost_usd !== null) to.cost_usd = (to.cost_usd ?? 0) + from.cost_usd
  to.unpriced_tokens += from.unpriced_tokens
  to.cost_sources = [...new Set([...to.cost_sources, ...from.cost_sources])]
}

function aggregate(map: Map<string, Usage>, key: string, usage: Usage) {
  const total = map.get(key) ?? emptyUsage()
  add(total, usage)
  map.set(key, total)
}

export async function summary(db: D1Database, range: string, group: string, prices: Prices = priceTable) {
  if (range !== 'month' && range !== '30d' && range !== '90d') throw new InvalidRequest('invalid range')
  if (group !== 'machine' && group !== 'tool' && group !== 'model') throw new InvalidRequest('invalid group')
  const now = Date.now()
  const end = jst(now).slice(0, 10)
  const start = range === 'month' ? end.slice(0, 7) + '-01'
    : jst(now - (range === '30d' ? 29 : 89) * dayMs).slice(0, 10)
  const { results } = await db.prepare(`
    WITH period AS (SELECT * FROM daily WHERE day BETWEEN ? AND ?),
    totals AS (
      SELECT day, machine, tool, source,
        SUM(CASE WHEN kind IN ('input','cache_read','cache_write','output') THEN value ELSE 0 END) AS tokens
      FROM period GROUP BY day, machine, tool, source
    ), choices AS (
      SELECT day, machine, tool,
        CASE WHEN MAX(CASE WHEN source='codexbar' THEN tokens END) IS NOT NULL
          AND (MAX(CASE WHEN source='otel' THEN tokens END) IS NULL OR
            MAX(CASE WHEN source='codexbar' THEN tokens END)*100.0 >
            MAX(CASE WHEN source='otel' THEN tokens END)*101.0)
          THEN 'codexbar' ELSE 'otel' END AS source
      FROM totals GROUP BY day, machine, tool
    )
    SELECT period.* FROM period JOIN choices USING(day,machine,tool,source)
    ORDER BY day,machine,tool,model,kind
  `).bind(start, end).all<Daily>()
  const lastSeen = await db.prepare('SELECT * FROM last_seen ORDER BY machine,tool').all()
  const modelRows = new Map<string, { row: Daily; values: Map<string, number> }>()
  const sources = new Map<string, Pick<Daily, 'day' | 'machine' | 'tool' | 'source'>>()
  for (const row of results) {
    const { day, machine, tool, model, source, kind, value } = row
    sources.set(JSON.stringify([day, machine, tool]), { day, machine, tool, source })
    if (kind === 'reported_cost_usd') continue
    const key = JSON.stringify([day, machine, tool, model])
    const entry = modelRows.get(key) ?? { row, values: new Map() }
    entry.values.set(kind, value)
    modelRows.set(key, entry)
  }

  const days = new Map<string, Usage>()
  for (let time = Date.parse(start); time <= Date.parse(end); time += dayMs) {
    days.set(new Date(time).toISOString().slice(0, 10), emptyUsage())
  }
  const totals = new Map<string, Usage>()
  const dailyGroups = new Map<string, Usage>()
  const period = emptyUsage()
  for (const { row, values } of modelRows.values()) {
    const { day, source, tool, model } = row
    const usage = emptyUsage()
    for (const kind of tokenKinds) usage[kind] = values.get(kind) ?? 0
    usage.reasoning = values.get('reasoning') ?? 0
    usage.total = tokenKinds.reduce((sum, kind) => sum + (usage[kind] ?? 0), 0)
    const codexbarModel = source === 'codexbar' && model !== '*'
    const codexbarDetail = source === 'codexbar' && model === '*'
    if (codexbarModel) {
      for (const kind of [...tokenKinds, 'reasoning'] as const) usage[kind] = null
      usage.total = values.get('total') ?? 0
      usage.cost_usd = values.get('cost_usd') ?? null
      usage.cost_sources = ['codexbar']
    } else if (source === 'otel' && tool === 'codex') {
      const price = Object.hasOwn(prices, model) ? prices[model] : undefined
      if (price) {
        usage.cost_usd = tokenKinds.reduce((sum, kind) => sum + price[kind] * (usage[kind] ?? 0), 0) / 1_000_000
        usage.cost_sources = ['price_table']
      } else {
        usage.unpriced_tokens = usage.total
      }
    } else if (source === 'otel' && values.has('cost_usd')) {
      usage.cost_usd = values.get('cost_usd') ?? null
      usage.cost_sources = ['claude_reported']
    }

    const overall = codexbarModel ? { ...emptyUsage(), cost_usd: usage.cost_usd, cost_sources: usage.cost_sources } : usage
    add(period, overall)
    aggregate(days, day, overall)
    const grouped = group === 'model' ? usage : overall
    if (group !== 'model' || !codexbarDetail) {
      aggregate(totals, row[group], grouped)
      aggregate(dailyGroups, JSON.stringify([day, row[group]]), grouped)
    }
  }

  return {
    start, end, group, period,
    days: [...days].map(([day, usage]) => ({ day, ...usage })),
    totals: [...totals].map(([key, usage]) => ({ key, ...usage })),
    daily_groups: [...dailyGroups].map(([id, usage]) => {
      const [day, key] = JSON.parse(id) as [string, string]
      return { day, key, ...usage }
    }),
    sources: [...sources.values()],
    last_seen: lastSeen.results,
  }
}

function isBucket(value: string) {
  return /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) && isDay(value.slice(0, 10))
}

export async function activity(db: D1Database, from: string, to: string) {
  if (!isBucket(from) || !isBucket(to) || from >= to) throw new InvalidRequest('invalid activity interval')
  const { results } = await db.prepare('SELECT * FROM activity WHERE bucket >= ? AND bucket < ? ORDER BY bucket,machine,tool,project,session_key,kind')
    .bind(from, to).all()
  return { activity: results }
}
