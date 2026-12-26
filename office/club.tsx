import {useEffect,useRef,useState} from 'react'
import {Check,day,Decision,evidence,Game,Match,Office,Rating,targetFor,venue} from './model'
import {HubMark,SkinPicker} from './skin'
import {paths} from './icons'
import {metric} from './evidence'
import {buildUpSummary} from './build-up'
import {attackRows,attackLimit} from './attack'

type Symbol=keyof typeof paths
export function Icon({id}:{id:Symbol}){
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24"><path d={paths[id]}/></svg>
}
// Neutral initials are generated locally for invented players and opponents.
const palettes=[['#eeab56','#262042'],['#f6878f','#381937'],['#b8b3ff','#211d55'],['#8cdce9','#153353'],['#b9d782','#1b3c39']]
const palette=(name:string)=>palettes[Array.from(name).reduce((n,c)=>n+c.charCodeAt(0),0)%palettes.length]
export function Art({name}:{name:string}){
  if(name==='Northbridge FC')return <img alt="" src="/badge.svg"/>
  const [ink,base]=palette(name)
  const letters=name.normalize('NFD').toUpperCase().split(/\s+/).map(w=>w[0]).join('').replace(/[^A-Z]/g,'').slice(0,2)
  const mark='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'+
    '<circle cx="24" cy="24" r="21" stroke="'+ink+'" stroke-width="3" fill="'+base+'"/>'+
    '<text x="24" y="30" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="17" fill="'+ink+'">'+letters+'</text></svg>'
  return <img alt="" src={'data:image/svg+xml,'+encodeURIComponent(mark)}/>
}
export type Page='Home'|'Inbox'|'Squad'|'Schedule'|'Match Centre'|'Analysis'|'Analytics'|'Tactical Room'|'Match plans'|'Decisions'
type Actions={
  page:Page,go:(p:Page)=>void,office:Office,game?:Game,loading:boolean,manual?:Decision,
  read:string[],markRead:(id:string)=>void,questions:Decision[],saved:Decision[],carried?:Check,plan:(c:Check)=>void,
  source:(d:Decision)=>void,fixture:(m:Match)=>void,notebook:()=>void
}
const dateText=(date:string)=>day(date,{day:'numeric',month:'short',year:'numeric'})
const links:[Page,Symbol][][]=[
  [['Home','Office'],['Inbox','inbox']],
  [['Squad','Squad'],['Schedule','Matchday'],['Match Centre','ball'],['Tactical Room','Tactical Room']],
  [['Analytics','Analysis'],['Analysis','Matchday'],['Match plans','plan'],['Decisions','filing']]
]
export function ClubHeader({office,page,go,questions,notebook,fixture,read}:Actions){
  const unread=questions.filter(q=>!read.includes(q.kind)).length
  const [expanded,toggle]=useState(false)
  const {club,timeline,today}=office.profile
  const next=office.config.fixtures.find(m=>!m.played)
  const menu=useRef<HTMLButtonElement>(null)
  const nav=useRef<HTMLElement>(null)
  useEffect(()=>{
    if(!expanded)return
    nav.current?.querySelector('button')?.focus()
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){toggle(false);menu.current?.focus()}}
    document.addEventListener('keydown',escape)
    return ()=>document.removeEventListener('keydown',escape)
  },[expanded])
  function change(p:Page){toggle(false);go(p)}
  return <div className="top">
    <div className="club">
      <Art name={club}/><span className="identity"><strong>{club}</strong><small>{timeline}</small></span>
    </div>
    <button className="mobile" ref={menu} aria-expanded={expanded} aria-controls="club-nav" aria-label="Menu" onClick={()=>toggle(!expanded)}><Icon id={expanded?'close':'menu'}/></button>
    {expanded&&<div className="scrim" onClick={()=>{toggle(false);menu.current?.focus()}}/>}
    <nav id="club-nav" ref={nav} aria-label="Club navigation" className={expanded?'expanded':''} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget)&&e.relatedTarget!==menu.current)toggle(false)}}>
      {links.map((section,i)=><div className="navgroup" key={i}>
        <div className="grouplabel">{['Manager','Club','Match preparation'][i]}</div>
        {section.filter(([label])=>label==='Analytics'?office.analytics:true).map(([label,icon])=><button key={label} aria-current={page===label?'page':undefined}
          aria-label={label==='Analysis'&&office.analytics?'Match history':label} onClick={()=>change(label)}>
            <Icon id={label==='Analysis'&&!office.analytics?'Analysis':icon}/>{label==='Analysis'&&office.analytics?'Match history':label}{label==='Inbox'&&unread>0&&<span className="count" title={unread+' unread reports'}>{unread}</span>}</button>)}
      </div>)}
      <div className="railend"><button onClick={()=>{toggle(false);notebook()}}><Icon id="notes"/>Notebook</button>
        <div className="wordmark"><HubMark/>FM ANALYTICS HUB</div>
      </div>
    </nav>
    <div className="ribbon">
      <div className="location"><h1>{page==='Analysis'&&office.analytics?'Match history':page}</h1><span>{page==='Home'?'Manager’s Office':club+' · '+timeline}</span></div>
      <SkinPicker/>
      <div className="cal"><Icon id="Matchday"/><div><strong>{day(today,{weekday:'long'})}</strong><span>{dateText(today)}</span></div></div>
      {page==='Inbox'&&next?<button className="advance" onClick={()=>fixture(next)}>Next match <Icon id="next"/></button>:
        <button className="advance" onClick={()=>change('Inbox')}>Go to inbox <Icon id="next"/></button>}
    </div>
  </div>
}
function CardTitle({title,icon,action,label}:{title:string,icon:Symbol,action?:()=>void,label?:string}){
  return <div className="card-title"><Icon id={icon}/><h2>{title}</h2>
    {action?<button onClick={action}>{label}<Icon id="right"/></button>:<span>{label}</span>}</div>
}
function Scoreboard({ctx,next}:{ctx:Actions,next?:Match}){
  const {office,fixture,game,loading,go}=ctx
  const {club}=office.profile
  const match=next||office.config.matches.at(-1)
  if(!match)return <section className="box"><CardTitle title={next?'Next match':'Last match'} icon="ball"/><p className="empty">No fixture available.</p></section>
  const home=match.venue!=='A'
  const last=office.form?.find(f=>f.match===match.match)
  const score=next?undefined:game?.score??(last?[last.forGoals,last.againstGoals]:undefined)
  const team=(name:string)=><div className="side"><Art name={name}/><strong>{name}</strong></div>
  return <section className={'box scoreboard '+(next?'fixture':'last')}>
    <CardTitle title={next?'Next match':'Last match'} icon={next?'Matchday':'ball'} label={match.competition}/>
    <div className="result" data-cover={!next&&match.match===8104?'vale':undefined}>
      {team(home?club:match.opponent)}
      <div className="tally">{score?<strong>{score[home?0:1]} <em>–</em> {score[home?1:0]}</strong>:<strong>{next?'v':loading?'…':'–'}</strong>}
        <span>{day(match.date,{weekday:'short',day:'numeric',month:'short'})}</span></div>
      {team(home?match.opponent:club)}
    </div>
    <div className="short-date">{day(match.date,{weekday:'short',day:'numeric',month:'short'})} · {venue(match.venue)}</div>
    <button className="strip" onClick={()=>fixture(match)}>{next?'Pre-match briefing':'Open Match Centre'} <Icon id="right"/></button>
  </section>
}
function Shirt({name}:{name:string}){
  const [base,trim]=palette(name)
  return <svg className="shirt" aria-hidden="true" viewBox="0 0 40 38">
    <path d="M14 3L6 6 1 16l8 4 2-4v19h18V16l2 4 8-4-5-10-8-3q-6 7-12 0Z" fill={base} stroke="#ffffff55" strokeWidth=".7"/>
    <path d="M14 3q6 8 12 0M2 15l8 4m20 0 8-4" fill="none" stroke={trim} strokeWidth="2.5"/>
    <path d="M11 12v22h18V12l-3 20H14Z" fill="#0a163026"/>
  </svg>
}
function Form({ctx}:{ctx:Actions}){
  const {office,fixture,go}=ctx
  const games=(office.form||[]).flatMap(f=>{
    const m=office.config.matches.find(m=>m.match===f.match)
    return m?[{...f,m}]:[]
  })
  return <section className="box form-card"><CardTitle title="Team form" icon="form" label={games.length===1?'Last match':games.length?'Last '+games.length+' matches':''}/>
    {games.length?<div className="form-line">{games.map(({m,forGoals:f,againstGoals:a})=>{
      const result=f===a?'D':f>a?'W':'L'
      return <button key={m.match} aria-label={'Form · '+m.opponent+' · '+result+' '+f+'–'+a}
        title={m.opponent+' · '+day(m.date)} onClick={()=>fixture(m)}>
        <Shirt name={m.opponent}/><span>{m.opponent.slice(0,3).toUpperCase()}</span><b className={'outcome '+result}>{result} {f}–{a}</b></button>
    })}</div>:<p className="empty">Team form unavailable for this snapshot.</p>}
    <button className="strip" onClick={()=>go('Schedule')}>View schedule <Icon id="right"/></button>
  </section>
}
export function Ratings({ratings,full=false}:{ratings:Rating[],full?:boolean}){
  return <table className="rating-table"><thead><tr><th>Player</th><th>Min</th><th>G</th><th>A</th><th>Rat</th></tr></thead>
    <tbody>{ratings.slice().sort((a,b)=>b.rating-a.rating).slice(0,full?ratings.length:5).map(r=>
      <tr key={r.name}><td><div><Art name={r.name}/>{r.name}</div></td><td>{r.minutes}</td><td>{r.goals||'–'}</td><td>{r.assists||'–'}</td>
        <td><b className={r.rating>=7?'good':'average'}>{r.rating.toFixed(2)}</b></td></tr>)}</tbody></table>
}
function MatchPanel({ctx}:{ctx:Actions}){
  const {office,go,game,fixture}=ctx
  return <aside className="rightcolumn">
    <section className="box">
      <CardTitle title="Player ratings" icon="Squad" label="Squad" action={()=>go('Squad')}/>
      {office.ratings?.length?<Ratings ratings={office.ratings}/>:<p className="empty">No ratings for this match.</p>}
    </section>
    <section className="box up">
      <CardTitle title="Fixtures" icon="Matchday" label="Schedule" action={()=>go('Schedule')}/>
      {office.config.fixtures.filter(m=>!m.played).slice(0,5).map((m,i)=>
        <button className="fixture-link" key={i} onClick={()=>fixture(m)}><span>{day(m.date)}</span><Art name={m.opponent}/><strong>{m.opponent}</strong><small>{m.venue}</small><Icon id="right"/></button>)}
    </section>
    {game?.formation&&<div className="system"><Icon id="Tactical Room"/>Last starting shape <b>{game.formation}</b></div>}
  </aside>
}
function Comparison({d,game}:{d:Decision,game:Game}){
  const m=evidence(game,d)!
  const pair=metric(d,m)
  const [a,b]=m.halves.map(h=>h.values)
  const key=d.kind==='ten'?'Shots':d.kind==='nine'?'Receptions':'Possible losses'
  const receptions=m.halves.flatMap(h=>h.values['Final-third receptions']?.events||[])
  const goal=m.examples.find(x=>x.label==='Reception → goal')?.e
  const build=d.kind==='feet'?buildUpSummary(m):undefined
  const measures=build?build.rows:d.kind==='nine'?attackRows(m):[[key,a[key].unit,b[key].unit],[pair.label,...pair.values]]
  if(d.kind==='ten')measures.splice(1,0,['xG',a.xG.unit?.toFixed(2)??'–',b.xG.unit?.toFixed(2)??'–'])
  return <>
    <table className="half-table"><thead><tr><th>{d.kind==='ten'?game.opp:'Team comparison'}</th><th>1st half</th><th>2nd half</th></tr></thead>
      <tbody>{measures.map(([name,x,y])=><tr key={name}><td>{name}</td><td>{x??'–'}</td><td>{y??'–'}</td></tr>)}</tbody>
    </table>
    {d.kind==='nine'&&attackLimit(m)&&<p className="muted">{attackLimit(m)}</p>}
    {d.kind==='nine'&&<div className="partnership">{d.subjects.map(id=>{
      const player=game.control.rosters[0].find(p=>p.id===id)
      return player&&<div key={id}><Art name={player.name}/><strong>{player.name}</strong></div>
    })}</div>}
    {build?.reason&&<p className="muted">{build.reason}</p>}
    {d.kind==='feet'&&<div className="exits">{m.halves.map((h,i)=>{
      const attempts=h.values['Completed exits']
      return <div key={i}><span>{i?'2nd half':'1st half'} · Completed exits</span>
        <div>{Array.from({length:attempts.denominator||0},(_,j)=><i key={j} className={j<(attempts.unit||0)?'completed':''}/>)}</div></div>
    })}</div>}
    {d.kind==='ten'&&<div className="receive">
      <div className="field-caption"><strong>{game.control.rosters[1].find(p=>p.id===d.subjects[0])?.name} · Final third</strong><span><i/>1st <i/>2nd</span></div>
      <svg viewBox="0 0 440 196" role="img" aria-label={receptions.length+' receptions. '+(goal?'The goal sequence begins at '+goal.t+'.':'')}>
        <defs><pattern id="turf" width="80" height="196" patternUnits="userSpaceOnUse"><rect width="80" height="196" fill="#166553"/><rect width="40" height="196" fill="#1c705b"/></pattern></defs>
        <rect width="440" height="196" fill="url(#turf)"/>
        <g stroke="#d4f4db" strokeOpacity=".58" strokeWidth="1.3" fill="none">
          <path d="M10 196V16H430V196M95 16V118H345V16M163 16V50H277V16M197 16V6H243V16M175 118Q220 159 265 118M10 23a7 7 0 0 0 7-7M423 16a7 7 0 0 0 7 7"/>
          <circle cx="220" cy="84" r="1.8" fill="white"/></g>
        {receptions.map(e=><g key={e.id} transform={'translate('+(10+e.b[1]*4.2)+' '+(16+(100-e.b[0])*5.1)+')'}>
          <title>{e.t} · {e.n} to {e.r}</title>
          {e===goal&&<><circle r="15" fill="#e7ff7088"/><circle r="11" fill="none" stroke="#f4ff8a" strokeWidth="1.5"/><path d="M9 -8l28-23h16" fill="none" stroke="#ecff85"/><rect x="40" y="-42" width="56" height="22" rx="3" fill="#112338"/><text x="68" y="-26" textAnchor="middle" fill="#e7ff8c" fontSize="14" fontWeight="700">{e.t}</text></>}
          <circle r="5.2" fill={e.p===1?'#146251':'#f4fa7b'} stroke={e.p===1?'white':'#1f453c'} strokeWidth="2.1"/>
        </g>)}
      </svg>
    </div>}
  </>
}
const departments={ten:'Opposition analysis',nine:'Attacking analysis',feet:'Build-up analysis',manual:'Notebook'}
function Inbox({ctx}:{ctx:Actions}){
  const {questions,office,game,carried,plan,source,go,page,loading,notebook,manual}=ctx
  const [selected,setSelected]=useState('')
  const {read,markRead}=ctx
  const target=carried&&targetFor(carried,office)
  const parent=carried&&office.reviews.decisions.find(d=>d.id===carried.parent)
  const focus=questions.find(q=>q.kind===selected)
  const isPlan=!!parent&&!focus
  const current=focus||questions[0]
  const story=useRef<HTMLElement>(null)
  const last=office.config.matches.at(-1),previous=office.config.matches.at(-2)
  const totals=!loading&&!game&&last?office.form?.find(f=>f.match===last.match)?.stats:undefined
  const activeReport=isPlan?undefined:current?.kind
  useEffect(()=>{if(activeReport)markRead(activeReport)},[activeReport])
  const choose=(id:string)=>{
    setSelected(id)
    if(window.innerWidth<761)requestAnimationFrame(()=>{story.current?.focus({preventScroll:true});story.current?.scrollIntoView({block:'start'})})
  }
  const m=game&&current&&evidence(game,current)
  const decisive=m?.examples.find(example=>example.label.includes('goal'))
  const [first,second]=m?.halves.map(h=>h.values)||[]
  return <section className="box inbox qs">
    <CardTitle title="Inbox" icon="inbox" label={page==='Home'?questions.filter(q=>!read.includes(q.kind)).length+' unread':'Back to home'} action={page==='Home'?undefined:()=>go('Home')}/>
    <div className="mail">
      <div className="threads">
        <div className="thread-day">{day(office.config.today,{weekday:'long',day:'numeric',month:'short'})}</div>
        {parent&&<button className="thread" aria-pressed={isPlan} onClick={()=>choose('plan')}>
          <span>Manager’s notes</span><b>{target?.opponent||(carried?.finding&&carried.fixture.date>office.config.today?'Later fixture':'Check fixture')} · {carried?.finding?'Finding saved':target?.played?'Review observation':'Match plan'}</b><small>{parent.verdict||'Saved decision'}</small></button>}
        {parent&&manual&&parent.match!==manual.match&&<button className="thread" onClick={()=>source(manual)}>
          <span>Last match</span><b>Write a review</b><small>{office.config.matches.at(-1)?.opponent}</small></button>}
        {questions.map(q=><button key={q.kind} aria-pressed={!isPlan&&current===q} className="thread" onClick={()=>choose(q.kind)}>
          <span>{departments[q.kind]}{!read.includes(q.kind)&&(isPlan||current!==q)&&<i/>}</span><b>{q.question}</b>
          <small>{game?.opp} · {office.config.matches.at(-1)?.competition}</small>
        </button>)}
        {!questions.length&&!parent&&(totals&&last?<button className="thread" aria-pressed="true" onClick={()=>choose('result')}>
          <span>Match analysis</span><b>{last.opponent} · Full-time report</b><small>{last.competition}</small></button>:
          <p className="empty">{loading?'Opening match data…':'No new reports.'}</p>)}
      </div>
      <article className="reader hero" ref={story} tabIndex={-1}>
        {isPlan&&parent&&carried?<><span className="byline"><Icon id="plan"/>Manager’s notes · {day(carried.fixture.date)}</span>
          <h2>{target?(target.played?'What happened against ':'What to watch against ')+target.opponent:carried.finding&&carried.fixture.date>office.config.today?'Finding from a later report':'Check the fixture link'}</h2>
          <p className="observation">{carried.finding??carried.check}</p>
          {carried.finding&&<div className="origin"><span>What you planned to watch</span><b>{carried.check}</b></div>}
          <div className="origin"><span>Original decision · {parent.verdict||'No verdict'}</span><b>{parent.question}</b></div>
          <button className="act" onClick={()=>plan(carried)}>{carried.finding?'View finding':target?.played?'Review observation':'Open match plan'}<Icon id="right"/></button>
          <button className="source-link" onClick={()=>source(parent)}>{office.config.matches.find(x=>x.match===parent.match)?.opponent||'Original'} {parent.kind==='manual'?'review':'evidence'} <Icon id="right"/></button>
        </>:game&&current&&m?<><span className="byline"><Icon id="Analysis"/>{departments[current.kind]} · {day(game.date)}</span>
          <h2>{current.question}</h2>
          <p>{current.kind==='ten'?<>{game.opp} took <b>{first.Shots.unit} shots</b> before the break and <b>{second.Shots.unit}</b> after. {decisive&&<>A reception at <b>{decisive.e.t}</b> led to a goal.</>}</>:
            current.kind==='nine'?'Compare the striker’s receptions per 90 with passes in both directions per 90 minutes together. Playing times are estimates.':'Compare passes out of our third with the danger after a possible turnover. Danger means a final-third action or shot within 15 seconds.'}</p>
          <Comparison d={current} game={game}/>
          <button className="act" onClick={()=>source(current)}>Review the evidence<Icon id="right"/></button>
          {office.analytics&&<button className="source-link" onClick={()=>go('Analytics')}>Analyse recent matches<Icon id="right"/></button>}</>:
          <>{totals&&last?<><span className="byline"><Icon id="Analysis"/>Match analysis · {day(last.date)}</span>
              <h2>{last.opponent} · {venue(last.venue)}</h2>
              <table className="half-table" aria-label="Verified match totals">
                <thead><tr><th>Full time</th><th>{office.profile.club}</th><th>{last.opponent}</th></tr></thead>
                <tbody>{(['shots','onTarget','xg'] as const).map((k,i)=><tr key={k}><td>{['Shots','On target','xG'][i]}</td>
                  {totals.map((t,j)=><td key={j}>{k==='xg'?t.xg.toFixed(2):t[k]}</td>)}</tr>)}</tbody>
              </table>
              <p>These totals come from the match report. The replay is incomplete, so there’s no event comparison. You can still record what you saw.</p>
              {ctx.office.analytics&&<button className="source-link" onClick={()=>go('Analytics')}>Analyse recent matches<Icon id="right"/></button>}
              {previous&&<button className="source-link" onClick={()=>ctx.fixture(previous)}>Previous match · {previous.opponent}<Icon id="right"/></button>}
            </>:<><h2>{loading?'Opening the replay…':'Review your notebook'}</h2>
              <p>{loading?'Checking match events.':game?'There aren’t enough match events to compare both halves.':'No supported replay for the latest fixture.'}</p></>}
            {manual&&<button className="act" onClick={()=>source(manual)}>Write a review<Icon id="right"/></button>}
            <button className={manual?'source-link':'act'} onClick={()=>ctx.saved.length?go('Decisions'):notebook()}>{ctx.saved.length?'Saved reviews':'Open notebook'}</button></>}
      </article>
    </div>
  </section>
}
export function Dashboard({ctx}:{ctx:Actions}){
  const next=ctx.office.config.fixtures.find(f=>!f.played)
  return <div className={'dashboard '+(ctx.page==='Inbox'?'inbox-only':'')}>
    {ctx.page==='Home'&&<div className="annual-mast"><span>Football Annual</span><small>{ctx.office.profile.club} · {dateText(ctx.office.profile.today)}</small></div>}
    {ctx.page==='Home'&&<div className="matchrow"><Scoreboard ctx={ctx}/>
      {next?<Scoreboard ctx={ctx} next={next}/>:<div className="box"><p className="empty">No upcoming fixture in this snapshot.</p></div>}
      <Form ctx={ctx}/></div>}
    <div className="workrow"><Inbox key={ctx.carried?.parent||'new'} ctx={ctx}/>
      {ctx.page==='Home'&&<MatchPanel ctx={ctx}/>}</div>
  </div>
}
