import {useEffect,useState} from 'react'
import {api,day,Decision,Game,Office,scoped,targetFor} from './model'
import {timeline} from '../review_model.js'
import {Icon} from './club'
import './release.css'

const fullDate=(date:string)=>day(date,{day:'numeric',month:'short',year:'numeric'})

const kinds={nine:'Forward pairing',ten:'Opposition receptions',feet:'Pass to Feet',manual:'Manual review'}
type Score={label:string,state:string}
function halfScore(g:Game){
  const events=timeline(g)?.ordered
  if(!events?.length||events[0].p!==1)return
  const label=events.find((e:{p:number})=>e.p===2)?.score
  if(!label)return
  const [us,them]=label.split('–').map(Number)
  return {label,state:us>them?'Ahead':us===them?'Level':'Behind'}
}
const normal=(text:string)=>text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[–—]/g,'-')
export function Decisions({office,open}:{office:Office,open:(d:Decision)=>void}){
  const [query,search]=useState(''),[kind,topic]=useState(''),[state,filter]=useState('')
  const [scores,setScores]=useState<Record<number,Score>>({}),[busy,loading]=useState(true)
  const {reviews,config}=office
  useEffect(()=>{
    let active=true
    async function lookup(){
      const found:Record<number,Score>={}
      const ids=new Set(reviews.decisions.map(d=>d.match))
      for(const id of ids){
        if(!active)return
        if(config.matches.filter(m=>m.match===id&&!m.ambiguous).length!==1)continue
        try{
          const g=await api<Game>(scoped(config.scope,'matches/'+id),'GET',undefined,office.refresh?.generation)
          const score=g.id===id&&halfScore(g)
          if(score)found[id]=score
        }catch{/* A rotated replay never hides the note. */}
      }
      if(active){setScores(found);loading(false)}
    }
    void lookup()
    return ()=>{active=false}
  },[office])
  const rows=reviews.decisions.slice().reverse().map(d=>{
    const match=config.matches.find(m=>m.match===d.match)
    const score=scores[d.match]
    const text=[match?.opponent,match?.competition,match?.date,kinds[d.kind],score?.label,d.question,d.verdict,d.observations,d.reason,d.intent,d.proposal,d.before,d.after,
      ...reviews.followups.filter(c=>c.parent===d.id).flatMap(c=>[targetFor(c,office)?.opponent,c.check,c.finding,c.player])]
    return {d,match,score,text:normal(text.join(' '))}
  }).filter(r=>(!kind||r.d.kind===kind)&&(!state||(r.score?.state??'Unavailable')===state)&&normal(query).trim().split(/\s+/).every(q=>r.text.includes(q)))
  return <><h2>Saved decisions</h2>{!reviews.decisions.length?<p>No decisions saved yet. Start with a question in the inbox.</p>:<>
    <div className="recall">
      <label>Search<input type="search" value={query} placeholder="Opponent, observation or verdict" onChange={e=>search(e.target.value)}/></label>
      <label>Role or topic<select value={kind} onChange={e=>topic(e.target.value)}><option value="">All topics</option>
        {Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>Half-time score<select value={state} disabled={busy} onChange={e=>filter(e.target.value)}><option value="">All scores</option>
        {['Ahead','Level','Behind','Unavailable'].map(v=><option key={v}>{v}</option>)}</select></label>
    </div>
    <div className="recall-count"><span role="status">{rows.length} of {reviews.decisions.length} decisions{busy?' · Checking replays…':''}</span>
      {(query||kind||state)&&<button onClick={()=>{search('');topic('');filter('')}}>Clear filters</button>}</div>
    {rows.map(({d,score,match})=><button className="row" key={d.id} onClick={()=>open(d)}>
      <span className="tile"><Icon id="Tactical Room"/></span>
      <span className="grow"><b>{d.question}</b><span className="desc">{match?match.opponent+' · '+fullDate(match.date):'Saved review'} · {kinds[d.kind]} · {d.verdict||'No verdict'}
        {!busy&&(score?' · HT '+score.label+' ('+score.state.toLowerCase()+')':' · Half-time unavailable')}</span></span><Icon id="right"/></button>)}
    {!rows.length&&<p>No decisions match these filters.</p>}
  </>}</>
}
