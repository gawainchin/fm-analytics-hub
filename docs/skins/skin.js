// Run before the stylesheet so a remembered skin is applied on first paint.
// Only the display preference is stored. Never reload a report to recolour it.
(() => {
  const key = 'fm-analytics-hub.skin.v1'
  const choices = ['fm', 'cm', 'pixel', 'annual']
  function show(value) {
    const skin = choices.includes(value) ? value : 'fm'
    document.documentElement.dataset.skin = skin
    document.querySelectorAll('select[data-skin-picker]').forEach(el => { el.value = skin })
  }
  let remembered
  try { remembered = localStorage.getItem(key) } catch { /* session only */ }
  const requested = new URLSearchParams(location.search).get('skin')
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
