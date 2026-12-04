import { randomUUID } from 'node:crypto'

const nonce = process.argv[2] ?? randomUUID()
if (!/^[a-zA-Z0-9_-]{1,80}$/.test(nonce)) {
  process.stderr.write('Usage: node scripts/synthetic-codex.mjs [synthetic-id]\n')
  process.exit(1)
}

const end = BigInt(Date.now()) * 1_000_000n
const interval = {
  startTimeUnixNano: String(end - 1_000_000_000n),
  timeUnixNano: String(end),
}
const attribute = (key, stringValue) => ({ key, value: { stringValue } })
const bounds = Array.from({ length: 31 }, (_, i) => i * 2)
const buckets = ['1', ...Array(31).fill('0')]
const histogram = { count: '1', bucketCounts: buckets, explicitBounds: bounds }
const bucketCounts = (sum) => {
  const index = bounds.findIndex((bound) => bound >= sum)
  return buckets.map((_, i) => i === (index < 0 ? bounds.length : index) ? '1' : '0')
}
const diagnosticPoint = (i) => ({
  ...interval,
  ...histogram,
  sum: 0,
  attributes: [attribute('diagnostic.variant', String(i))],
})
const metrics = Array.from({ length: 72 }, (_, i) => ({
  name: `codex.synthetic.diagnostic_${i}`,
  histogram: { aggregationTemporality: 1, dataPoints: Array.from({ length: 37 }, (_, i) => diagnosticPoint(i)) },
}))
metrics.push({
  name: 'codex.turn.token_usage',
  histogram: {
    aggregationTemporality: 1,
    dataPoints: Object.entries({
      input: 100, cached_input: 40, cache_write_input: 10, output: 20, reasoning_output: 5, total: 120,
    }).map(([type, sum]) => ({
      ...interval,
      ...histogram,
      bucketCounts: bucketCounts(sum),
      sum,
      attributes: [attribute('model', 'synthetic-model'), attribute('token_type', type)],
    })),
  },
}, {
  name: 'codex.turn.cost_microusd',
  sum: { aggregationTemporality: 1, isMonotonic: true, dataPoints: [{
    ...interval, asInt: '123', attributes: [attribute('model', 'synthetic-model')],
  }] },
})

const padding = attribute('synthetic.padding', '')
const body = { resourceMetrics: [{
  resource: { attributes: [attribute('synthetic.request_id', nonce), padding] },
  scopeMetrics: [{ scope: { name: 'codex-synthetic' }, metrics }],
}] }
const size = Buffer.byteLength(JSON.stringify(body))
if (size > 1_600_000) throw new Error('Synthetic body exceeds target size')
padding.value.stringValue = 'x'.repeat(1_600_000 - size)
process.stdout.write(JSON.stringify(body))
