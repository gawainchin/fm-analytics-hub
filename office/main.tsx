import {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {api,scoped,briefing,Check,day,Decision,draftReview,evidence,Game,Match,Office,suggestions,targetFor,venue} from './model'
import {Carry,Notebook,Plan} from './forms'
import {metric,Review} from './evidence'
import type {StaffDraft} from './staff'
import {MatchCentre} from './match-centre'
import {Art,ClubHeader,Dashboard,Icon,Page,Ratings} from './club'
import './office.css'
import './classic.css'
import {Analytics} from './analytics'
import {Decisions} from './release'

import {HubMark,SkinPicker} from './skin'
import './skins.css'

type Panel={title:string,match?:Match,d?:Decision,c?:Check,returnTo?:Check,draft?:string,goalId?:number,suggestion?:StaffDraft}
const arrow=<span className="end"><Icon id="right"/></span>

function Teams({m,club}:{m:Match,club:string}){
  const team=(name:string)=><div><Art name={name}/><b>{name}</b></div>
  return <div className="vs">{team(m.venue==='A'?m.opponent:club)}<div className="mid">VS</div>{team(m.venue==='A'?club:m.opponent)}</div>
}
function useGame(office:Office,id?:number){
  const {scope}=office.config,generation=office.refresh?.generation
  const [record,setRecord]=useState<{id:number,g?:Game}>()
  useEffect(()=>{
    if(!id)return
    let active=true
    api<Game>(scoped(scope,'matches/'+id),'GET',undefined,generation).then(g=>{if(active)setRecord({id,g})}).catch(()=>{if(active)setRecord({id})})
    return ()=>{active=false}
  },[scope,id,generation])
  return {game:record?.id===id?record?.g:undefined,loading:!!id&&record?.id!==id}
}

const demoScope='demo:northbridge'
function App(){
  const [initial,setInitial]=useState<Office>()
  const [failed,setFailed]=useState(false)
  async function load(){
    setFailed(false)
    try{
      const state=await api<Office>(scoped(demoScope,'office'))
      if([state.config.scope,state.reviews.scope,state.profile.scope].some(scope=>scope!==demoScope))throw Error()
      setInitial(state)
    }catch{setFailed(true)}
  }
  useEffect(()=>{void load()},[])
  if(!initial)return <main className="wrap intro"><HubMark/><h1>FM Analytics Hub · Northbridge FC</h1>
    {failed?<><p role="alert">Couldn’t open the demo. Check that the local server is running.</p>
      <button className="act" onClick={()=>void load()}>Try again</button></>:<p role="status">Opening the demo…</p>}</main>
  return <Desk initial={initial}/>
}

function Desk({initial}:{initial:Office}){
  const [office,setOffice]=useState(initial),[panel,setPanel]=useState<Panel>()
  const [notice,setNotice]=useState('')
  const {profile,config,reviews}=office
  const {club,scope}=profile
  const modal=useRef<HTMLDialogElement>(null)
  const latest=office.config.matches.at(-1)
  const [page,setPage]=useState<Page>('Home')
  const [matchId,choose]=useState(latest?.match)
  const selected=config.matches.find(f=>f.match===matchId)??latest
  const centreReplay=useGame(office,page==='Match Centre'&&selected!==latest?selected?.match:undefined)
  const {game,loading}=useGame(office,latest?.match)
  const requested=panel?.d?.match??panel?.match?.match
  const other=useGame(office,requested!==latest?.match?requested:undefined)
  const current=requested&&requested!==latest?.match?other:{game,loading}
  function close(){
    modal.current?.close()
    setPanel(undefined)
  }
  function open(p?:Panel){
    setAtVerdict(false)
    if(!p)modal.current?.close()
    setPanel(p)
    if(!p)window.scrollTo(0,0)
  }
  async function refresh(message=''){
    try{
      const state=await api<Office>(scoped(scope,'office'))
      if(state.config.scope!==scope||state.reviews.scope!==scope)throw Error()
      if(state.profile.scope!==scope||state.refresh?.generation!==office.refresh?.generation)throw Error()
      setOffice(state);setNotice(message);open();go('Home')
    }catch{
      throw Error('Saved locally. Reopen the Office to load the latest version.')
    }
  }
  useEffect(()=>{
    const dialog=modal.current
    if(panel&&dialog){
      if(!dialog.open)dialog.showModal()
      dialog.scrollTop=0;dialog.querySelector<HTMLButtonElement>('.close')?.focus()
    }
  },[panel])
  useEffect(()=>{
    if(!panel?.suggestion||!current.game)return
    const input=modal.current?.querySelector<HTMLTextAreaElement>('#watch')
    input?.focus({preventScroll:true})
    input?.closest('section')?.scrollIntoView({block:'start'})
  },[panel,current.game])
  const upcoming=config.fixtures.filter(m=>!m.played), next=upcoming[0]
  const questions=game?suggestions(game):[]
  const manual=!loading&&!questions.length&&latest?.match&&!latest.ambiguous&&next&&!next.ambiguous&&
    config.matches.filter(m=>m.match===latest.match).length===1&&next.date>latest.date
    ?draftReview(latest.match,'manual',[],''):undefined
  const saved=reviews.decisions.slice().reverse()
  const checks=reviews.followups.slice().reverse()
  const played=checks.filter(c=>targetFor(c,office)?.match===latest?.match&&latest?.match)
  const carried=played.find(c=>!c.finding)??checks.find(c=>targetFor(c,office)===next&&next)??played[0]??checks[0]
  const [read,setRead]=useState<string[]>([])
  function markRead(id:string){
    setRead(previous=>previous.includes(id)?previous:[...previous,id])
  }
  function go(p:Page){
    setPage(p)
    window.scrollTo(0,0)
  }
  function source(d:Decision,returnTo?:Check,draft?:string,goalId?:number,suggestion?:StaffDraft){
    const m=config.matches.find(m=>m.match===d.match)
    open({title:m?m.opponent+' · '+day(m.date):'Saved evidence',d,returnTo,draft,goalId,suggestion})
  }
  function plan(c:Check){open({title:targetFor(c,office)?.played||c.finding?'Post-match review':'Match plan',c,draft:panel?.returnTo===c?panel.draft:undefined,d:reviews.decisions.find(d=>d.id===c.parent)})}
  function fixture(m:Match){
    if(m.played&&m.match){
      choose(m.match)
      go('Match Centre')
    }else open({title:m.played?'Match review':'Pre-match briefing',match:m})
  }
  function fixtures(list:Match[]){
    return list.map((m,i)=><button className="row" key={i} onClick={()=>m.played?open({title:'Match review',match:m}):fixture(m)}>
      <span className="day">{day(m.date)}</span><Art name={m.opponent}/><b className="grow">{m.opponent}</b><span className="chip">{m.venue}</span>{arrow}</button>)
  }
  function questionRows(g:Game,list:Decision[]){
    return list.map(d=>{
      const m=evidence(g,d)!,{label,values}=metric(d,m)
      return <button className="row" key={d.kind} onClick={()=>source(d)}>
        <span className={'tile '+(d.kind==='nine'?'pale':d.kind==='feet'?'warm':'')}><Icon id={d.kind==='ten'?'shield':d.kind==='nine'?'Squad':'pass'}/></span>
        <span className="grow"><b>{d.question}</b><span className="desc">{label}<span className="narrow"> · {values.join(' → ')}</span></span></span>
        <span className="pair">{values[0]}<em>→</em>{values[1]}<small>1st vs 2nd half</small></span>{arrow}</button>
    })
  }
  function savedRows(){
    return saved.map(d=><button className="row" key={d.id} onClick={()=>source(d)}><span className="tile"><Icon id="Tactical Room"/></span>
      <span className="grow"><b>{d.question}</b><span className="desc">{config.matches.find(m=>m.match===d.match)?.opponent||'Saved review'} · {d.verdict||'No verdict'}</span></span>{arrow}</button>)
  }
  function checkRows(rows:Check[]){
    return rows.map((c,i)=><button className="row" key={i} onClick={()=>plan(c)}><span className="grow"><b>{c.check}</b>
      <span className="desc">{targetFor(c,office)?.opponent||'Check fixture link'} · {c.fixture.date}{c.finding?' · Finding saved':''}</span></span>{arrow}</button>)
  }
  function content(p:Panel){
    if(p.c&&p.d)return <Plan office={office} c={p.c} d={p.d} draft={p.draft} source={text=>source(p.d!,p.c,text)} refresh={refresh}/>
    if(p.d?.kind==='manual'&&!p.d.id&&next&&manual)
      return <Carry office={office} d={p.d} next={next} refresh={refresh}/>
    if(p.d)return <div className="review-layout"><div><Review club={club} d={p.d} goalId={p.goalId} {...current}/></div>
      {p.d.id?checkRows(checks.filter(c=>c.parent===p.d!.id)):next&&!next.ambiguous&&current.game&&<Carry suggestion={p.suggestion} office={office} d={p.d} next={next} refresh={refresh}/>}</div>
    if(p.match){
      const m=p.match, b=briefing(m,office)
      return <><Teams club={club} m={m}/><p>{m.competition} · {m.date} · {venue(m.venue)}</p>
        {checkRows(checks.filter(c=>targetFor(c,office)===m))}
        {m.played?current.game?<><h3>{club} {current.game.score.join(' – ')} {m.opponent}</h3>{questionRows(current.game,suggestions(current.game))}</>:<p className="hint">{current.loading?'Opening replay…':'Replay unavailable for this fixture.'}</p>:
          b?<><h3>Across {b.detailed_matches} recorded matches</h3><p>Starting shapes · {b.observed_starts}</p>
            <table><thead><tr><th>Measure</th><th>For</th><th>Against</th></tr></thead><tbody>
            <tr><td>Goals</td><td>{b.goals_for}</td><td>{b.goals_against}</td></tr><tr><td>Shots</td><td>{b.shots_for}</td><td>{b.shots_against}</td></tr>
            <tr><td>xG</td><td>{b.xg_for}</td><td>{b.xg_against}</td></tr></tbody></table></>:<p className="hint">No scouting sample for this fixture.</p>}</>
    }
    if(p.title==='Notebook')return <Notebook office={office}/>
    if(p.title==='Match plans')return <><h2>Match plans</h2>{checks.length?checkRows(checks):<p>No observations carried forward yet. Review a question in the inbox to create a plan.</p>}</>
    if(p.title==='Schedule')return <><h2>Upcoming fixtures</h2>{fixtures(upcoming)}</>
    if(p.title==='Decisions')return <Decisions office={office} open={d=>source(d)}/>
    if(p.title==='Squad'&&office.ratings?.length)return <><h2>{club} against {latest?.opponent}</h2><p>Match ratings · {latest&&day(latest.date)}</p><Ratings ratings={office.ratings} full/></>
    if(p.title==='Squad')return game?<><h2>{club} against {game.opp}</h2><p>Estimated minutes in the latest replay · {day(game.date)}</p>
      {game.control.rosters[0].map(r=><div className="row" key={r.id}><b className="grow">{r.name}</b>{r.off-r.on} min</div>)}</>:<p>Squad replay unavailable.</p>
    if(p.title==='Analysis')return <><h2>Recent matches</h2><p>Choose a match to inspect its available comparisons.</p>{fixtures(config.matches.slice().reverse())}</>
    return <><h2>Saved decisions</h2>{saved.length?savedRows():<p>No decisions saved yet.</p>}<h3>Latest questions</h3>{game?questionRows(game,questions):<p>Replay unavailable.</p>}</>
  }
  const deciding=panel?.d&&panel.d.kind!=='manual'&&!panel.d.id&&!panel.c&&next&&!next.ambiguous&&current.game
  const [atVerdict,setAtVerdict]=useState(false)
  function trackVerdict(){
    const dialog=modal.current
    const form=dialog?.querySelector('.decision-form')
    if(dialog&&form)setAtVerdict(form.getBoundingClientRect().top<dialog.getBoundingClientRect().top+dialog.clientHeight/2)
  }
  function jumpToVerdict(){
    if(atVerdict){
      modal.current?.scrollTo(0,0)
      modal.current?.querySelector<HTMLElement>('.review-layout h2')?.focus({preventScroll:true})
      return
    }
    const first=modal.current?.querySelector<HTMLButtonElement>('.seg button')
    first?.focus({preventScroll:true})
    first?.closest('section')?.scrollIntoView({block:'start'})
  }
  const ctx={page,go,office,game,loading,questions,manual,read,markRead,saved,carried,plan,source,fixture,
    notebook:()=>open({title:'Notebook'})}
  return <><ClubHeader {...ctx}/><main className="workspace">
    <div className="mobile-skin"><span><HubMark/>FM Analytics Hub</span><SkinPicker/></div>
    <div className="demo-strip"><strong>Fictional demo</strong><span>{profile.manager} · {club}</span><span>Notes stay on this device</span></div>
    {office.backupWarning&&<div role="alert" className="veto">Your notes are saved locally. Automatic backup failed. Download a copy from Notebook.</div>}
    {notice&&<div role="status" className="notice line">{notice}<button aria-label="Dismiss" onClick={()=>setNotice('')}><Icon id="close"/></button></div>}
    {page==='Analytics'&&office.analytics?<Analytics office={office} decisions={()=>go('Decisions')}/>:page==='Home'||page==='Inbox'?<Dashboard ctx={ctx}/>:page==='Match Centre'?
      <MatchCentre office={office} match={selected} choose={choose} open={(d,id,suggestion)=>source(d,undefined,undefined,id,suggestion)} fixture={fixture}
        plan={plan} manual={selected===latest?manual:undefined} {...(selected===latest?{game,loading}:centreReplay)}/>:
      <section className="box body department">{content({title:page})}</section>}
    <footer className="line"><span>{club} · {profile.timeline} · Local snapshot · {config.today}</span><button onClick={ctx.notebook}>Demo notebook</button></footer>
    <dialog onScroll={trackVerdict} className={deciding?'deciding':''} ref={modal} aria-labelledby="panel-title" onCancel={e=>{e.preventDefault();close()}}>
      <div className="modalheader line"><div className="over" id="panel-title">{panel?.title}</div>
        {deciding&&<button className="jump" onClick={jumpToVerdict}>{atVerdict?'Evidence ↑':'Your verdict ↓'}</button>}
        {panel?.returnTo&&<button className="back-plan" onClick={()=>plan(panel.returnTo!)}>Back to plan</button>}
        <button className="close" aria-label="Close" onClick={close}><Icon id="close"/></button></div>
      {panel&&<div className="dialog-skin"><SkinPicker/></div>}
      <div className="body">{panel&&content(panel)}</div>
    </dialog>
  </main></>
}
createRoot(document.getElementById('root')!).render(<App/>)
