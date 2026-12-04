import type { Activity } from '../src/api'

export const dayMs = 86_400_000
const minute = 60_000
const slot = 5 * minute
export const weekMs = 7 * dayMs

export type Band = { start: number; end: number; machine: string; tool: string; project: string; session: string }

export function currentWeek(now = Date.now()) {
  const date = new Date(now + 9 * 60 * minute)
  date.setUTCHours(0, 0, 0, 0)
  return +date - (date.getUTCDay() + 6) % 7 * dayMs
}

export function bands(rows: Activity[]) {
  const sessions = new Map<string, { band: Band; times: Set<number> }>()
  for (const row of rows) {
    if (row.value <= 0) continue
    const project = row.tool === 'codex' && !row.session_key ? '' : row.project
    const key = JSON.stringify([row.machine, row.tool, row.session_key, project])
    const entry = sessions.get(key) ?? {
      band: { start: 0, end: 0, machine: row.machine, tool: row.tool, session: row.session_key, project },
      times: new Set<number>(),
    }
    entry.times.add(Date.parse(row.bucket + 'Z'))
    sessions.set(key, entry)
  }
  const result: Band[] = []
  for (const { band, times } of sessions.values()) {
    let active: Band | undefined
    for (const start of [...times].sort((a, b) => a - b)) {
      if (!active || start - active.end >= 15 * minute) {
        active = { ...band, start, end: start + slot }
        result.push(active)
      } else {
        active.end = start + slot
      }
    }
  }
  return result.sort((a, b) => a.start - b.start)
}
