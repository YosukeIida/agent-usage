import { InvalidRequest, isDay, label, nonnegative } from './db'

type Capture = {
  tool: 'claude' | 'codex'
  captured_at: number
  days: {
    day: string
    outputTokens: number
    cacheReadTokens: number
    cacheCreationTokens?: number
    modelBreakdowns: { modelName: string; totalTokens: number; cost: number }[]
  }[]
}

export async function importCapture(db: D1Database, machine: string, capture: Capture) {
  if (!capture || (capture.tool !== 'claude' && capture.tool !== 'codex')
    || !Number.isSafeInteger(capture.captured_at) || capture.captured_at < 0 || !Array.isArray(capture.days)) {
    throw new InvalidRequest('invalid capture')
  }
  if (capture.days.length > 7) return Response.json({ error: 'too many days' }, { status: 413 })

  const statements: D1PreparedStatement[] = []
  const captureIndices = new Map<string, number>()
  for (const entry of capture.days) {
    if (!entry || typeof entry.day !== 'string' || !isDay(entry.day)
      || captureIndices.has(entry.day) || !Array.isArray(entry.modelBreakdowns)) {
      throw new InvalidRequest('invalid capture day')
    }
    const keys = [entry.day, machine, capture.tool]
    const at = capture.captured_at
    const current = 'NOT EXISTS (SELECT 1 FROM codexbar_captures WHERE day=? AND machine=? AND tool=? AND captured_at>?)'
    const cacheRead = nonnegative(entry.cacheReadTokens)
    const cacheWrite = nonnegative(entry.cacheCreationTokens ?? 0)
    const output = nonnegative(entry.outputTokens)
    const values = [['*', 'cache_read', cacheRead], ['*', 'cache_write', cacheWrite], ['*', 'output', output]]
    const models = new Set<string>()
    let totalTokens = 0
    for (const model of entry.modelBreakdowns) {
      if (!model || !label(model.modelName) || model.modelName === '*' || models.has(model.modelName)) {
        throw new InvalidRequest('invalid capture model')
      }
      models.add(model.modelName)
      const modelTotal = nonnegative(model.totalTokens)
      totalTokens += modelTotal
      values.push([model.modelName, 'total', modelTotal],
        [model.modelName, 'cost_usd', nonnegative(model.cost)])
    }
    const input = Math.max(0, nonnegative(totalTokens) - cacheRead - cacheWrite - output)
    values.push(['*', 'input', input])

    statements.push(db.prepare(`DELETE FROM daily WHERE day=? AND machine=? AND tool=? AND source='codexbar' AND ${current}`)
      .bind(...keys, ...keys, at))
    for (let i = 0; i < values.length; i += 14) {
      const rows = values.slice(i, i + 14)
      const tuples = rows.map(() => '(?,?,?,\'codexbar\',?,?,?)').join(',')
      statements.push(db.prepare(`INSERT INTO daily(day,machine,tool,source,model,kind,value)
        SELECT * FROM (VALUES ${tuples}) WHERE ${current}`)
        .bind(...rows.flatMap((row) => [...keys, ...row]), ...keys, at))
    }
    captureIndices.set(entry.day, statements.length)
    statements.push(db.prepare(`INSERT INTO codexbar_captures VALUES (?, ?, ?, ?)
      ON CONFLICT(day,machine,tool) DO UPDATE SET captured_at=excluded.captured_at
      WHERE codexbar_captures.captured_at<=excluded.captured_at RETURNING day`).bind(...keys, at))
  }

  if (statements.length > 40) return Response.json({ error: 'too many statements' }, { status: 413 })
  const results = statements.length ? await db.batch(statements) : []
  const skipped_days = [...captureIndices].filter(([, index]) => results[index].results.length === 0).map(([day]) => day)
  return Response.json({ skipped_days })
}
