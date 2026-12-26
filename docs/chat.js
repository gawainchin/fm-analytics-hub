/* The published page replays verified answers. Only chat_demo.py sets local-mcp. */
(() => {
  'use strict'
  const live = !!document.querySelector('meta[name="local-mcp"]')
  const get = id => document.getElementById(id)
  const log = get('log'), input = get('question'), form = input.form
  const topics = {
    exits: ['Compare halves', 'Did we play out better after half-time?'],
    example: ['Show a failed pass', 'Show me a failed pass from that match.'],
    risk: ['What about danger?', 'How often did those losses lead to danger?'],
    map: ['Vale’s heatmaps', 'Show me Nico Vale’s heatmaps.'],
    vale: ['Vale’s season', 'How has Vale done this season?'],
    form: ['Team form', 'How are Northbridge doing this season?'],
  }
  const next = {
    exits: ['example','risk','map'], example: ['risk','map','exits'], risk: ['map','example','exits'],
    map: ['vale','exits','form'], vale: ['form','map','exits'], form: ['exits','vale','map'],
  }
  let previous, busy = false
  if (live) {
    get('mode').textContent = 'Live MCP'
    get('mode').classList.add('live')
    get('explain').textContent = 'Your local chat client calls the read-only MCP tools. Only the selected question type goes to the server. No AI key needed.'
  }
  function identify(value) {
    const q = value.toLowerCase().replace(/[-–]/g, ' ')
    const exact = Object.keys(topics).find(id => [topics[id][0], topics[id][1]].some(
      prompt => prompt.toLowerCase() === value.toLowerCase()))
    if (exact) return exact
    if (/\b(quinn|arlen|merrin|noor|venn)\b/.test(q)) return
    if (/\b(heat ?maps?|where did (nico )?vale play|vale.s positions?)\b/.test(q) ||
        (previous === 'vale' && /\b(his map|his positions)\b/.test(q))) return 'map'
    if (/\b(danger\w*|threats?|risks?|safer|safe)\b/.test(q)) return 'risk'
    if (/\b(intercept\w*|failed (pass|exit)|turnover|one loss|lost pass)\b/.test(q) ||
        (['exits','risk'].includes(previous) && /\b(example|show (me )?one)\b/.test(q))) return 'example'
    if (/\b(exits?|play(ed|ing)? out|build ?up|compare (the )?halves|passes out|what changed at half time)\b/.test(q)) return 'exits'
    if (/\b(vale|nico)\b/.test(q) || (previous === 'map' && /\b(his|he)\b/.test(q))) {
      if (/\b(season|goals?|score\w*|minutes|form|stats|xg|appearances?)\b/.test(q)) return 'vale'
      return
    }
    if (/\b(team form|northbridge.s (season|form|record)|our (season|form|record)|how are we doing|team record|season form|season overview|how many (games|wins))\b/.test(q)) return 'form'
  }
  function add(parent, tag, text, cls) {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (text) el.textContent = text
    parent.append(el)
    return el
  }
  function suggest(ids, box = get('suggest')) {
    box.replaceChildren()
    for (const id of ids) {
      const btn = add(box, 'button', topics[id][0])
      btn.type = 'button'
      btn.addEventListener('click', () => {
        if (busy) return
        if (box.id === 'all-topics') {
          box.closest('details').open = false
          get('log').focus()
        }
        send(topics[id][1], id)
      })
    }
  }
  function speaker(turn) {
    const label = add(turn,'div',null,'speaker')
    const icon = add(label,'img')
    icon.src = 'mark.svg'; icon.alt = ''; icon.width = icon.height = 21
    label.append('FM Analytics Hub')
  }
  function reset() {
    if (busy) return
    log.replaceChildren()
    previous = null
    input.value = ''
    const welcome = add(log, 'div', null, 'turn')
    speaker(welcome)
    add(welcome, 'p', 'Northbridge came back from 1–0 down to beat Kingswell 2–1. What would you like to check?', 'response')
    suggest(['exits','map','form'])
  }
  function show(turn, reply) {
    add(turn, 'p', reply.text, 'response')
    const calls = add(turn, 'details', null, 'trace')
    const names = [...new Set(reply.trace.map(row => row.tool))]
    add(calls, 'summary', (live ? 'MCP' : 'Recorded MCP') + ' · ' + names.join(' → '))
    add(calls, 'pre', JSON.stringify({pin:reply.pin, calls:reply.trace}, null, 2))
    if (reply.image) {
      const url = live ? 'data:image/png;base64,' + reply.image : 'vale.png'
      const link = add(turn, 'a', null, 'chart')
      link.href = url; link.download = 'nico-vale.png'
      const chart = add(link, 'img')
      chart.alt = 'Download Nico Vale’s two heatmaps. First half on the left, second half on the right.'
      chart.width = 1728; chart.height = 1832
      chart.addEventListener('error', () => { link.replaceWith('Chart unavailable. See the counts below.') })
      chart.src = url
    }
    add(turn, 'p', reply.note, 'note')
  }
  async function send(value, topic) {
    if (busy || !value) return
    busy = true
    input.value = ''
    const turn = add(log,'div',null,'turn')
    add(turn,'p',value,'ask')
    speaker(turn)
    const status = add(turn,'p',live ? 'Checking local tools…' : 'Reading recorded results…','note')
    const controls = document.querySelectorAll('.conversation button')
    controls.forEach(btn => btn.disabled = true)
    const reveal = () => { log.scrollTop = turn.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop - 18 }
    reveal()
    try {
      if (!topic) {
        status.textContent = 'I can only answer the six demo questions. Pick a topic below or see “What can I ask?”'
        suggest(Object.keys(topics))
        return
      }
      let reply
      if (live) {
        const res = await fetch('/ask/' + topic, {method:'POST', signal:AbortSignal.timeout(30000)})
        if (!res.ok) throw Error()
        reply = await res.json()
      } else reply = window.fmReplay[topic]
      if (!reply?.trace) throw Error()
      status.remove()
      show(turn, reply)
      previous = topic
      suggest(next[topic])
    } catch {
      status.textContent = live ? 'Couldn’t reach the local tools. Check the server and try again. Heatmaps also need the Office npm dependencies.' : 'Couldn’t read the demo answers. Reload the page to try again.'
      suggest([topic])
    } finally {
      busy = false
      controls.forEach(btn => btn.disabled = false)
      reveal()
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault()
    const value = input.value.trim()
    send(value, identify(value))
  })
  get('reset').addEventListener('click', reset)
  suggest(Object.keys(topics), get('all-topics'))
  reset()
})()
