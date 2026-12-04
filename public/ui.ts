export function byId<T extends HTMLElement = HTMLElement>(id: string) {
  return document.getElementById(id) as T
}

export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}

export async function get<T>(path: string, params: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(path + '?' + new URLSearchParams(params), { signal })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('API request failed')
  }
  return response.json()
}

export const toolName = (tool: string) => ({ claude: 'Claude Code', codex: 'Codex' })[tool] ?? tool
export const number = new Intl.NumberFormat('ja-JP').format
export const money = new Intl.NumberFormat('ja-JP', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 4,
}).format
export const shortDate = (date: string) => date.slice(5, 10).replace('-', '/')

export function seriesColors(keys: string[]) {
  const palette = ['#7856e0', '#157b73', '#c85a30', '#3268b0', '#aa4593', '#897114', '#52642c', '#64577c']
  return new Map([...keys].sort().map((key, index): [string, string] => [
    key, palette[index] ?? `hsl(${Math.round(index * 137.508) % 360} 50% 42%)`,
  ]))
}

export function seriesLabel(label: string, color: string, tag: 'li' | 'span' = 'li') {
  const item = element(tag, '', 'series-name')
  const swatch = element('span', '', 'swatch')
  swatch.style.backgroundColor = color
  swatch.setAttribute('aria-hidden', 'true')
  item.append(swatch, label)
  return item
}
