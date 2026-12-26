import {Decision,Event,Evidence,Game,evidence} from './model'

function side(h:Evidence['halves'][number]){
  const attempts=h.values['Exit attempts'].events
  const exits=h.values['Completed exits'].events
  const losses=attempts.filter(e=>e.loss)
  const danger=losses.filter(e=>e.danger)
  const failed=attempts.length-exits.length
  const follow=(name:string)=>exits.filter(e=>e.follow===name).length
  return {attempts:attempts.length,exits:exits.length,failed,losses,danger,missing:h.missing,
    all:h.values['Possible losses'].events.length,allDanger:h.values['Dangerous losses'].unit,
    kept:follow('kept'),incomplete:follow('incomplete'),shots:follow('shot'),unknown:follow('unknown')}
}
type Counts=ReturnType<typeof side>
const fraction=(n:number,d:number)=>d?n+'/'+d:'—'
const percent=(n:number,d:number)=>Math.round(100*n/d)

export function buildUpSummary(m:Evidence){
  const halves=m.halves.map(side)
  const row=(name:string,read:(c:Counts)=>number|string)=>[name,...halves.map(c=>String(read(c)))]
  const rows=[
    row('Completed exits',c=>c.attempts?fraction(c.exits,c.attempts):'No attempts'),
    row('Next action completed',c=>c.exits?c.kept:'—'),
    row('Next action incomplete',c=>c.exits?c.incomplete:'—'),
    row('Next action was a shot',c=>c.exits?c.shots:'—'),
    row('Next action unknown',c=>c.exits?c.unknown:'—'),
    row('Failed exits',c=>c.failed),
    row('Possible exit losses',c=>c.losses.length),
    row('Danger / exit losses',c=>c.allDanger===null?'—':fraction(c.danger.length,c.losses.length)),
    row('Danger / all losses',c=>c.allDanger===null?'—':fraction(c.allDanger,c.all))
  ]
  const reason=halves.some(c=>c.allDanger===null)?'The opposition response has an unknown location. We can’t compare danger reliably.':
    halves.some(c=>c.missing)?'Some pass locations are missing or outside the pitch. Treat the figures as incomplete.':
    halves.some(c=>!c.attempts)?'One half has no recorded exit attempts. There is no completion rate to compare.':
    halves.some(c=>!c.losses.length)?'One half has no identifiable exit losses. The danger rate is unavailable.':undefined
  return {halves,rows,reason}
}

// Compare recorded opposition responses, preferring the same passer and score.
// A short inferred change of possession is never presented as a linked pass.
function contrast(m:Evidence,losses:Event[]){
  const options=losses.map(e=>{
    const move=m.sequence(e)
    const events=move.slice(move.indexOf(e))
    let time=e.p===2?45*60:0
    for(const x of events){
      if(!x.n||typeof x.t!=='string'||!/^\d{1,3}:[0-5]\d$/.test(x.t))return
      const [min,sec]=x.t.split(':').map(Number)
      if(min*60+sec<time)return
      time=min*60+sec
    }
    return {e,events}
  }).filter(x=>x!==undefined)
  const risks=options.filter(x=>x.e.danger),others=options.filter(x=>!x.e.danger)
  if(!risks.length||!others.length)return
  const matches=risks.flatMap(a=>others.map(b=>({a,b,
    score:Number(a.e.actor===b.e.actor&&!!a.e.actor)*4+Number(a.e.score===b.e.score)*2+Number(a.e.p===b.e.p)})))
  const {a,b}=matches.sort((x,y)=>y.score-x.score||x.a.events.length+x.b.events.length-y.a.events.length-y.b.events.length)[0]
  return a.e.id<b.e.id?[a.events,b.events]:[b.events,a.events]
}

export function buildUpReport(game:Game,question:Decision){
  if(question.kind!=='feet')return
  const m=evidence(game,question)
  if(!m)return
  const summary=buildUpSummary(m)
  const [a,b]=summary.halves
  if(summary.reason)return {...summary,pair:undefined,views:undefined}
  const pair=contrast(m,[...a.losses,...b.losses])
  const completion=[a,b].map(c=>percent(c.exits,c.attempts))
  const risk=[a,b].map(c=>percent(c.danger.length,c.losses.length))
  const views=completion[1]<completion[0]&&risk[1]<risk[0]?[
    {role:'Build-up coach',
      reading:'Our exit completion fell from '+completion[0]+'% to '+completion[1]+'%. I’d watch what the receiver can do with the next pass.',
      check:'On our first five completed exits, record the next action as complete, incomplete, shot or unclear. Note fewer than five exits.'},
    {role:'Analyst',
      reading:'Quick threats followed '+a.danger.length+' of '+a.losses.length+' possible exit losses before the break and '+b.danger.length+' of '+b.losses.length+' after. I’d check where they won the ball.',
      check:'For our first five failed exits, note where the opposition recover the ball and any final-third action or shot within 15 seconds. Mark unclear cases.'}
  ]:undefined
  return {...summary,pair,views}
}
