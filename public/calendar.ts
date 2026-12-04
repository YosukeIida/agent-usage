import type { Activity } from '../src/api'
import { bands, currentWeek, dayMs, weekMs, type Band } from './activity'
import { byId, element, get, seriesColors, seriesLabel, shortDate, toolName } from './ui'

const weekdays = ['月', '火', '水', '木', '金', '土', '日']
const iso = (time: number) => new Date(time).toISOString()
const projectName = (project: string) => project || 'プロジェクト不明'

let week = currentWeek()
let request: AbortController | undefined
const status = byId('calendar-status')
const content = byId('calendar-body')
const detail = byId('band-detail')
const current = byId<HTMLButtonElement>('current')
const next = byId<HTMLButtonElement>('next')
let selected: HTMLButtonElement | undefined

function renderDay(start: number, index: number, activity: Band[], colors: Map<string, string>) {
  const date = shortDate(iso(start))
  const row = element('div', '', 'calendar-day')
  const track = element('div', '', 'track')
  const laneEnds: number[] = []
  for (const band of activity) {
    if (band.start >= start + dayMs || band.end <= start) continue
    const from = Math.max(band.start, start)
    const to = Math.min(band.end, start + dayMs)
    let lane = laneEnds.findIndex((end) => end <= from)
    if (lane === -1) lane = laneEnds.length
    laneEnds[lane] = to
    const fromTime = iso(from).slice(11, 16)
    const toTime = to === start + dayMs ? '24:00' : iso(to).slice(11, 16)
    const session = band.session ? `セッション ${band.session}` : 'セッション不明'
    const label = `${date} ${fromTime}〜${toTime} / ${band.machine} / ${toolName(band.tool)} / ${projectName(band.project)} / ${session}`
    const button = element('button', '', 'band')
    button.type = 'button'
    button.title = label
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-pressed', 'false')
    button.style.left = `${(from - start) / dayMs * 100}%`
    button.style.width = `${(to - from) / dayMs * 100}%`
    button.style.top = `${0.32 + lane * 1.4}rem`
    button.style.backgroundColor = colors.get(band.project)!
    button.addEventListener('click', () => {
      selected?.setAttribute('aria-pressed', 'false')
      selected = button
      button.setAttribute('aria-pressed', 'true')
      detail.textContent = label
    })
    track.append(button)
  }
  track.style.height = `${Math.max(1, laneEnds.length) * 1.4 + 0.4}rem`
  row.append(element('h4', `${date}（${weekdays[index]}）`), track)
  return row
}

function renderCalendar(activity: Band[], start: number) {
  const machines = Map.groupBy(activity, (band) => band.machine)
  const projects = [...new Set(activity.map((band) => band.project))].sort()
  const colors = seriesColors(projects)
  byId('projects').replaceChildren(...projects.map((project) => seriesLabel(projectName(project), colors.get(project)!)))
  const container = byId('machines')
  container.replaceChildren()
  for (const [name, entries] of [...machines].sort(([a], [b]) => a.localeCompare(b))) {
    const panel = element('section', '', 'panel')
    const heading = element('div', '', 'panel-heading')
    heading.append(element('h3', name))
    const timeline = element('div', '', 'timeline')
    const hours = element('div', '', 'hours')
    const times = element('div')
    for (const time of ['00:00', '06:00', '12:00', '18:00', '24:00']) times.append(element('span', time))
    hours.append(element('span'), times)
    timeline.append(hours)
    for (let day = 0; day < 7; day++) timeline.append(renderDay(start + day * dayMs, day, entries, colors))
    panel.append(heading, timeline)
    container.append(panel)
  }
}

export async function loadCalendar() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  const start = week
  current.disabled = next.disabled = start >= currentWeek()
  byId('week').textContent = `${iso(start).slice(0, 10)} 〜 ${iso(start + 6 * dayMs).slice(0, 10)}`
  content.hidden = true
  status.textContent = '活動を読み込んでいます…'
  detail.textContent = ''
  selected = undefined
  try {
    const { activity } = await get<{ activity: Activity[] }>('/api/activity', {
      from: iso(start).slice(0, 16), to: iso(start + weekMs).slice(0, 16),
    }, controller.signal)
    if (controller.signal.aborted) return
    const segments = bands(activity)
    renderCalendar(segments, start)
    content.hidden = !segments.length
    status.textContent = segments.length ? '' : 'この週にOTelの活動記録はありません．'
  } catch {
    if (controller.signal.aborted) return
    status.textContent = '活動を取得できませんでした．再読み込みするか，週を選び直してください．'
  }
}

byId('previous').addEventListener('click', () => { week -= weekMs; void loadCalendar() })
current.addEventListener('click', () => { week = currentWeek(); void loadCalendar() })
next.addEventListener('click', () => { week += weekMs; void loadCalendar() })
