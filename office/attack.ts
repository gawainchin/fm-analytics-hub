import {Decision,Evidence,Event,Game,evidence} from './model'

const rounded=(v:number|null)=>v===null?NaN:+v.toFixed(2)
const rate=(v:number|null)=>v===null?'—':String(rounded(v))

export function attackRows(m:Evidence){
  const row=(label:string,get:(h:Evidence['halves'][number])=>number|string|null)=>
    [label,...m.halves.map(h=>String(get(h)??'—'))]
  return [
    row('Forward minutes',h=>h.mins),
    row('Receptions',h=>h.values.Receptions.unit),
    row('Receptions per 90',h=>rate(h.values.Receptions.rate)),
    row('Minutes together',h=>h.shared),
    row('Pair exchanges',h=>h.values['Pair exchanges'].unit),
    row('Pair exchanges per 90',h=>rate(h.values['Pair exchanges'].rate))
  ]
}

export function attackLimit(m:Evidence){
  if(m.halves.some(h=>h.excluded))return 'Some passes fell outside estimated playing time. They are excluded. Check the substitutions before comparing rates.'
  if(m.halves.some(h=>h.shared===null))return 'Playing time is incomplete. The pair’s rate is unavailable.'
  if(m.halves.some(h=>!h.shared))return 'No shared minutes in one half. There is no pair rate to compare.'
  // Editorial guard for this trial. Leave measured rates visible for short spells.
  if(m.halves.some(h=>h.shared!==null&&h.shared<15))return 'Fewer than 15 minutes together in one half. A single pass can shift the rate sharply.'
}

function timed(events:Event[]){
  let last=45*60
  for(const e of events){
    if(e.side!==0||e.p!==2||typeof e.t!=='string'||!/^\d{1,3}:[0-5]\d$/.test(e.t))return false
    const [min,sec]=e.t.split(':').map(Number)
    if(min*60+sec<last)return false
    last=min*60+sec
  }
  return true
}
export function exchangeSpan(m:Evidence){
  const passes=m.halves[1].values['Pair exchanges'].events
  if(attackLimit(m)||passes.length<2||!timed(passes)||passes[0].t===passes.at(-1)!.t)return
  return 'All '+passes.length+' second-half exchanges came between '+passes[0].t+' and '+passes.at(-1)!.t+'.'
}
function examples(m:Evidence,passes:Event[]){
  // Use one continuous move per example. Never join unrelated events by clock time.
  const moves=passes.map(e=>{
    const sequence=m.sequence(e)
    const index=sequence.indexOf(e)
    return {lead:sequence[index-1],events:sequence.slice(index)}
  }).filter(({events})=>events.length>1&&timed(events))
  const finish=moves.find(({events})=>events.at(-1)?.k==='shot'&&events.at(-1)?.result==='Goal')
  const ordinary=moves.filter(({events})=>!events.some(e=>e.k==='shot')).sort((a,b)=>a.events.length-b.events.length)[0]
  if(!finish||!ordinary)return
  const goal=finish.lead&&timed([finish.lead,...finish.events])?[finish.lead,...finish.events]:finish.events
  return [ordinary.events,goal]
}

type AttackReport={
  rows:string[][],reason?:string,pair?:Event[][],span?:string,
  views?:{role:string,reading:string,check:string}[]
}
export function attackReport(game:Game,question:Decision):AttackReport|undefined{
  if(question.kind!=='nine')return
  const m=evidence(game,question)
  if(!m)return
  const roster=game.control.rosters[0]
  const [forward,partner]=question.subjects.map(id=>roster.find(p=>p.id===id)?.name)
  if(!forward||!partner||[forward,partner].some(name=>roster.filter(p=>p.name===name).length!==1))return
  const [a,b]=m.halves.map(h=>h.values)
  const passes=b['Pair exchanges'].events
  const reason=attackLimit(m)
  const figures={rows:attackRows(m),reason}
  if(reason)return figures
  const pair=timed(passes)?examples(m,passes):undefined
  const base={...figures,pair,span:exchangeSpan(m)}
  // Only debate the specific contrast the panel is designed to explain.
  if(!(rounded(b['Pair exchanges'].rate)>rounded(a['Pair exchanges'].rate)&&
       rounded(b.Receptions.rate)<=rounded(a.Receptions.rate)))return base
  const coach={
    role:'Attacking coach',
    reading:forward+' and '+partner+' exchanged passes more often per minute. I’d watch who gets into the box when they combine.',
    check:'For the first three exchanges between '+forward+' and '+partner+', note who enters the box. Record fewer than three if needed.'
  }
  const analyst={
    role:'Analyst',
    reading:forward+' didn’t receive passes more often overall. I’d check who else supplies him.',
    check:'Who supplies '+forward+'? For his first five receptions, note the passer and whether he plays it to '+partner+'. Record fewer if needed.'
  }
  return {...base,views:[coach,analyst]}
}
