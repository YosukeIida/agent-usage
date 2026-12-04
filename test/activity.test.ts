import { describe, expect, it } from 'vitest'
import { bands, currentWeek } from '../public/activity'
import type { Activity } from '../src/api'

const bucket = (time: string, overrides: Partial<Activity> = {}): Activity => ({
  bucket: '2026-12-05T' + time,
  machine: 'studio',
  tool: 'codex',
  project: 'agent-usage',
  session_key: 'launch-1',
  kind: 'tokens',
  value: 1,
  ...overrides,
})

describe('calendar activity', () => {
  it('starts the JST week at Monday midnight, including across the UTC date boundary', () => {
    expect(currentWeek(Date.parse('2026-12-06T14:59:59Z'))).toBe(Date.parse('2026-11-30'))
    expect(currentWeek(Date.parse('2026-12-06T15:00:00Z'))).toBe(Date.parse('2026-12-07'))
  })

  it('deduplicates activity in the same slot and splits at 15 empty minutes', () => {
    const rows = [bucket('10:35'), bucket('10:15'), bucket('10:00'), bucket('10:00'), bucket('10:30', { value: 0 })]
    expect(bands(rows).map(({ start, end }) => [start, end])).toEqual([
      [Date.parse('2026-12-05T10:00Z'), Date.parse('2026-12-05T10:20Z')],
      [Date.parse('2026-12-05T10:35Z'), Date.parse('2026-12-05T10:40Z')],
    ])
  })

  it('keeps separate sessions and combines unknown Codex launches per machine', () => {
    const rows = [
      bucket('10:00'), bucket('10:00', { session_key: 'launch-2' }),
      bucket('10:00', { session_key: 'launch-1', tool: 'claude' }),
      bucket('10:00', { session_key: '', project: 'a' }),
      bucket('10:00', { session_key: '', project: 'b' }),
      bucket('10:00', { session_key: '', machine: 'air' }),
    ]
    expect(bands(rows).map(({ machine, tool, session, project }) => [machine, tool, session, project])).toEqual([
      ['studio', 'codex', 'launch-1', 'agent-usage'],
      ['studio', 'codex', 'launch-2', 'agent-usage'],
      ['studio', 'claude', 'launch-1', 'agent-usage'],
      ['studio', 'codex', '', ''],
      ['air', 'codex', '', ''],
    ])
  })
})
