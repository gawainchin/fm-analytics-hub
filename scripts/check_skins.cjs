// Exercise the public report and chat without a career or live MCP connection.
const {chromium}=require('../office/node_modules/playwright')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const assert=require('node:assert/strict')
const url=process.argv[2] || pathToFileURL(path.resolve(__dirname,'../docs/index.html')).href
const skins=['fm','cm','pixel','floodlights']
async function run(browser,width){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(9000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
  const picker=page.locator('[data-skin-picker]')
  async function choose(skin){
    await picker.selectOption(skin)
    assert.equal(await page.getAttribute('html','data-skin'),skin)
    await page.evaluate(async()=>{document.body.offsetWidth;await document.fonts.ready})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),skin+' overflow at '+width)
  }
  await page.goto(url)
  assert.equal(await picker.inputValue(),'fm')
  assert.deepEqual(await picker.locator('option').allTextContents(),['FM Classic','Classic CM','Pixel','Floodlights'])
  for(const skin of skins){
    await choose(skin)
    const file=skin==='fm'?'office.png':'office-'+skin+'.png'
    await page.waitForFunction(file=>document.querySelector('.office-preview img').src.endsWith(file),file)
    assert.deepEqual(await page.locator('figcaption strong').allTextContents(),['5% in the box','31% in the box'])
    if(process.env.SKIN_SCREENSHOTS){
      await page.evaluate(()=>window.scrollTo(0,0))
      await page.waitForTimeout(160)
      await page.screenshot({path:path.join(process.env.SKIN_SCREENSHOTS,'site-'+skin+'-'+width+'.png')})
    }
  }
  await page.selectOption('#player',{label:'Ellis Quinn'})
  await page.click('#goals')
  await page.locator('#step').press('Home')
  for(const skin of skins){
    await choose(skin)
    assert.equal(await page.inputValue('#step'),'1')
    assert.equal(await page.getAttribute('#goals','aria-pressed'),'true')
    assert.match(await page.innerText('#plots'),/78:11/)
  }
  await page.click('#heatmaps')
  assert.equal(await page.locator('#player option:checked').innerText(),'Ellis Quinn')
  await page.reload()
  assert.equal(await picker.inputValue(),'floodlights')
  await page.goto(new URL('chat.html',url).href)
  await page.fill('#question','Did we play out better after half-time?')
  await page.press('#question','Enter')
  await page.locator('.turn').first().waitFor()
  await page.fill('#question','Show me one.')
  for(const skin of skins){
    await choose(skin)
    assert.match(await page.innerText('#log'),/23 of 26/)
    assert.equal(await page.inputValue('#question'),'Show me one.')
  }
  if(process.env.SKIN_SCREENSHOTS){
    await page.screenshot({path:path.join(process.env.SKIN_SCREENSHOTS,'chat-floodlights-'+width+'.png')})
  }
  assert.deepEqual(errors,[])
  await page.close()
  console.log('All report and chat skins passed at '+width+'px')
}
;(async()=>{
  const browser=await chromium.launch()
  try{
    for(const width of [1366,900,768,390,320])await run(browser,width)
    const profile=await browser.newPage()
    const key='fm-analytics-hub.skin.v1'
    const legacy=new URL(url)
    legacy.searchParams.set('skin','annual')
    legacy.hash='goals'
    await profile.goto(legacy.href)
    const picker=profile.locator('[data-skin-picker]')
    assert.equal(await picker.inputValue(),'floodlights')
    assert.equal(await profile.getAttribute('#goals','aria-pressed'),'true')
    // A preview URL must not replace an explicitly saved preference.
    await profile.evaluate(k=>localStorage.setItem(k,'cm'),key)
    await profile.reload()
    assert.equal(await picker.inputValue(),'floodlights')
    assert.equal(await profile.evaluate(k=>localStorage.getItem(k),key),'cm')
    await profile.evaluate(k=>localStorage.setItem(k,'annual'),key)
    await profile.goto(url)
    assert.equal(await picker.inputValue(),'floodlights')
    assert.equal(await profile.evaluate(k=>localStorage.getItem(k),key),'floodlights')
    await profile.evaluate(k=>window.dispatchEvent(new StorageEvent('storage',{key:k,newValue:'pixel'})),key)
    assert.equal(await picker.inputValue(),'pixel')
    await profile.evaluate(k=>window.dispatchEvent(new StorageEvent('storage',{key:k,newValue:'annual'})),key)
    assert.equal(await picker.inputValue(),'floodlights')
    await profile.evaluate(k=>localStorage.setItem(k,'invalid'),key)
    await profile.reload()
    assert.equal(await picker.inputValue(),'fm')
    await profile.close()
    const page=await browser.newPage()
    await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}}))
    await page.goto(legacy.href)
    assert.equal(await page.getAttribute('html','data-skin'),'floodlights')
    await page.goto(url)
    await page.selectOption('[data-skin-picker]','floodlights')
    assert.equal(await page.getAttribute('html','data-skin'),'floodlights')
    await page.selectOption('[data-skin-picker]','pixel')
    assert.equal(await page.getAttribute('html','data-skin'),'pixel')
    await page.reload()
    assert.equal(await page.getAttribute('html','data-skin'),'fm')
  }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
