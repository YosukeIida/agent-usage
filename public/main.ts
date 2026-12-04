import { loadCalendar } from './calendar'
import { loadSummary } from './summary'
import { byId } from './ui'

function showView() {
  const view = location.hash === '#calendar' ? 'calendar' : 'usage'
  byId('usage').hidden = view !== 'usage'
  byId('calendar').hidden = view !== 'calendar'
  document.querySelectorAll<HTMLAnchorElement>('[data-view]').forEach((link) => {
    if (link.dataset.view === view) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  })
  if (view === 'calendar') void loadCalendar()
  else void loadSummary()
}

window.addEventListener('hashchange', showView)
showView()
