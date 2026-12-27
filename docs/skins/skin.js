// Apply the preference before first paint. A shared link previews a skin without
// overriding the browser's saved choice. Only the display preference is stored.
(() => {
  const key = 'fm-analytics-hub.skin.v1'
  const choices = ['fm', 'cm', 'pixel', 'floodlights']
  // Keep working links, stored choices and storage events from earlier releases.
  const canonical = value => value === 'annual' ? 'floodlights' : value
  function show(value) {
    const name = canonical(value)
    const skin = choices.includes(name) ? name : 'fm'
    document.documentElement.dataset.skin = skin
    document.querySelectorAll('select[data-skin-picker]').forEach(el => { el.value = skin })
  }
  let remembered
  try {
    remembered = localStorage.getItem(key)
    if (remembered === 'annual') localStorage.setItem(key, canonical(remembered))
  } catch { /* Read-only or unavailable storage still allows session switching. */ }
  const requested = canonical(new URLSearchParams(location.search).get('skin'))
  show(choices.includes(requested) ? requested : remembered)
  document.addEventListener('DOMContentLoaded', () => show(document.documentElement.dataset.skin))
  document.addEventListener('change', ({target}) => {
    if (!target.matches?.('select[data-skin-picker]')) return
    show(target.value)
    const url = new URL(location.href)
    if (url.searchParams.has('skin') && url.protocol.startsWith('http')) {
      url.searchParams.delete('skin')
      history.replaceState(history.state, '', url)
    }
    try { localStorage.setItem(key, target.value) } catch { /* keep the in-memory choice */ }
  })
  addEventListener('storage', e => {
    if (e.key === key || e.key === null) show(e.newValue)
  })
})()
