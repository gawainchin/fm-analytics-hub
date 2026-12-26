import {buildUpSummary} from './build-up'
import {attackLimit,attackRows,exchangeSpan} from './attack'
import {useState} from 'react'
import {Decision, Evidence, Event, Game, value, evidence} from './model'

export function metric(d:Decision,m:Evidence){
  const key=d.kind==='ten'?'Final-third receptions':d.kind==='nine'?'Pair exchanges':'Completed exits'
  const pair=m.halves.map(h=>h.values[key])
  if(d.kind==='nine')return {label:'Pair exchanges per 90',values:pair.map(v=>v.rate===null?'—':String(+v.rate.toFixed(2)))}
  return {label:key,values:pair.map(v=>value(key,v))}
}
export function Sequence({events}:{events:Event[]}){
  return <>{events.map(e=><div key={e.id} className="pass" data-event={e.id}><b>{e.t}</b>
    <span>{e.n} → {e.k==='shot'?e.result:e.done===false?(e.result==='not_completed_other'?'Incomplete pass':e.result?.replaceAll('_',' ')||'Incomplete'):e.r||e.result}</span></div>)}</>
}
function Breakdown({m,d,club,goalId}:{m:Evidence,d:Decision,club:string,goalId?:number}){
  const [selected,setSelected]=useState<Event>()
  const rank=({e,label}:Evidence['examples'][number])=>goalId!==undefined&&m.sequence(e).some(item=>item.id===goalId)?2:Number(label.includes('goal'))
  const examples=[...m.examples].sort((a,b)=>rank(b)-rank(a))
  const span=d.kind==='nine'&&exchangeSpan(m)
  const build=d.kind==='feet'?buildUpSummary(m):undefined
  const rows=build?.rows??(d.kind==='nine'?attackRows(m):undefined)
  const labels=Object.keys(m.halves[0].values)
  return <>
    <table><thead><tr><th>{club} score</th>{m.halves.map((h,i)=><th key={i}>{i?'2nd':'1st'} half<br/>{h.from} → {h.until}</th>)}</tr></thead>
      <tbody>{rows?rows.map(([name,x,y])=>
        <tr key={name}><td>{name}</td><td>{x}</td><td>{y}</td></tr>):
        labels.map(label=><tr key={label}><td>{label}</td>{m.halves.map((h,i)=><td key={i}>{value(label,h.values[label])}</td>)}</tr>)}
      </tbody></table>
    {span&&<p>{span}</p>}
    {build?.reason&&<p className="hint">{build.reason}</p>}
    <p className="muted">{d.kind==='ten'?'Completed passes received in the attacking third, excluding crosses and direct restarts.':
      d.kind==='nine'?'Receptions use the forward’s minutes. Exchanges count passes in both directions during shared minutes. Both times are estimates.':
      'To assess Pass to Feet, compare passes out of our defensive third, excluding restarts. We infer a possible loss when the opposition act within 5 seconds of an incomplete delivery. Danger means a final-third action or shot within 15 seconds of the loss. All losses include other areas and crosses.'} A change between halves alone cannot establish cause.</p>
    {d.kind==='nine'&&attackLimit(m)&&<p className="hint">{attackLimit(m)}</p>}
    {examples.map(({label,e},i)=>{
      const move=m.sequence(e)
      if(i===0&&label.includes('goal')){
        const start=d.kind==='ten'?move.indexOf(e):0
        return <section key={e.id} className="key-moment">
          <div className="line"><strong>{label}</strong><span>Score at the time · {e.score}</span></div>
          <Sequence events={move.slice(start)}/>
          {start>0&&<details><summary>Show the build-up</summary><Sequence events={move.slice(0,start)}/></details>}
        </section>
      }
      return <details key={e.id}><summary>{e.t} · {label} · {e.score}</summary>
        <Sequence events={move}/></details>
    })}
    <details><summary>Inspect all events by measure</summary>
      {build&&<div><h3>Danger after an exit loss</h3><div className="times">
        {build.halves.flatMap(h=>h.danger).map(e=><button key={e.id} aria-pressed={selected===e} onClick={()=>setSelected(e)}>{e.t}</button>)}
      </div></div>}
      {labels.map(label=><div key={label}><h3>{label}</h3><div className="times">
        {m.halves.flatMap(h=>h.values[label].events).map(e=><button key={e.id} aria-pressed={selected===e} onClick={()=>setSelected(e)}>{e.t}</button>)}
      </div></div>)}
      {selected&&<><h3>{selected.t} · {selected.score}</h3><Sequence events={m.sequence(selected)}/></>}
    </details>
  </>
}
export function Review({d,game,loading,club,goalId}:{d:Decision,game?:Game,loading:boolean,club:string,goalId?:number}){
  const m=evidence(game,d)
  return <>
    <h2 tabIndex={-1}>{d.question}</h2>
    {d.id&&<div className="saved"><b>{d.verdict||'No verdict recorded'}</b> · {d.status==='confirmed'?'Change confirmed':d.status==='unchanged'?'No change':'Change unconfirmed'}
      {d.original!==d.question&&<p>Original question · {d.original}</p>}
      {(['intent','proposal','before','after','boundary','observations','reason'] as const).map(k=>d[k]&&<p key={k}><strong>{k[0].toUpperCase()+k.slice(1)}</strong> · {d[k]}</p>)}
      {d.marks.map((mark,i)=><p key={i}>Event {mark.event} · {mark.answer}{m?.stale.includes(mark)?' · Link unavailable':''}</p>)}
    </div>}
    {d.kind==='manual'?<p>Manual review. No event comparison was recorded.</p>:loading?<p>Opening replay…</p>:m?
      <Breakdown d={d} m={m} club={club} goalId={goalId}/>:<p className="hint">Replay unavailable for this comparison. Your saved question and notes are still available.</p>}
  </>
}
