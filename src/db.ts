export type Tool = 'claude' | 'codex'
export const tokenKinds = ['input', 'cache_read', 'cache_write', 'output'] as const

export function upserts(db: D1Database, table: 'daily' | 'activity' | 'last_seen', rows: (string | number)[][]) {
  const statements: D1PreparedStatement[] = []
  const width = table === 'last_seen' ? 3 : 7
  const limit = Math.floor(100 / width)
  const tuple = '(' + Array(width).fill('?').join(',') + ')'
  const update = table === 'last_seen'
    ? 'received_at = max(received_at, excluded.received_at)'
    : 'value = value + excluded.value'
  for (let i = 0; i < rows.length; i += limit) {
    const chunk = rows.slice(i, i + limit)
    statements.push(db.prepare(
      `INSERT INTO ${table} VALUES ${chunk.map(() => tuple).join(',')} ON CONFLICT DO UPDATE SET ${update}`,
    ).bind(...chunk.flat()))
  }
  return statements
}

export const dayMs = 86_400_000
export const weekSeconds = 7 * dayMs / 1000

export function jst(ms: number) {
  return new Date(ms + 9 * 3_600_000).toISOString()
}

export function isDay(value: string) {
  const ms = Date.parse(value)
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(ms)
    && new Date(ms).toISOString().slice(0, 10) === value
}

export class InvalidRequest extends Error {}

export function nonnegative(value: unknown) {
  if (typeof value === 'string' && /^\d+(\.\d+)?([eE][+-]?\d+)?$/.test(value)) value = Number(value)
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new InvalidRequest('invalid numeric value')
  }
  return value
}

export function label(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 255
    && !/[/\\@\u0000-\u001f\u007f]/.test(value) && value !== '.' && value !== '..'
}
