import {compare} from '../review_model.js'
import {resolve,fixture,uid} from '../review_store.js'
export {resolve,fixture,uid}

export type Match = {match?:number, date:string, opponent:string, opponent_id:number,
  competition:string, venue:string, played:boolean, ambiguous?:boolean, fixture_id?:number}
export type Check = {parent:string, fixture:{fid:number|null, team:number, venue:string, date:string,
  competition:string}, check:string, player:string, match:number|null, rev:number, status:string, finding?:string}
export type Decision = {id:string, rev:number, match:number, kind:'ten'|'nine'|'feet'|'manual',
  subjects:number[], original:string, question:string, intent:string, proposal:string, before:string,
  after:string, boundary:string, status:string, observations:string, verdict:string, reason:string,
  marks:{answer:string,event:number}[]}
export type Backup = {version:1|2, scope:string, decisions:Decision[], followups:Check[]}
export type Profile = {scope:string,club:string,manager:string,timeline:string,today:string}
export const scoped=(scope:string,path:string)=>path+'?scope='+encodeURIComponent(scope)
export type Rating = {name:string,rating:number,minutes:number,goals:number,assists:number,starter:boolean}
export type Office = {analytics?:boolean,backupWarning?:boolean,refresh:{generation:string},ratings?:Rating[],form?:{match:number,forGoals:number,againstGoals:number,stats?:{shots:number,onTarget:number,xg:number}[]}[],profile:Profile,config:{scope:string,today:string,matches:Match[],fixtures:Match[]},reviews:Backup,
  briefings?: Record<string,string>[]}
export type Player = {name:string,id:number,on:number,off:number}
export type Game = {id:number, date:string, opp:string, formation?:string, plan?:{phases?:[string,string,string][]}, stats?:{shots:number,xg:number}[], score:number[], control:{rosters:Player[][]}}
export type Event = {follow?:string,loss?:number,danger?:boolean,done?:boolean,id:number,side:number,actor:number,xg?:number,p:number,n:string,t:string,r:string,k:string,result:string,b:number[],score:string}
export type Metric = {unit:number|null,rate:number|null, denominator?:number,events:Event[]}
type Half = {excluded:number,missing:number,mins:number|null,values:Record<string,Metric>,shared:number|null,from:string,until:string}
export type Evidence = {halves:Half[], examples:{e:Event,label:string}[],sequence:(e:Event)=>Event[], stale:Decision['marks']}

export async function api<T>(path:string, method='GET', body?:unknown,generation?:string):Promise<T>{
  const res = await fetch('/api/v1/'+path,{method,cache:'no-store',
    headers:{...(body!==undefined&&{'Content-Type':'application/json'}),...(generation&&{'X-Office-Generation':generation})},
    ...(body!==undefined && {body:typeof body==='string'?body:JSON.stringify(body)})})
  if(!res.ok) throw new Error(res.status===409?'The plan or fixture changed. Copy your draft before reloading the Office.':
    res.status===404?(path.startsWith('matches/')?'Replay unavailable.':'Demo unavailable. Reopen the Office.'):res.status>=500?'Local storage unavailable. Check the server and retry.':
    'Check the notebook entry and try again.')
  return res.json()
}
export const day=(date:string,options:Intl.DateTimeFormatOptions={day:'numeric',month:'short'})=>
  new Date(date+'T12:00:00').toLocaleDateString('en-GB', options)
export const venue=(v:string)=>v==='H'?'home':v==='A'?'away':'neutral'
export function targetFor(c:Check, office:Office):Match|undefined{
  const {fixtures,matches}=office.config
  const target=resolve(c,fixtures)
  const same=(m:Match)=>m.opponent_id===c.fixture.team&&m.date===c.fixture.date&&
    m.venue===c.fixture.venue&&m.competition===c.fixture.competition
  if(!target)return
  if(!target.played){
    if(matches.some(m=>same(m)||c.fixture.fid&&m.fixture_id===c.fixture.fid))return
    return target
  }
  // A played plan needs one matching calendar entry and one independent result.
  const results=matches.filter(m=>m.match===target.match)
  const candidates=fixtures.filter(m=>c.fixture.fid?m.fixture_id===c.fixture.fid:same(m))
  if(candidates.length!==1||fixtures.filter(m=>m.match===target.match).length!==1||
    results.length!==1||results[0].ambiguous||!results[0].played||!same(results[0])||
    (results[0].fixture_id!=null&&results[0].fixture_id!==target.fixture_id))return
  return target
}
export const briefing=(m:Match,office:Office)=>{
  const list=office.briefings?.filter(b=>b.date===m.date&&b.opponent===m.opponent&&b.venue===m.venue&&b.competition===m.competition)
  return list?.length===1&&!m.ambiguous?list[0]:undefined
}
export function evidence(game:Game|undefined,d:Decision):Evidence|undefined {
  if(!game || d.match!==game.id) return
  const result=compare(game,d)
  if(result?.halves.every(Boolean)) return result as unknown as Evidence
}
export function draftReview(match:number,kind:Decision['kind'],subjects:number[],question:string):Decision{
  return {id:'',rev:1,match,kind,subjects,question,original:question,intent:'',proposal:'',
    before:'',after:'',boundary:kind==='manual'?'':'Half-time',status:'unknown',observations:'',verdict:'',reason:'',marks:[]}
}
export function suggestions(g:Game):Decision[]{
  const draft=draftReview.bind(null,g.id)
  const rows:Decision[]=[]
  rows.push(draft('feet',[],'Did we play out more effectively after half-time?'))
  const [ours,theirs]=g.control.rosters
  const starter=(slot:string)=>{
    const name=g.plan?.phases?.find(row=>row[1]===slot)?.[0]
    const matches=ours.filter(p=>p.name===name&&p.on===0)
    return matches.length===1?matches[0]:undefined
  }
  const striker=starter('ST'),partner=starter('AMR')
  if(striker&&partner)rows.push(draft('nine',[striker.id,partner.id],
    'Did '+striker.name+' combine more often with '+partner.name+'?'))
  // The demo generates its eleven players in shirt-number order.
  const subject=theirs.length===11?theirs[9]:undefined
  if(subject)rows.push(draft('ten',[subject.id],'Where did '+subject.name+' receive the ball?'))
  return rows.filter(d=>evidence(g,d))
}
export function value(label:string,v:Metric){
  if(v.unit===null)return '—'
  if(label==='xG')return v.unit.toFixed(3)
  if(label==='Completed exits')return v.denominator?v.unit+'/'+v.denominator:'No attempts'
  return String(v.unit)
}
export function nextBackup(scope:string,d:Decision,match:Match,check:string,verdict:string):Backup {
  const id=uid()
  return {version:1,scope,decisions:[{...d,id,verdict}],followups:[{parent:id,fixture:fixture(match),
    check,player:'',match:null,rev:1,status:'planned'}]}
}
