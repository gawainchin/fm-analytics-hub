import {attackingStarters,type Player} from './lineup'
import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Art,Icon} from './club'
import {day,scoped,type Office} from './model'
import {AnalyticsResults} from './analytics-results'
import {MatchVisuals} from './match-visuals'
import {Season} from './season'
import './analytics.css'

const titles={
  exits:'Playing out from the back',change:'Before and after a change',creation:'Chance creation',
  combinations:'Player combinations',spacing:'Team spacing',opposition:'Opposition threats',
  trends:'Match trends',memory:'Tactical memory',recruitment:'Striker recruitment',cover:'Squad cover'
}
type Area=keyof typeof titles
export type Fixture=[number,string,string,'events'|'totals'|'fixture']
type Catalog={snapshot:string,scope:string,asOf:string,latest:Fixture[],tracking:number[],areas:Record<string,string>}
type Reference={match:number,event:number,period:number,tick:number,tag:string}
type Action={id:number,t:string,p:number,n:string,r?:string,k:string,result?:string,side:number,score:number[],xg?:number}
type Sequence={actions:Action[],total:number,offset:number}
type Props={office:Office,decisions:()=>void}
export type Call=<T>(op:'query'|'evidence'|'visual',body:object,signal:AbortSignal)=>Promise<T>
const sourceLabel={events:'Replay',totals:'Totals only',fixture:'Fixture only'}
const positions=['GK','DL','DC','DR','WBL','WBR','DM','ML','MC','MR','AML','AMC','AMR','STC']
const clockPattern='(?:[12]@)?[0-9]{1,3}:[0-5][0-9]|HT|FT'

async function post<T>(office:Office,op:string,body:object,signal:AbortSignal):Promise<T>{
  const response=await fetch('/api/v1/'+scoped(office.config.scope,'analytics/'+op),{
    method:'POST',cache:'no-store',signal,body:JSON.stringify(body),
    headers:{'Content-Type':'application/json','X-Office-Generation':office.refresh!.generation}
  })
  if(!response.ok){
    const failure=await response.json().catch(()=>null)
    if(response.status===400 && typeof failure?.detail==='string')throw Error(failure.detail)
    if(failure?.code==='stale_reference')throw Error('That event has changed. Run the report again to see the latest moves.')
    if(failure?.code==='unavailable_source')throw Error('This report could not be verified. Reopen the local demo and try again.')
    throw Error(response.status===409?
      'The report has changed. Reopen Analytics from Home to load the current data.':
      'Couldn’t open this report. Check the local Office connection and try again.')
  }
  return response.json()
}

export function Analytics(props:Props){
  const {office}=props
  const [catalog,setCatalog]=useState<Catalog>(),[error,setError]=useState('')
  const [retry,reload]=useState(0),[area,setArea]=useState<Area>('exits')
  const [picked,pick]=useState<number>()
  const [view,show]=useState<'reports'|'visuals'|'season'>('reports'),[visualMatch,openMatch]=useState<number>()
  const [visitedSeason,visitSeason]=useState(false)
  useEffect(()=>{
    const request=new AbortController()
    setError('')
    post<Catalog>(office,'catalog',{},request.signal).then(c=>{
      if(c.scope!==office.config.scope || c.asOf!==office.config.today)throw Error('The career changed. Reopen the Office.')
      if(!request.signal.aborted)setCatalog(c)
    }).catch(e=>{if(!request.signal.aborted)setError(e.message)})
    return ()=>request.abort()
  },[office,retry])
  if(!catalog)return <section className="box body" role="status">{error?<>{error}
    <button className="act" onClick={()=>reload(retry+1)}>Try again</button></>:'Opening match reports…'}</section>
  const fixtures=catalog.latest.slice().reverse()
  const match=fixtures.find(row=>row[0]===picked)??fixtures.find(row=>row[3]==='events')??fixtures[0]
  if(!match)return <section className="box body">No verified matches in this career yet.</section>
  const pin={scope:catalog.scope,snapshot:catalog.snapshot}
  const call:Call=(op,body,signal)=>post(office,op,{pin,...body},signal)
  return <div className="analytics-desk">
    <div className="mv-switch" role="group" aria-label="Analytics view">
      <button aria-pressed={view==='reports'} onClick={()=>show('reports')}><Icon id="Analysis"/>Match reports</button>
      <button aria-pressed={view==='visuals'} onClick={()=>{openMatch(match[0]);show('visuals')}}><Icon id="Tactical Room"/>Match visuals</button>
      <button aria-pressed={view==='season'} onClick={()=>{visitSeason(true);show('season')}}><Icon id="form"/>Season</button>
    </div>
    <div className="mv-reports" hidden={view!=='reports'}>
      {(view==='reports'||area!=='memory')&&<Report key={catalog.snapshot+'/'+area+'/'+match[0]} {...props} {...{call,area,fixtures,match,pick}}
        tracking={catalog.tracking} switchReport={setArea}/>}
    </div>
    {visualMatch===match[0]&&<div hidden={view!=='visuals'}><MatchVisuals key={catalog.snapshot}
      {...{call,fixtures,office,match}} tracking={catalog.tracking}/></div>}
    {visitedSeason&&<div hidden={view!=='season'}><Season key={catalog.snapshot} {...{call,office}} active={view==='season'}/></div>}
  </div>
}

type ReportProps=Props&{call:Call,tracking:number[],area:Area,fixtures:Fixture[],match:Fixture,pick:(id:number)=>void,switchReport:(area:Area)=>void}
function Report({call,office,area,fixtures,match,pick,switchReport,decisions,tracking}:ReportProps){
  const [mid,opponent,date,source]=match
  const [side,chooseSide]=useState(area==='opposition'?1:0)
  const [players,setPlayers]=useState<Player[]>([])
  const [rosterError,setRosterError]=useState('')
  const [selected,select]=useState<number[]>([])
  const [ids,setIds]=useState(area==='trends'?fixtures.slice(0,4).map(f=>f[0]):[mid])
  const [notes,setNotes]=useState<string[]>([])
  const [slots,setSlots]=useState([['DL','DL'],['DC','DC']])
  const [focus,inspect]=useState<Reference>()
  const [result,display]=useState<any>(),[error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const form=useRef<HTMLFormElement>(null),active=useRef<AbortController | undefined>(undefined)
  const squad=area==='recruitment'||area==='cover',memory=area==='memory'
  const timed=!squad&&!memory,split=['change','exits'].includes(area)
  const team=['trends','creation','combinations','spacing'].includes(area)
  const linked=area==='combinations'||area==='spacing'
  const compare=area==='creation'||area==='opposition'
  const needsRoster=source==='events' && (linked||compare&&ids.length===1)
  const hasRoster=needsRoster&&players.length>0
  const canFilter=area==='trends'||ids.length>1||source==='events'
  const maxCount=area==='trends'?10:4
  const matchNames=Object.fromEntries(fixtures.map(f=>[f[0],f[1]+' · '+day(f[2])]))
  const playerNames=Object.fromEntries(players.map(p=>[p[0],p[1]]))
  const reviews=office.reviews.decisions.filter(d=>fixtures.some(f=>f[0]===d.match))
  const {club}=office.profile
  function reset(){
    active.current?.abort()
    setBusy(false);display(undefined);setError('');inspect(undefined)
  }
  function run(event?:FormEvent){
    event?.preventDefault()
    if(!form.current)return
    reset()
    const data=new FormData(form.current)
    const field=(key:string)=>String(data.get(key)??'').trim()
    const request:Record<string,unknown>={area}
    if(timed){
      if(!ids.length){setError('Select at least one match.');return}
      request.matches=ids
      if(team)request.side=side
      for(const key of ['start','end','state','split','competition','phase']){
        if(field(key))request[key]=field(key)
      }
      if(hasRoster && selected.length)request.players=selected
      if(linked&&source==='events'&&selected.length<(area==='spacing'?3:2)){
        setError(area==='spacing'?'Select three different players.':'Select two or three different players.');return
      }
    }else if(memory){
      if(!notes.length)return
      request.notes=true
      request.decisionIds=notes
      request.matches=[...new Set(reviews.filter(d=>notes.includes(d.id)).map(d=>d.match))]
    }else if(area==='recruitment'){
      request.role=field('role')
      if(field('budget'))request.budget=Number(field('budget'))
      const age=[Number(field('minAge')),Number(field('maxAge'))]
      if(age[0]>age[1]){setError('Minimum age must be at or below maximum age.');return}
      request.age=age
    }else request.slots=slots
    const controller=new AbortController()
    active.current=controller
    setBusy(true)
    call('query',{request},controller.signal).then(value=>{
      if(!controller.signal.aborted)display(value)
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  }
  useEffect(()=>{
    if(!needsRoster)return
    const controller=new AbortController()
    async function load(){
      const rows:Player[]=[]
      while(rows.length<=100){
        const page=await call<{players:Player[],total:number}>('evidence',{reference:{match:mid,side,offset:rows.length}},controller.signal)
        rows.push(...page.players)
        if(!page.players.length||rows.length>=page.total)break
      }
      if(controller.signal.aborted)return
      setPlayers(rows)
      // Resolve the demo attackers independently from each match roster.
      if(linked)select(attackingStarters(rows).slice(0,3).map(p=>p[0]))
    }
    load().catch(e=>{if(!controller.signal.aborted)setRosterError(e.message)})
    return ()=>controller.abort()
  },[needsRoster,mid,side,linked])
  const first=useRef(true)
  useEffect(()=>{
    if(first.current&&!memory&&(!needsRoster||hasRoster)){
      first.current=false
      run()
    }
  },[hasRoster,needsRoster,memory])
  useEffect(()=>()=>active.current?.abort(),[])
  function clearRoster(){setPlayers([]);select([]);setRosterError('')}
  function chooseMatches(next:number[]){
    clearRoster();setIds(next)
  }
  const options=(rows:Fixture[],limit:number)=><div className="an-options">
    {rows.map(([id,name,d,coverage])=><label key={id}><input type="checkbox" checked={ids.includes(id)}
      disabled={!ids.includes(id)&&ids.length>=limit} onChange={e=>chooseMatches(e.target.checked?[...ids,id]:ids.filter(n=>n!==id))}/>
      <span>{name} · {day(d)}</span><small>{sourceLabel[coverage]}</small></label>)}
  </div>
  const time=(label:string,name:string,value:string,required=true)=><label className="an-clock">{label}
    <input aria-label={label} name={name} defaultValue={value} pattern={clockPattern} placeholder={name==='split'&&split?'Auto':'MM:SS'}
      maxLength={8} required={required} title="Use HT, FT or MM:SS. Use 1@46:00 for first-half stoppage time."/></label>
  const toolbar=<div className="an-primary">
    <label>Report<select aria-label="Report" value={area} onChange={e=>switchReport(e.target.value as Area)}>
      {Object.entries(titles).map(([key,title])=><option key={key} value={key}>{title}</option>)}
    </select></label>
    {timed&&area!=='trends'&&<label>Match<select aria-label="Match" value={mid} onChange={e=>pick(Number(e.target.value))}>
      {fixtures.map(([id,n,d,c])=><option key={id} value={id}>{n} · {day(d)} · {area==='spacing'&&c==='events'?(tracking.includes(id)?'Tracking':'No tracking'):sourceLabel[c]}</option>)}
    </select></label>}
    {team&&canFilter&&<label className="an-team">Team<select value={side} onChange={e=>{clearRoster();chooseSide(Number(e.target.value))}}>
      <option value="0">{club}</option><option value="1">{ids.length>1||area==='trends'?'Opponents':opponent}</option>
    </select></label>}
    {split&&canFilter&&time('Split','split','',false)}
    {area==='spacing'&&canFilter&&<label>Phase<select name="phase"><option value="all">All phases</option>
      <option value="attack">Attacking</option><option value="defend">Defending</option><option value="recovery">Recovery</option></select></label>}
    {area==='trends'&&<label>Competition<select name="competition"><option value="">All competitions</option>
      {[...new Set(office.config.matches.map(m=>m.competition))].filter(Boolean).map(c=><option key={c}>{c}</option>)}</select></label>}
    {!memory&&(!timed||canFilter)&&<button className="act" type="submit" disabled={busy||needsRoster&&!hasRoster}>{busy?'Analysing…':'Run analysis'}<Icon id="right"/></button>}
  </div>
  return <>
    <form ref={form} className="an-controls box" onSubmit={run} onChange={reset}>
      {toolbar}
      {memory&&<div className="an-notes">
        <h2>Review past decisions</h2>
        {reviews.length?<><p>Choose up to three reviews for this report. Your selections stay in the local Office. Chat has no access to these notes.</p>
          <div className="an-options">{reviews.map(d=><label key={d.id}>
            <input type="checkbox" checked={notes.includes(d.id)} disabled={notes.length>=3&&!notes.includes(d.id)}
              onChange={e=>setNotes(e.target.checked?[...notes,d.id]:notes.filter(id=>id!==d.id))}/>
            <span>{matchNames[d.match]} · {d.question||'Match review'}</span></label>)}</div>
          <button className="act" disabled={!notes.length||busy} type="submit">Use selected reviews once</button></>:
          <><p>No saved reviews for these matches. Record a decision in Match Centre to compare it with a later finding.</p>
            <button type="button" className="act outline" onClick={decisions}>Open decisions</button></>}
      </div>}
      {area==='recruitment'&&<div className="an-primary an-more">
        <label>Striker profile<select name="role"><option value="physical">Physical</option><option value="link">Link play</option>
          <option value="runner">Runs in behind</option></select></label>
        <label className="an-clock">Min age<input type="number" name="minAge" defaultValue="15" min="0" max="100" required/></label>
        <label className="an-clock">Max age<input type="number" name="maxAge" defaultValue="60" min="0" max="100" required/></label>
        <label>Transfer budget (£)<input type="number" min="0" max="9999999999" name="budget" placeholder="Any fee"/></label>
      </div>}
      {area==='cover'&&<div className="an-more an-cover">
        <div className="an-positions">{slots.map((pair,i)=><div className="an-pair" key={i}>
          {pair.map((position,j)=><label key={j}>{j===0?'In possession':'Out of possession'}
            <select value={position} onChange={e=>setSlots(slots.map((s,k)=>k!==i?s:s.map((pos,l)=>l!==j?pos:e.target.value)))}>
              {positions.map(p=><option key={p}>{p}</option>)}</select></label>)}
          <button aria-label={'Remove position '+(i+1)} type="button" disabled={slots.length===1} onClick={()=>{reset();setSlots(slots.filter((_,j)=>i!==j))}}><Icon id="close"/></button>
        </div>)}</div>
        <button type="button" className="an-link" disabled={slots.length>=11} onClick={()=>{reset();setSlots([...slots,['MC','MC']])}}>Add position</button>
      </div>}
      {timed&&(canFilter||compare)&&<div className="an-more">
        {!!rosterError&&<p role="alert">{rosterError}</p>}
        {hasRoster&&<div className="an-primary an-player">
          {[0,1,2].map(i=><label key={i}>{'Player '+(i+1)}{!linked&&i===0?' · optional':''}
            <select value={selected[i]??''} disabled={i>selected.length} onChange={e=>{
              const n=Number(e.target.value),rows=selected.slice()
              if(n)rows[i]=n
              else rows.splice(i,1)
              select(rows)
            }}><option value="">{i===0&&!linked?'All players':'Choose player'}</option>
              {players.map(([id,name])=><option key={id} value={id} disabled={selected.includes(id)&&selected[i]!==id}>{name}</option>)}
            </select></label>)}
        </div>}
        {area==='trends'&&<details className="an-choose">
          <summary>{ids.length} matches selected · Change sample</summary>{options(fixtures,maxCount)}
        </details>}
        {compare&&<details className="an-choose">
          <summary>{ids.length>1?ids.length+' matches selected':'Compare with other matches'}</summary>
          <p>Compare up to four matches. Player filters apply to a single match.</p>
          {options(fixtures.filter(f=>f[0]!==mid),maxCount)}
        </details>}
        {canFilter&&<details className="an-time">
          <summary>Time range and score</summary>
          <div className="an-primary">{time('From','start','00:00')}{time('Until','end','FT')}{!split&&time('Split','split','',false)}
            <label>Score for {club}<select name="state"><option value="all">Any score</option>
              <option value="ahead">Ahead</option><option value="level">Level</option><option value="behind">Behind</option></select></label>
          </div>
          {split&&<p>Leave Split blank to compare halves when the range crosses half-time. Otherwise you’ll get one period.</p>}
          <p>Use HT for half-time, FT for full-time or a match time such as 53:00. For first-half stoppage time use 1@46:00.</p>
        </details>}
      </div>}
    </form>
    {error?<p className="an-message" role="alert">{error}</p>:result?
      <section className="an-report" aria-label={titles[area]}>
        <header className="an-heading">
          <Art name={club}/>
          <div><h2>{titles[area]}</h2><span>{squad?club:ids.length===1&&area!=='trends'&&!memory?
            club+' v '+opponent+' · '+day(date):result.selection.matches.map((id:number)=>matchNames[id]).join(' / ')}</span></div>
          <strong className={result.coverage==='observed'?'an-verified':''}>
            {result.coverage==='observed'?(squad?'Squad available':memory?'Selected reviews':'Replay available'):result.coverage}
          </strong>
        </header>
        <AnalyticsResults {...{area,result,inspect}} players={playerNames} matches={matchNames}/>
      </section>:(!memory||busy)&&!rosterError?<p className="an-message" role="status">{busy||needsRoster&&!hasRoster?
        'Opening report…':'Run analysis to update the report with your selection.'}</p>:null}
    {focus&&<SequenceDialog {...{call,club}} reference={focus} match={matchNames[focus.match]} close={()=>inspect(undefined)}/>}
  </>
}

function SequenceDialog({reference,call,club,match,close}:{reference:Reference,call:Call,club:string,match:string,close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [offset,page]=useState<number>(),[result,display]=useState<Sequence>(),[error,setError]=useState('')
  useEffect(()=>{dialog.current?.showModal()},[])
  useEffect(()=>{
    const req=new AbortController()
    display(undefined)
    call<Sequence>('evidence',{reference:{...reference,offset}},req.signal).then(data=>{
      if(!req.signal.aborted)display(data)
    }).catch(e=>{if(!req.signal.aborted)setError(e.message)})
    return ()=>req.abort()
  },[offset,reference,call])
  const outcome=(value?:string)=>value?.startsWith('not_completed')?'incomplete':value
  return <dialog className="an-sequence" ref={dialog} aria-labelledby="sequence-heading" onClose={close}>
    <div className="modalheader line"><h2 id="sequence-heading">Event sequence</h2>
      <button type="button" aria-label="Close sequence" onClick={()=>dialog.current?.close()}><Icon id="close"/></button>
    </div>
    <div className="an-seq-summary">{club} v {match} · Event {reference.event}</div>
    {error?<p role="alert" className="an-message">{error}</p>:!result?<p className="an-message">Looking up events…</p>:<>
      <ol>{result.actions.map(a=><li key={a.id} data-anchor={a.id===reference.event||undefined}>
        <time>{a.t}<small>H{a.p} · {a.score?.join('–')}</small></time>
        <div><strong>{a.n||'Unknown player'}{a.r?' → '+a.r:''}</strong>
          <span>{[a.side===0?club:match.split(' · ')[0],a.k,outcome(a.result),typeof a.xg==='number'?a.xg.toFixed(3)+' xG':'']
            .filter(Boolean).join(' · ').replaceAll('_',' ')}</span></div><small>#{a.id}</small>
      </li>)}</ol>
      {result.total>8&&<div className="an-pages line">
        <button className="an-link" onClick={()=>page(Math.max(0,result.offset-8))} disabled={!result.offset}>Earlier</button>
        <span>{result.offset+1}–{result.offset+result.actions.length} of {result.total}</span>
        <button className="an-link" disabled={result.offset+8>=result.total} onClick={()=>page(result.offset+8)}>Later</button>
      </div>}
    </>}
  </dialog>
}
