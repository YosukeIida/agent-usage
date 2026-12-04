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
const bounds = Array.from({ length: 513 }, (_, i) => i + 128)

function histogramPoint(sum, attributes, bucketSize) {
  const explicitBounds = bounds.slice(0, bucketSize - 1)
  const index = explicitBounds.findIndex((bound) => bound >= sum)
  const bucket = index < 0 ? bucketSize - 1 : index
  return {
    ...interval, count: '1', sum, explicitBounds, attributes,
    bucketCounts: Array.from({ length: bucketSize }, (_, i) => i === bucket ? '1' : '0'),
  }
}

const diagnosticPoint = (i, bucketSize = 514) =>
  histogramPoint(i, [attribute('diagnostic.variant', String(i))], bucketSize)
const diagnostics = Array.from({ length: 46 }, (_, i) => ({
  name: `codex.synthetic.histogram_${i}`,
  histogram: { aggregationTemporality: 1, dataPoints: Array.from({ length: i < 9 ? 6 : 5 }, (_, j) => diagnosticPoint(j)) },
}))
const sums = Array.from({ length: 26 }, (_, i) => ({
  name: `codex.synthetic.sum_${i}`,
  sum: { aggregationTemporality: 1, isMonotonic: true, dataPoints: [{
    ...interval, asInt: String(i), attributes: [attribute('diagnostic.variant', 'sum')],
  }] },
}))
const model = attribute('model', 'synthetic-model')
const metrics = [...diagnostics, ...sums, {
  name: 'codex.turn.token_usage',
  histogram: {
    aggregationTemporality: 1,
    dataPoints: Object.entries({
      input: 100, cached_input: 40, cache_write_input: 10, output: 20, reasoning_output: 5, total: 120,
    }).map(([type, sum]) => histogramPoint(sum, [model, attribute('token_type', type)], 32)),
  },
}, {
  name: 'codex.turn.cost_microusd',
  sum: { aggregationTemporality: 1, isMonotonic: true, dataPoints: [{
    ...interval, asInt: '123', attributes: [model],
  }] },
}]

const padding = attribute('synthetic.padding', '')
const body = { resourceMetrics: [{
  resource: { attributes: [attribute('synthetic.request_id', nonce), padding] },
  scopeMetrics: [{ scope: { name: 'codex-synthetic' }, metrics }],
}] }
const target = 1_600_000
let remaining = target - Buffer.byteLength(JSON.stringify(body))
for (let i = 0; remaining > 256; i++) {
  const points = diagnostics[i % diagnostics.length].histogram.dataPoints
  const point = diagnosticPoint(points.length)
  const pointSize = Buffer.byteLength(JSON.stringify(point)) + 1
  if (remaining >= pointSize) {
    points.push(point)
    remaining -= pointSize
    continue
  }
  const buckets = Math.max(1, Math.floor((remaining - 256) / 8))
  const final = diagnosticPoint(points.length, buckets)
  const finalSize = Buffer.byteLength(JSON.stringify(final)) + 1
  if (finalSize <= remaining) {
    points.push(final)
    remaining -= finalSize
  }
  break
}
if (remaining < 0 || remaining > 256) throw new Error('Unable to reach the target with histogram datapoints')
padding.value.stringValue = 'x'.repeat(remaining)
process.stdout.write(JSON.stringify(body))
