// Every metric carries its exact ordered event cohort, rebuilt from the selected replay.
;(function(root){
'use strict'
const point=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=100)
function exposure(players,h){
 const lo=h===1?0:45,hi=lo+45
 if(players.some(p=>!p||!Number.isInteger(p.on)||!Number.isInteger(p.off)||p.on<0||p.off>90||p.on>p.off))return null
 return Math.max(0,Math.min(hi,...players.map(p=>p.off))-Math.max(lo,...players.map(p=>p.on)))
}
function present(p,e,halfTick){
 // Off/on times are estimates. Period, not the displayed minute, owns added time.
 const minute=e.p===1?Math.min(44,Math.floor(e.tick/240)):Math.min(89,45+Math.max(0,Math.floor((e.tick-halfTick)/240)))
 return minute>=p.on&&minute<p.off
}
function link(a,b){
 return !!(a&&b&&a.done===true&&b.link===true&&!b.restart&&a.to&&a.to===b.actor&&a.p===b.p&&b.side===a.side&&a.tick<=b.tick)
}
// Recheck the same pass and turnover definitions as control.py against the
// selected timeline. A matching headline count cannot validate a broken move.
function validAction(e){
 const id=n=>Number.isSafeInteger(n)&&n>0
 if(!id(e.actor))return false
 if(e.k==='shot')return !e.done
 return ['pass','cross'].includes(e.k)&&typeof e.done==='boolean'&&
   (e.result==null||(e.result==='completed')===e.done)&&(!e.done||id(e.to)&&e.actor!==e.to)
}
function buildUp(ordered,rows,w,all){
 const totals=w.sides?.[0],attempts=[],exits=[],losses=[],danger=[]
 if(!totals||w.i!=null&&w.i!==all[0].i||w.j!=null&&w.j!==all.at(-1).i+1)return null
 let missing=0,unlocated=0,eligible=0,unknownDanger=false
 const final=p=>point(p)&&p[0]>=200/3
 const follows={kept:0,incomplete:0,shot:0,unknown:0}
 for(const e of rows){
  const pass=e.k==='pass'&&!e.restart
  if(!validAction(e))return null
  const own=pass&&point(e.a)&&e.a[0]<100/3
  if(pass&&!point(e.a))unlocated++
  // control.py uses longitudinal distance for a known destination. A pass
  // crossing the touchline can still be an attempted exit.
  if(own&&e.b!=null&&(!Array.isArray(e.b)||e.b.length!==2||!e.b.every(Number.isFinite)))return null
  if(own&&e.b==null)missing++
  const attempt=own&&e.b!=null&&e.b[0]>=100/3
  if((e.attempt??false)!==attempt||e.own!=null&&e.own!==own)return null
  if(attempt)attempts.push(e)
  if(attempt&&e.done){
   const next=ordered[e.i+1]
   if(!point(e.b))unlocated++
   const follow=!link(e,next)?'unknown':next.k==='shot'?'shot':next.done?'kept':'incomplete'
   if(e.follow!==follow)return null
   follows[follow]++
   exits.push(e)
  }else if(e.follow!=null)return null

  let count=0,threat=false,unknown=false
  if(e.k!=='shot'&&!e.done&&!e.restart&&e.result!=='out_of_play'){
   eligible++
   for(let i=e.i+1;i<ordered.length;i++){
    const x=ordered[i]
    if(x.p!==e.p||x.side===e.side||x.restart||x.tick-e.tick>(count?60:20))break
    if(count&&!link(ordered[i-1],x))break
    if(!validAction(x))return null
    if(!point(x.a)||x.done&&!point(x.b))unknown=true
    count++
    if(x.k==='shot'||final(x.a)||(x.done&&final(x.b)))threat=true
    if(!x.done||x.k==='shot')break
   }
  }
  if((e.loss??0)!==count||(e.danger??false)!==threat)return null
  if(unknown&&!threat)unknownDanger=true
  if(count)losses.push(e)
  if(threat)danger.push(e)
 }
 if(totals.tries!==attempts.length||totals.exits!==exits.length||totals.danger!==danger.length)return null
 if(Object.entries({...follows,missing}).some(([key,n])=>totals[key]!=null&&totals[key]!==n))return null
 return {attempts,exits,losses,danger,eligible,unknownDanger,missing:missing+unlocated}
}
function timeline(game){
 const events=game?.control?.events
 if(!Array.isArray(events)||!events.length)return null
 const ordered=[],score=[0,0]
 // Resolve display names by side and ID when the roster is unambiguous.
 const names=[0,1].map(side=>{
  const map=new Map(),players=game.control.rosters?.[side]
  if(Array.isArray(players))for(const p of players){
   if(Number.isInteger(p?.id))map.set(p.id,map.has(p.id)?null:p.name)
  }
  return map
 })
 for(const [i,e] of events.entries()){
  // Source IDs can have gaps after filtering but must retain source order.
  const prev=events[i-1]
  if(!Number.isSafeInteger(e?.id)||e.id<0||![0,1].includes(e.side)||![1,2].includes(e.p)||
     !Number.isSafeInteger(e.tick)||e.tick<0||prev&&(e.id<=prev.id||e.tick<prev.tick||e.p<prev.p))return null
  const row={...e,i,score:score.join('–')}
  const roster=names[e.side]
  if(roster.get(e.actor))row.n=roster.get(e.actor)
  if(e.k==='pass'&&e.done===true&&roster.get(e.to))row.r=roster.get(e.to)
  ordered.push(row)
  if(e.k==='shot'&&e.result==='Goal')score[e.side]++
 }
 if(game.score!=null&&(!Array.isArray(game.score)||game.score.length!==2||
    game.score[0]!==score[0]||game.score[1]!==score[1]))return null
 function sequence(e){
  if(!e||ordered[e.i]!==e)return []
  let i=e.i,j=i
  while(link(ordered[i-1],ordered[i]))i--
  while(link(ordered[j],ordered[j+1]))j++
  if(e.loss&&!e.done){
   // Follow only the original loss window and stop on any contradictory evidence.
   j=e.i
   for(let n=1;n<=e.loss;n++){
    const next=ordered[e.i+n]
    if(!next||next.p!==e.p||next.side===e.side||next.restart||
       next.tick-e.tick>(n===1?20:60)||n>1&&!link(ordered[j],next))break
    j++
   }
  }
  return ordered.slice(i,j+1)
 }
 return {ordered,sequence,score}
}
function compare(game,d){
 const ctl=game?.control
 if(!ctl||game.id!==d.match||!ctl.events?.length||!ctl.windows?.length||d.kind==='manual')return null
 const side=d.kind==='ten'?1:0,roster=ctl.rosters?.[side]||[]
 const players=d.subjects.map(id=>roster.filter(p=>p.id===id))
 if(players.some(ps=>ps.length!==1)||d.subjects.length!==({ten:1,nine:2,feet:0})[d.kind]||new Set(d.subjects).size!==d.subjects.length)return null
 const replay=timeline(game)
 if(!replay)return null
 const [subject,partner]=d.subjects,{ordered,sequence,score}=replay
 if(d.kind==='nine'){
  const boundary=ordered.findIndex(e=>e.p===2)
  if(boundary<=0||!Number.isSafeInteger(ctl.half)||ctl.half<=0||
     ctl.half<ordered[boundary-1].tick||ctl.half>ordered[boundary].tick)return null
 }
 function half(h){
  const w=ctl.windows.find(w=>w.kind==='half'&&w.period===h)
  if(!w)return null
  const all=ordered.filter(e=>e.p===h),rows=all.filter(e=>e.side===side)
  if(!all.length||!rows.some(e=>e.k==='pass'))return null
  if(d.kind!=='feet'&&rows.some(e=>e.k==='pass'&&typeof e.done!=='boolean'))return null
  const good=rows.filter(e=>e.k==='pass'&&e.done&&!e.restart)
  if(d.kind!=='feet'&&good.some(e=>!Number.isInteger(e.to)||!Number.isInteger(e.actor)))return null
  const to=good.filter(e=>e.to===subject)
  const shots=rows.filter(e=>e.k==='shot')
  const first=players[0]?.[0],mins=exposure([first],h)
  const shared=exposure(players.map(ps=>ps[0]),h)
  const values={},add=(label,events,unit,denominator,minutes)=>{values[label]={events,unit:unit===undefined?events.length:unit,denominator,minutes,rate:minutes>0?events.length*90/minutes:null}}
  let missing=to.filter(e=>!point(e.b)).length
  if(d.kind==='ten'){
   add('Shots',shots)
   add('xG',shots,shots.every(e=>Number.isFinite(e.xg))?shots.reduce((s,e)=>s+e.xg,0):null)
   add('Final-third receptions',to.filter(e=>point(e.b)&&e.b[0]>=200/3),undefined,to.length-missing,mins)
   add('Player goals',shots.filter(e=>e.actor===subject&&e.result==='Goal'),undefined,shots.filter(e=>e.actor===subject).length)
  }
  let excluded=0
  if(d.kind==='nine'){
   // A forward can receive from team-mates while the partner is off.
   // Validate only the players involved in each counted pass.
   if(good.some(e=>e.actor===e.to||e.actor<=0||e.to<=0||e.loss))return null
   const pair=good.filter(e=>(e.actor===subject&&e.to===partner)||(e.actor===partner&&e.to===subject))
   const involved=new Set([...to,...pair])
   const outside=new Set([...involved].filter(e=>players.some(([p])=>
     (p.id===e.to||p.id===e.actor)&&exposure([p],h)!==null&&!present(p,e,ctl.half))))
   excluded=outside.size
   const receptions=to.filter(e=>!outside.has(e))
   const exchanges=shared===null?[]:pair.filter(e=>!outside.has(e))
   add('Receptions',receptions,mins===0?null:receptions.length,undefined,mins)
   add('Pair exchanges',exchanges,shared?exchanges.length:null,undefined,shared)
  }
  if(d.kind==='feet'){
   if(ctl.windows.filter(x=>x.kind==='half'&&x.period===h).length!==1)return null
   const build=buildUp(ordered,rows,w,all)
   if(!build)return null
   const {attempts,exits,losses,danger,eligible}=build
   missing=build.missing
   add('Completed exits',exits,undefined,attempts.length)
   add('Exit attempts',attempts)
   add('Possible losses',losses,undefined,eligible)
   add('Dangerous losses',danger,build.unknownDanger?null:danger.length,losses.length)
  }
  return {values,missing,mins,shared,excluded,from:all[0].score,until:ordered[all.at(-1).i+1]?.score||score.join('–'),subs:(ctl.subs||[]).filter(s=>h===1?s.minute<45:s.minute>=45),all}
 }
 const halves=[half(1),half(2)]
 const examples=[]
 for(const h of halves){
  if(!h)continue
  if(d.kind==='ten'){
   const rs=h.values['Final-third receptions'].events
   const decisive=rs.find(e=>sequence(e).some(s=>s.k==='shot'&&s.result==='Goal'&&s.actor===subject))
   const ordinary=rs.find(e=>sequence(e).every(s=>s.k!=='shot'))
   if(decisive)examples.push({e:decisive,label:'Reception → goal'})
   if(ordinary)examples.push({e:ordinary,label:'No linked shot'})
  }
  if(d.kind==='nine'){
   const goal=h.values['Pair exchanges'].events.find(e=>sequence(e).some(x=>x.i>e.i&&x.side===side&&x.k==='shot'&&x.result==='Goal'))
   if(goal)examples.push({e:goal,label:'Pair → goal'})
  }
 }
 const marks=halves.flatMap(h=>h?.values['Final-third receptions']?.events||[]).slice(0,3)
 const validMark=(m,e)=>m.metric==='receptions'&&e.id===m.event&&e.p===m.p&&e.side===m.side&&e.tick===m.tick&&e.to===m.actor
 return {halves,examples,sequence,ordered,marks,validMark,stale:d.marks.filter(m=>!marks.some(e=>validMark(m,e)))}
}
const api={compare,point,exposure,timeline}
if(typeof module!=='undefined')module.exports=api
else root.ReviewModel=api
})(globalThis)
