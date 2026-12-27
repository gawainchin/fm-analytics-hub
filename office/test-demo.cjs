// Launch an isolated local Office and use only the generated demo career.
// Requires a built frontend, the Python environment and Playwright Chromium.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const {setTimeout:delay}=require('node:timers/promises')
const {chromium}=require('playwright')
const root=path.resolve(__dirname,'..')
const local=path.join(root,'.venv',process.platform==='win32'?'Scripts/python.exe':'bin/python')
const python=process.env.PYTHON||(fs.existsSync(local)?local:'python3')
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'fm-analytics-hub-test-'))
const server=spawn(python,['-B','-c',
  'import sys,uvicorn; from office_server import create_app; uvicorn.run(create_app(sys.argv[1]),host="127.0.0.1",port=0,access_log=False)',
  temp],{cwd:root})
let log='',browser,page
server.stderr.on('data',chunk=>log+=chunk.toString())
server.on('error',e=>log+=e.message)
async function start(){
  for(let i=0;i<200&&server.exitCode===null;i++){
    const url=log.match(/Uvicorn running on (http:\/\/127\.0\.0\.1:\d+)/)?.[1]
    if(url)return url
    await delay(100)
  }
  throw Error('Local Office failed to start. '+log.slice(-1200))
}
const button=name=>page.getByRole('button',{name,exact:true})
const click=name=>button(name).click()
async function checkWidth(){
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
  assert.ok(overflow<=1,'Document is wider than the viewport by '+overflow+'px')
}
async function run(){
  const origin=await start()
  browser=await chromium.launch()
  page=await browser.newPage({viewport:{width:1366,height:900}})
  page.setDefaultTimeout(8500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',res=>{if(res.status()>=400)errors.push(res.status()+' '+res.url())})
  await page.goto(origin)
  await button('Review the evidence').waitFor()
  assert.match(await page.title(), /FM Analytics Hub/)
  assert.equal(await page.locator('.wordmark').textContent(), 'FM ANALYTICS HUB')
  assert.match(await page.locator('.demo-strip').innerText(),/Fictional demo/i)
  assert.match(await page.locator('.reader').innerText(),/16\s*\/\s*26/)
  assert.equal(await page.locator('.thread').count(),3)
  assert.equal(await page.locator('.club img').evaluate(el=>el.naturalWidth>0),true)
  await checkWidth()
  const looks=['fm','cm','pixel','floodlights']
  const picker=page.locator('.top [data-skin-picker]:visible, .mobile-skin [data-skin-picker]:visible')
  async function applySkin(skin, target=picker) {
    await target.selectOption(skin)
    await page.evaluate(async()=>{await document.fonts.ready})
    assert.equal(await page.getAttribute('html','data-skin'),skin)
    await checkWidth()
  }
  for(const width of [1366,390,320,900]){
    await page.setViewportSize({width,height:900})
    for(const skin of looks){
      await applySkin(skin)
      assert.match(await page.locator('.reader').innerText(),/16\s*\/\s*26/)
      if(process.env.SKIN_SCREENSHOTS && [1366,390].includes(width)){
        await page.evaluate(()=>window.scrollTo(0,0))
        await page.waitForTimeout(150)
        await page.screenshot({path:path.join(process.env.SKIN_SCREENSHOTS,skin+'-'+width+'.png')})
      }
    }
  }
  await page.setViewportSize({width:1366,height:900})
  await page.reload()
  await button('Review the evidence').waitFor()
  assert.equal(await picker.inputValue(),'floodlights')
  await applySkin('fm')
  await click('Pre-match briefing')
  await page.getByText('Across 3 recorded matches').waitFor()
  assert.match(await page.getByRole('dialog').innerText(),/4\.2\s+3\.9/)
  await click('Close')
  await click('Review the evidence')
  await click('Keep')
  const memo='Check the first three passes after a turnover.'
  await page.locator('#watch').fill(memo)
  for(const skin of looks){
    await applySkin(skin,page.locator('dialog [data-skin-picker]'))
    assert.equal(await page.locator('#watch').inputValue(),memo)
    assert.equal(await picker.inputValue(),skin)
    if(process.env.SKIN_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SKIN_SCREENSHOTS,skin+'-review.png')})
  }
  await page.locator('.decision-form .act').click()
  await click('Open match plan')
  await page.locator('#watch').fill(memo+' Compare halves.')
  await click('Save observation')
  await page.locator('.notice').filter({hasText:'Observation saved'}).waitFor()
  await page.reload()
  await button('Open match plan').waitFor()
  assert.match(await page.locator('.reader').innerText(),/Compare halves/)
  await click('Notebook')
  const backup=page.waitForEvent('download')
  await page.getByRole('link',{name:'Download notebook'}).click()
  const data=JSON.parse(fs.readFileSync(await (await backup).path(),'utf8'))
  assert.equal(data.scope,'demo:northbridge')
  assert.equal(data.decisions.length,1)
  assert.equal(data.followups[0].check,memo+' Compare halves.')
  await click('Close')
  await click('Open Match Centre')
  await page.locator('.card-title').filter({hasText:'Tactical Room'}).waitFor()
  const fixture=page.getByLabel('Match to review',{exact:true})
  const selected=await fixture.inputValue()
  for(const skin of looks){
    await applySkin(skin)
    assert.equal(await fixture.inputValue(),selected)
  }
  await click('Analytics')
  await page.locator('.an-report').waitFor()
  await checkWidth()
  for(const skin of looks){
    await applySkin(skin)
    if(process.env.SKIN_SCREENSHOTS)await page.screenshot({path:path.join(process.env.SKIN_SCREENSHOTS,skin+'-analytics.png')})
  }
  for(const area of ['change','creation','combinations','spacing','opposition','trends','recruitment','cover','memory']){
    await page.getByLabel('Report',{exact:true}).selectOption(area)
    if(area==='memory'){
      await page.locator('.an-notes input[type=checkbox]').first().check()
      await page.locator('.an-notes button[type=submit]').click()
    }
    await page.locator('.an-report').waitFor()
  }
  await click('Match visuals')
  for(const kind of ['player','trio']){
    if(kind==='trio')await page.getByLabel('Chart',{exact:true}).selectOption(kind)
    await click('Draw chart')
    await page.locator('.mv-result').waitFor()
    assert.match(await page.locator('.mv-result').innerText(),/Nico Vale/)
    const link=await page.getByRole('link',{name:'Download PNG'}).getAttribute('href')
    assert.ok(link.startsWith('data:image/png;base64,iVBORw0KGgo'))
    await checkWidth()
  }
  await click('Season')
  await page.locator('.ss-status').waitFor()
  for(const tab of await page.locator('.ss-tabs button').all()){
    await tab.click()
    await page.locator('.ss-status').waitFor()
    await checkWidth()
  }
  await page.setViewportSize({width:390,height:844})
  await checkWidth()
  await click('Match visuals')
  await page.locator('.mv-result').waitFor()
  await checkWidth()
  await click('Menu')
  await click('Home')
  await button('Open match plan').waitFor()
  await checkWidth()
  assert.deepEqual(errors,[])
  console.log('Office demo passed: notebook, export, Match Centre, all reports, both charts, season and mobile layout.')
}
run().catch(async e=>{
  console.error(e)
  if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-950))
  process.exitCode=1
}).finally(async()=>{
  await browser?.close()
  if(server.pid&&server.exitCode===null&&server.signalCode===null){
    const stopped=once(server,'exit')
    server.kill('SIGINT')
    await stopped
  }
  fs.rmSync(temp,{recursive:true,force:true})
})
