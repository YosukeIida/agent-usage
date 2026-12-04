export type Tool = 'claude' | 'codex'

export type Group = 'machine' | 'tool' | 'model'
export type Usage = {
  input: number | null
  cache_read: number | null
  cache_write: number | null
  output: number | null
  reasoning: number | null
  total: number
  cost_usd: number | null
  unpriced_tokens: number
  cost_sources: string[]
}

export type Summary = {
  start: string
  end: string
  group: Group
  period: Usage
  days: (Usage & { day: string })[]
  totals: (Usage & { key: string })[]
  daily_groups: (Usage & { day: string; key: string })[]
  sources: { day: string; machine: string; tool: Tool; source: 'otel' | 'codexbar' }[]
  last_seen: { machine: string; tool: Tool; received_at: number }[]
}

export type Activity = {
  bucket: string
  machine: string
  tool: Tool
  project: string
  session_key: string
  kind: string
  value: number
}
