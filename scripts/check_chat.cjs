/* Test the static replay on disk or pass a deployed chat.html URL. */
const {chromium} = require('../office/node_modules/playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const {pathToFileURL} = require('node:url')

async function check(browser, width, url) {
  const page = await browser.newPage({viewport:{width,height:850}, reducedMotion:'reduce'})
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', req => {
    if (req.method() !== 'GET' || !req.url().startsWith(new URL('.',url).href)) errors.push(req.url())
  })
  page.on('response', r => { if (r.status() >= 400) errors.push(r.status()) })
  await page.goto(url)
  await page.evaluate(() => document.fonts.ready)
  assert.equal(await page.locator('#mode').textContent(), 'MCP replay')
  const ask = async (query, expected) => {
    const input = page.locator('#question')
    await input.fill(query)
    await input.press('Enter')
    const reply = page.locator('.turn').last()
    assert.ok((await reply.textContent()).includes(expected), query)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  }
  await ask('Did we play out better after half-time?', '23 of 26')
  await ask('Show me one.', '33:05')
  await page.locator('.trace summary').last().press('Enter')
  assert.match(await page.locator('.trace pre').last().textContent(), /"tool": "evidence"/)
  await ask('How often did those losses lead to danger?', '6 of 10')
  await page.locator('#suggest').getByText('Vale’s heatmaps').click()
  const img = page.locator('.chart img')
  await img.evaluate(el => el.decode())
  assert.ok(await img.evaluate(el => el.naturalWidth === 1728 && el.getBoundingClientRect().right <= innerWidth))
  await ask('How has he done this season?', '360 minutes')
  await ask('Team form', '2 wins')
  await ask('<b>Will we win tomorrow?</b>', 'six demo questions')
  assert.equal(await page.locator('#log b').count(), 0)
  await page.locator('#reset').click()
  assert.equal(await page.locator('.turn').count(), 1)
  await page.locator('.scope summary').press('Enter')
  await page.locator('#all-topics').getByText('Compare halves').click()
  assert.ok((await page.locator('.turn').last().innerText()).includes('16 of 26'))
  assert.deepEqual(errors, [])
  await page.close()
  console.log('Chat replay passed at ' + width + 'px')
}
async function run() {
  const url = process.argv[2] || pathToFileURL(path.resolve(__dirname, '../docs/chat.html')).href
  const browser = await chromium.launch()
  try {
    for (const width of [1366,900,390,320]) await check(browser,width,url)
  } finally { await browser.close() }
}
run().catch(error => {console.error(error); process.exitCode=1})
