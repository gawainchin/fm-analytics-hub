/* Exercise the public report locally or against a deployed /fm-analytics-hub/ URL. */
const { chromium } = require('../office/node_modules/playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

async function check(browser, url, width) {
  const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: 'reduce'})
  const errors = []
  const base = new URL('.', url).href
  await page.route('**/*', route => {
    const req = route.request()
    if (req.method() !== 'GET' || !req.url().startsWith(base)) {
      errors.push(req.method()+' '+req.url())
      return route.abort()
    }
    return route.continue()
  })
  page.on('pageerror', e => errors.push(e.message))
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status()+' '+r.url()) })
  page.setDefaultTimeout(8000)
  const click = name => page.getByRole('button', {name, exact: true}).click()
  async function fits(){
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  await page.goto(url)
  assert.match(await page.title(), /^FM Analytics Hub/)
  assert.equal(await page.locator('.brand').textContent(), 'FM Analytics Hub')
  assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://gawainchin.github.io/fm-analytics-hub/')
  assert.equal(await page.locator('.source').getAttribute('href'), 'https://github.com/gawainchin/fm-analytics-hub')
  assert.match(await page.locator('#commands').textContent(), /gawainchin\/fm-analytics-hub\.git\ncd fm-analytics-hub/)
  await page.locator('.pitch canvas').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await fits()
  assert.match(await page.locator('.demo-note').innerText(), /own saves or replays/)
  assert.match(await page.locator('.intro').innerText(), /shots doubled from three to six/)
  assert.ok(await page.locator('figcaption strong').first().evaluate(el =>
    el.getBoundingClientRect().bottom <= innerHeight))
  await page.getByRole('link', {name:'Trace both goals'}).click()
  await page.locator('#goals[aria-pressed=true]').waitFor()
  assert.match(await page.locator('#plots').innerText(), /78:23/)
  await page.getByRole('link', {name:'Compare heatmaps'}).click()
  await page.locator('#heatmaps[aria-pressed=true]').waitFor()
  await page.locator('.watch[href="#video"]').click()
  assert.equal(new URL(page.url()).hash, '#video')
  assert.ok(await page.locator('#video').evaluate(el =>
    !!(el.compareDocumentPosition(document.querySelector('#mcp-video')) & Node.DOCUMENT_POSITION_FOLLOWING)))
  await page.evaluate(() => location.hash = 'mcp-video')
  assert.equal(new URL(page.url()).hash, '#mcp-video')
  assert.ok(await page.locator('#mcp-video video').evaluate(el =>
    el.controls && !el.autoplay && el.preload === 'none' && el.playsInline &&
    el.src === document.querySelector('#mcp-video a[download]').href))
  await page.locator('#mcp-video summary').press('Enter')
  assert.ok(await page.locator('#mcp-video details p').isVisible())
  await page.locator('#mcp-video summary').press('Enter')
  await page.evaluate(() => location.hash = 'video')
  assert.equal(new URL(page.url()).hash, '#video')
  const video = page.locator('#video video')
  assert.ok(await video.evaluate(async el => {
    const cover = new Image()
    cover.src = el.poster
    await cover.decode()
    return el.paused && !el.autoplay && el.controls && el.playsInline && el.preload === 'none' &&
      el.src === document.querySelector('#video a[download]').href && cover.naturalWidth === 1280 &&
      el.getBoundingClientRect().right <= innerWidth + 1
  }))
  await page.locator('#video summary').press('Enter')
  assert.ok(await page.locator('#video details p').first().isVisible())
  await page.locator('#video summary').press('Enter')
  await page.locator('#match').scrollIntoViewIfNeeded()
  const header = await page.locator('.mast a:visible').evaluateAll(links => links.map(link => {
    const {left, right, height} = link.getBoundingClientRect()
    return {left, right, height, width: link.clientWidth, content: link.scrollWidth}
  }))
  assert.ok(header.every((link, i) => link.height <= 36 && link.content <= link.width + 1 &&
    (i === 0 || link.left - header[i - 1].right >= 8)), 'Keep the name and navigation legible on one line')
  assert.equal(await page.locator('canvas').count(), 2)
  assert.deepEqual(await page.locator('figcaption strong').allTextContents(), ['5% in the box','31% in the box'])
  assert.ok(await page.evaluate(() => Array.from(document.querySelectorAll('canvas')).every(c => {
    const data = c.getContext('2d').getImageData(0,0,c.width,c.height).data
    return data.some((n,i) => i%4===0 && n>235)
  })))
  await page.locator('#player').selectOption({label:'Ellis Quinn'})
  assert.match(await page.locator('#verdict').innerText(), /17 passes/)
  await page.locator('#player').selectOption({label:'Joel Arlen'})
  assert.match(await page.locator('#verdict').innerText(), /57/)
  await click('Front three')
  assert.equal(await page.locator('.pitch.half canvas').count(), 2)
  assert.match(await page.locator('#pairs').innerText(), /9\/61/)
  assert.match(await page.locator('#pairs').innerText(), /18\.8 m/)
  await fits()
  await click('Build-up')
  assert.match(await page.locator('#plots').innerText(), /16 of 26 completed/)
  assert.match(await page.locator('#plots').innerText(), /23 of 26 completed/)
  await fits()
  await click('Goals')
  await page.locator('#step').focus()
  await page.keyboard.press('Home')
  assert.equal(await page.locator('#progress').innerText(), '1 of 5')
  assert.match(await page.locator('#plots').innerText(), /Ivo Serrin/)
  await page.keyboard.press('End')
  assert.deepEqual(await page.locator('figcaption strong').allTextContents(), ['Nico Vale','Nico Vale'])
  assert.match(await page.locator('#plots').innerText(), /78:23/)
  await page.locator('#method summary').press('Enter')
  assert.ok(await page.locator('#method-copy').isVisible())
  await fits()
  await click('Heatmaps')
  assert.equal(await page.locator('#player').inputValue(), '2')
  await page.locator('.office-preview img').scrollIntoViewIfNeeded()
  await page.locator('.office-preview img').evaluate(image => image.decode())
  await click('Command line')
  assert.match(await page.locator('#commands').innerText(),/fm31\.ask query/)
  await click('MCP')
  assert.match(await page.locator('#commands').innerText(),/chat_demo\.py/)
  await click('Office')
  assert.match(await page.locator('#commands').innerText(),/office_server\.py/)
  // Do not touch the developer's system clipboard. Also cover a denied clipboard.
  await page.evaluate(deny => Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async value => {
      if (deny) throw new Error('Blocked for the fallback test')
      window.testCopy = value
    }}
  }) && true, width === 320)
  await click('Copy commands')
  await page.locator('#copy-status:not(:empty)').waitFor()
  const copied = await page.evaluate(() => window.testCopy || getSelection().toString())
  assert.equal(copied, await page.locator('#commands').textContent())
  assert.equal(await page.evaluate(() => Array.from(document.links).every(a => !a.hash || a.origin!==location.origin || document.querySelector(a.hash))), true)
  await fits()
  for (const id of ['goals','build-up','front-three','heatmaps']) {
    await page.goto(url.split('#')[0] + '#' + id)
    await page.reload()
    await page.locator('#' + id + '[aria-pressed=true]').waitFor()
    await page.locator('#plots figure').first().waitFor()
    await fits()
  }
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Report passed at '+width+'px')
}

async function main(){
  const url = process.argv[2] || pathToFileURL(path.resolve(__dirname,'../docs/index.html')).href
  const browser = await chromium.launch()
  try {
    for (const width of [1366, 900, 390, 320]) await check(browser, url, width)
  } finally { await browser.close() }
}
main().catch(error => {console.error(error); process.exitCode=1})
