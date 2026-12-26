import {useState} from 'react'
import {point,timeline} from '../review_model.js'
import {Art,Icon} from './club'
import {Check,day,Decision,evidence,Event,Game,Match,Office,suggestions,targetFor,venue} from './model'
import {metric,Sequence} from './evidence'
import {buildUpReport} from './build-up'
import {attackReport} from './attack'
import {staffReport,StaffDraft} from './staff'
import './match-centre.css'

type Props={
  office:Office, match?:Match, game?:Game, loading:boolean, choose:(id:number)=>void,
  open:(d:Decision,goalId?:number,suggestion?:StaffDraft)=>void, fixture:(m:Match)=>void, plan:(c:Check)=>void, manual?:Decision
}
type Play=Event & {side:number,a:number[],i:number}
type Goal={event:Play,move:Play[],score:string}
const stamp=(m:Match)=>day(m.date,{day:'numeric',month:'short',year:'numeric'})
const displayScore=(pair:number[],away:boolean)=>[pair[away?1:0],pair[away?0:1]].join(' – ')

function Pitch({goal}:{goal:Goal}){
  const {event,move}=goal
  const passes=move.filter(e=>e.k==='pass'&&point(e.a)&&point(e.b))
  if(!point(event.a))return null
  const x=(pt:number[])=>10+pt[0]*3.6, y=(pt:number[])=>10+pt[1]*2.32
  return <figure className="move-map">
    <svg viewBox="0 0 380 252" role="img" aria-label={(event.t||'Time unavailable')+' · '+event.n+' shot location and '+passes.length+' linked passes, attacking right'}>
      <defs><pattern id="match-grass" width="72" height="252" patternUnits="userSpaceOnUse">
        <rect width="72" height="252" fill="#166553"/><rect width="36" height="252" fill="#1c705b"/>
      </pattern></defs>
      <rect width="380" height="252" fill="url(#match-grass)"/>
      <g stroke="#c0f7df" strokeOpacity=".68" strokeWidth="1.2" fill="none">
        <rect x="10" y="10" width="360" height="232"/>
        <path d="M190 10V242M10 57H67V195H10M370 57H313V195H370M10 95H29V157H10M370 95H351V157H370M67 101Q92 126 67 151M313 101Q288 126 313 151M370 113H377V139H370M10 113H3V139H10"/>
        <circle cx="190" cy="126" r="31"/><circle cx="190" cy="126" r="1.7"/>
        <circle cx="48" cy="126" r="1.4"/><circle cx="332" cy="126" r="1.4"/>
      </g>
      {passes.map((e,i)=><g key={e.id} stroke={i===passes.length-1?'#fff58a':'#e1f7ff'}>
        <line x1={x(e.a)} y1={y(e.a)} x2={x(e.b)} y2={y(e.b)} strokeWidth={i===passes.length-1?3:1.7}/>
        <circle cx={x(e.a)} cy={y(e.a)} r="3.2" fill="#0f3454" strokeWidth="1.8"/>
      </g>)}
      <circle cx={x(event.a)} cy={y(event.a)} r="6" fill="#ffef77" stroke="#10243d" strokeWidth="2"/>
    </svg>
    <figcaption>Yellow dot · Shot location <span>Attack →</span></figcaption>
  </figure>
}

function Staff({game,question,open,next}:{game:Game,question:Decision,open:Props['open'],next?:Match}){
  const attack=question.kind==='nine'?attackReport(game,question):undefined
  const defence=question.kind==='ten'?staffReport(game,question):undefined
  const build=question.kind==='feet'?buildUpReport(game,question):undefined
  const report=build??attack??defence
  if(!report)return null
  const row=(label:string,values:(string|number)[])=><tr key={label}><td>{label}</td>{values.map((v,i)=><td key={i}>{v}</td>)}</tr>
  const reveal=(node:HTMLDetailsElement)=>{
    if(node.open)node.scrollIntoView({block:'nearest'})
  }
  const pair='pair' in report&&report.pair
  return <section className="staff-report" aria-label={build?'Build-up risk':attack?'Attacking partnership':'Opposition threat'}>
    <table className={'half-table'+(build?' build-table':attack?' attack-table':'')}>
      <thead><tr><th>{build?'Pass to Feet':attack?'Forward pairing':game.opp}</th><th>1st half</th><th>2nd half</th></tr></thead>
      <tbody>
        {(build??attack)?.rows.map(([label,x,y])=>row(label,[x,y]))}
        {defence&&<>
          {row('Shots',defence.halves.map(h=>h.shots))}
          {row('xG',defence.halves.map(h=>h.xg?.toFixed(3)??'—'))}
          {row(defence.name+' · final-third receptions',defence.halves.map(h=>h.receptions))}
        </>}
      </tbody>
    </table>
    {build&&<p className="staff-limit">We infer a loss if {game.opp} act within 5 seconds of a failed pass or cross. Danger means a final-third action or shot within 15 seconds. The last row covers the whole pitch.</p>}
    {attack?.span&&<p className="staff-span">{attack.span}</p>}
    {'reason' in report&&report.reason?<p className="staff-limit">{report.reason}</p>:
      attack&&<p className="staff-limit">Minutes are estimates. This comparison can’t isolate the effect of a role change.</p>}
    {build?.views&&<p className="staff-limit">These few exits can’t establish the effect of Pass to Feet.</p>}
    {pair&&<details className="staff-moves" onToggle={e=>reveal(e.currentTarget)}>
      <summary>Compare {build?'failed exits':attack?'moves':'receptions'} · {pair[0][0].t} and {attack?pair[1].at(-1)!.t:pair[1][0].t}</summary>
      {pair.map((events,i)=><div key={events[0].id}>
        <h3>{build?(!events[0].danger?'No quick threat recorded':events.some(e=>e.k==='shot')?'Shot after loss':'Final third after loss'):i?'Linked goal':'No linked shot'} · {events[0].score}</h3>
        {build?<><Sequence events={events.slice(0,1)}/><p className="change-side">{game.opp} · Possible recovery</p>
          <Sequence events={events.slice(1)}/></>:<Sequence events={events}/>}
      </div>)}
    </details>}
    {'views' in report&&report.views&&<details className="staff-views" onToggle={e=>reveal(e.currentTarget)}>
      <summary>Staff views</summary>
      {report.views.map(({role,reading,check},i)=><div className="staff-view" key={role}>
        <h3>{role}</h3><p>{reading}</p>
        {next&&!next.ambiguous?<button className="source-link" onClick={()=>open(question,undefined,{role,check})}>
          Draft {i?'analyst’s':'coach’s'} check for {next.opponent} <Icon id="right"/>
        </button>:<p>{check}</p>}
      </div>)}
    </details>}
  </section>
}

export function MatchCentre({office,match:m,game,choose,loading,fixture,plan,open,manual}:Props){
  const [selected,setSelected]=useState<number>()
  const [topic,setTopic]=useState<Decision['kind']>()
  const {config,profile,reviews}=office
  if(!m)return <div className="box empty">No matches recorded yet. Open Schedule to see upcoming fixtures.</div>
  const next=config.fixtures.find(f=>!f.played)
  const away=m.venue==='A'
  const teams=away?[m.opponent,profile.club]:[profile.club,m.opponent]
  const replay=game&&game.id===m.match?timeline(game):null
  const goals:Goal[]=[]
  const tally=[0,0]
  if(replay)for(const event of replay.ordered){
    if(event.k!=='shot'||event.result!=='Goal')continue
    tally[event.side]++
    goals.push({event,move:replay.sequence(event),score:displayScore(tally,away)})
  }
  const goal=goals.find(g=>g.event.id===selected)??goals.at(-1)
  const questions=game&&replay?suggestions(game):[]
  const linked=game&&goal&&questions.find(q=>{
    const data=evidence(game,q)
    return data?.examples.some(({e})=>data.sequence(e).some(item=>item.id===goal.event.id))
  })
  const focus=questions.find(q=>q.kind===(topic??linked?.kind))??questions[0]
  const saved=reviews.decisions.filter(d=>d.match===m.match)
  const plans=reviews.followups.filter(c=>targetFor(c,office)?.match===m.match)
  const form=office.form?.find(row=>row.match===m.match)
  const score=replay?replay.score:form?[form.forGoals,form.againstGoals]:undefined
  const stats=replay?game?.stats:form?.stats
  const row=(name:string,values:string[])=><div className="centre-stat"><b>{values[away?1:0]}</b><span>{name}</span><b>{values[away?0:1]}</b></div>
  return <div className="centre">
    <div className="centre-tools">
      <select aria-label="Match to review" value={m.match} onChange={e=>{setSelected(undefined);setTopic(undefined);choose(Number(e.target.value))}}>
        {[...config.matches].reverse().map(f=><option key={f.match} value={f.match}>{stamp(f)} · {f.opponent} ({f.venue})</option>)}
      </select>
      {next&&<button className="act" onClick={()=>fixture(next)}>{next.opponent} briefing · {day(next.date)} <Icon id="right"/></button>}
    </div>
    <section className="box centre-result" aria-label="Match result" aria-live="polite">
      <div className="centre-score">
        <span><Art name={teams[0]}/>{teams[0]}</span>
        <div><b>{score?displayScore(score,away):loading?'…':'–'}</b><small>{score?'Full time':'Score unavailable'}</small></div>
        <span><Art name={teams[1]}/>{teams[1]}</span>
      </div>
      <div className="centre-totals">
        <p>{m.competition} · {stamp(m)} · {venue(m.venue)}</p>
        {stats?.length===2&&stats.every(s=>Number.isFinite(s?.shots)&&Number.isFinite(s?.xg))?
          <>{row('Shots',stats.map(s=>String(s.shots)))}{row('xG',stats.map(s=>s.xg.toFixed(3)))}</>:
          <p>{loading?'Loading match statistics…':'Match statistics unavailable.'}</p>}
      </div>
    </section>
    {plans.length>0&&<section className="box centre-plans">
      <div className="card-title"><Icon id="plan"/><h2>What you planned to watch</h2></div>
      {plans.map(c=><button className="row" key={c.parent} onClick={()=>plan(c)}>
        <span className="grow"><b>{c.check}</b><span className="desc">{c.finding?'Your finding · '+c.finding:'Review observation'}</span></span>
        <Icon id="right"/></button>)}
    </section>}
    <div className="centre-columns">
      <section className="box">
        <div className="card-title"><Icon id="ball"/><h2>Goals</h2><span>Home score first</span></div>
        {!replay?<p className="empty">{loading?'Opening replay…':game?'The event log could not be verified.':'Replay unavailable for this fixture.'}</p>:
          !goal?<p className="empty">No goals scored.</p>:<>
          {goals.map(g=><button key={g.event.id} className="goal-row" aria-pressed={g===goal} onClick={()=>{setSelected(g.event.id);setTopic(undefined)}}>
            <time>{g.event.t||'—'}</time><Art name={g.event.side?m.opponent:profile.club}/>
            <span>{g.event.n}<small>{g.event.side?m.opponent:profile.club}</small></span>
            <b>{g.score}</b><Icon id="right"/>
          </button>)}
          <div className="goal-move" key={m.match+'-'+goal.event.id}>
            <h3>Build-up · {goal.event.t||'Time unavailable'}</h3>
            <div className="move-grid">
              <Pitch goal={goal}/>
              <div className="move-log">
                {goal.move.length>2&&<details><summary>Earlier actions ({goal.move.length-2})</summary><Sequence events={goal.move.slice(0,-2)}/></details>}
                <Sequence events={goal.move.slice(-2)}/>
                {goal.move.length===1&&<p>No linked pass recorded.</p>}
                {linked&&<button className="source-link" onClick={()=>open(linked,goal.event.id)}>Review this move <Icon id="right"/></button>}
              </div>
            </div>
          </div>
        </>}
      </section>
      <div className="centre-right">
        <section className="box">
          <div className="card-title"><Icon id="Tactical Room"/><h2>Tactical Room</h2><span>1st → 2nd half</span></div>
          {game&&questions.map(q=>{
            const {label,values}=metric(q,evidence(game,q)!)
            return <button className="row" key={q.kind} onClick={()=>open(q)}><span className="grow"><b>{q.question}</b><span className="desc">{label} · {values.join(' → ')}</span></span><Icon id="right"/></button>
          })}
          {!loading&&!questions.length&&<p className="empty">No supported comparison for this match.</p>}
          {manual&&!saved.length&&<button className="row" onClick={()=>open(manual)}>Write a review <Icon id="right"/></button>}
          {questions.length>1&&<div className="report-topics" role="group" aria-label="Compare by half">
            {questions.map(q=><button key={q.kind} aria-pressed={focus===q} onClick={()=>setTopic(q.kind)}>
              {q.kind==='ten'?'Opposition receptions':q.kind==='nine'?'Forward pairing':'Build-up'}
            </button>)}
          </div>}
          {game&&focus&&<Staff key={game.id+'-'+focus.kind} game={game} question={focus} open={open} next={next}/>}
        </section>
        {saved.length>0&&<section className="box">
          <div className="card-title"><Icon id="notes"/><h2>Your decisions</h2></div>
          {saved.map(d=><button key={d.id} className="row" onClick={()=>open(d)}><span className="grow"><b>{d.question}</b>
            <span className="desc">{d.verdict||'No verdict'}</span></span><Icon id="right"/></button>)}
        </section>}
      </div>
    </div>
  </div>
}
