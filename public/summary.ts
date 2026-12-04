import type { Summary, Usage } from '../src/api'
import { dayMs } from './activity'
import { byId, element, get, money, number, seriesColors, seriesLabel, shortDate, toolName } from './ui'

type Measure = 'cost_usd' | 'output' | 'total'
type ChartInstance = {
  destroy(): void
  ctx: CanvasRenderingContext2D
  chartArea: { bottom: number }
  scales: { x: { getPixelForValue(index: number): number } }
}
type Tooltip = { dataset: { label: string }; parsed: { y: number | null } }
declare global {
  interface Window {
    Chart?: new (canvas: HTMLCanvasElement, config: object) => ChartInstance
  }
}

const groupNames = { machine: '機体', tool: 'ツール', model: 'モデル' }
const costSources: Record<string, string> = {
  claude_reported: 'Claude Codeの報告値', price_table: 'OpenAIの価格表', codexbar: 'codexbarの値',
}
const columns = [
  ['cost_usd', '費用（USD）'], ['output', '出力'], ['total', '全トークン'], ['input', '入力'],
  ['cache_read', 'キャッシュ読込'], ['cache_write', 'キャッシュ書込'],
] as const
const range = byId<HTMLSelectElement>('range')
const group = byId<HTMLSelectElement>('group')
const measure = byId<HTMLSelectElement>('measure')
const panel = byId('summary')
const status = byId('summary-status')
const canvas = byId<HTMLCanvasElement>('chart')
const receiptTime = new Intl.DateTimeFormat('ja-JP', {
  timeZone: 'Asia/Tokyo', dateStyle: 'medium', timeStyle: 'short',
})
let request: AbortController | undefined
let data: Summary | undefined
let chart: ChartInstance | undefined

function groupLabel(key: string, axis: Summary['group']) {
  return axis === 'tool' ? toolName(key) : key
}

function renderChart(result: Summary) {
  chart?.destroy()
  chart = undefined
  const chartStatus = byId('chart-status')
  const legend = byId('chart-legend')
  legend.replaceChildren()
  canvas.hidden = !window.Chart || !result.totals.length
  if (!window.Chart || !result.totals.length) {
    chartStatus.textContent = result.totals.length
      ? 'グラフを読み込めませんでした．集計値は下の表で確認できます．'
      : 'この期間に利用量の記録はありません．'
    return
  }

  const metric = measure.value as Measure
  const format = metric === 'cost_usd' ? money : number
  const dates = result.days.map(({ day }) => day)
  const marked = new Set(result.sources.filter((row) => row.source === 'codexbar').map((row) => row.day))
  const values = new Map(result.daily_groups.map((row) => [JSON.stringify([row.day, row.key]), row[metric]]))
  const colors = seriesColors(result.totals.map(({ key }) => key))
  const datasets = result.totals.map(({ key }) => {
    const label = groupLabel(key, result.group)
    const color = colors.get(key)!
    legend.append(seriesLabel(label, color))
    return {
      label, backgroundColor: color, maxBarThickness: 32,
      data: dates.map((day) => values.get(JSON.stringify([day, key])) ?? null),
    }
  })
  chartStatus.textContent = metric === 'output' && result.group === 'model' && marked.size
    ? 'codexbarを採用したモデル別の出力は内訳なしのため，棒グラフに含めていません．'
    : metric === 'cost_usd' && result.period.unpriced_tokens > 0
      ? '価格を確認できた分の費用を表示しています．' : ''
  canvas.setAttribute('aria-label', `${measure.selectedOptions[0].textContent}の日別積み上げ棒グラフ`)
  chart = new window.Chart(canvas, {
    type: 'bar',
    data: { labels: dates, datasets },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      font: { family: getComputedStyle(document.body).fontFamily },
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: {
          stacked: true, grid: { display: false },
          ticks: { maxRotation: 0, maxTicksLimit: 12, callback: (index: number) => shortDate(dates[index]) },
        },
        y: {
          stacked: true, beginAtZero: true, grid: { color: '#eaeaea' },
          ticks: {
            maxTicksLimit: 6,
            callback: (value: number) => metric === 'cost_usd' ? money(value)
              : new Intl.NumberFormat('ja-JP', { notation: 'compact' }).format(value),
          },
        },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ({ dataset, parsed }: Tooltip) => parsed.y === null ? '' : `${dataset.label}  ${format(parsed.y)}`,
            afterTitle: (items: { label: string }[]) => marked.has(items[0]?.label) ? 'codexbar採用あり' : '',
          },
        },
      },
    },
    plugins: [{
      id: 'codexbar-days',
      afterDraw({ ctx, chartArea, scales }: ChartInstance) {
        ctx.save()
        ctx.fillStyle = '#1f2023'
        dates.forEach((day, index) => {
          if (!marked.has(day)) return
          ctx.beginPath()
          ctx.arc(scales.x.getPixelForValue(index), chartArea.bottom + 3, 1.8, 0, 2 * Math.PI)
          ctx.fill()
        })
        ctx.restore()
      },
    }],
  })
}

function renderTotals(result: Summary) {
  const body = document.querySelector<HTMLTableSectionElement>('#totals tbody')!
  const colors = seriesColors(result.totals.map(({ key }) => key))
  byId('group-title').textContent = groupNames[result.group]
  body.replaceChildren()
  function appendRow(label: string, usage: Usage, color?: string) {
    const row = element('tr', '', color ? '' : 'period-total')
    const heading = element('th')
    heading.scope = 'row'
    heading.append(color ? seriesLabel(label, color, 'span') : label)
    row.append(heading)
    for (const [key, column] of columns) {
      const value = usage[key]
      const cell = element('td')
      cell.dataset.label = column
      if (key === 'cost_usd') {
        if (value !== null) cell.textContent = money(value)
        if (usage.unpriced_tokens > 0) {
          cell.append(element('span', value === null ? '価格未登録' : '価格未登録分を除く', 'cell-note'))
        } else if (value === null) cell.textContent = '—'
      } else {
        cell.textContent = value === null ? '内訳なし' : number(value)
      }
      row.append(cell)
    }
    body.append(row)
  }
  appendRow('全体', result.period)
  const rows = [...result.totals].sort((a, b) => (b.cost_usd ?? 0) - (a.cost_usd ?? 0) || b.total - a.total)
  for (const row of rows) appendRow(groupLabel(row.key, result.group), row, colors.get(row.key))

  const sources = result.period.cost_sources.map((source) => costSources[source] ?? source)
  const sourceNote = sources.length ? ` この期間の算出元は${sources.join('，')}です．` : ''
  const unpriced = result.period.unpriced_tokens
  const priceNote = unpriced > 0 ? ` 価格未登録の${number(unpriced)}トークンは費用の合計から除いています．` : ''
  byId('cost-note').textContent = '費用はAPI料金を基準にした推計です．実際の請求額とは異なります．' + sourceNote + priceNote
}

function renderSources(result: Summary) {
  const dates = new Map<string, string[]>()
  for (const { day, machine, tool, source } of result.sources) {
    if (source !== 'codexbar') continue
    const labels = dates.get(day) ?? []
    labels.push(`${machine} / ${toolName(tool)}`)
    dates.set(day, labels)
  }
  byId('codexbar-days').hidden = !dates.size
  byId('codexbar-label').textContent = `● codexbarを採用した日（${dates.size}日）`
  byId('codexbar-list').replaceChildren(...[...dates].reverse().map(([day, labels]) =>
    element('li', `${shortDate(day)}　${labels.join('，')}`)))
}

function renderReceipts(result: Summary) {
  const now = Date.now()
  const rows = result.last_seen.map(({ machine, tool, received_at }) => {
    const row = element('li')
    const ms = received_at * 1000
    const timestamp = element('span', receiptTime.format(ms))
    if (now - ms >= dayMs) timestamp.append(element('strong', '24時間以上未受信'))
    row.append(element('span', `${machine} / ${toolName(tool)}`), timestamp)
    return row
  })
  byId('receipts').replaceChildren(...(rows.length ? rows : [element('li', 'OTelの受信記録がありません．')]))
}

export async function loadSummary() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  panel.hidden = true
  byId('period').textContent = ''
  status.textContent = '利用量を読み込んでいます…'
  try {
    const result = await get<Summary>('/api/summary', { range: range.value, group: group.value }, controller.signal)
    if (controller.signal.aborted) return
    data = result
    byId('period').textContent = `${result.start} 〜 ${result.end}（日本時間）`
    renderTotals(result)
    renderSources(result)
    renderReceipts(result)
    panel.hidden = false
    renderChart(result)
    status.textContent = ''
  } catch {
    if (controller.signal.aborted) return
    status.textContent = '利用量を取得できませんでした．再読み込みするか，期間を選び直してください．'
  }
}

range.addEventListener('change', loadSummary)
group.addEventListener('change', loadSummary)
measure.addEventListener('change', () => { if (data) renderChart(data) })
