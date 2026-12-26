import {useEffect,useRef,useState,type FormEvent} from 'react'
import {Art,Icon} from './club'
import type {Call} from './analytics'
import {day,type Office} from './model'
import {fullDate,Results,type Data,type View} from './season-results'
import './season.css'

const titles={overview:'Team form',players:'Players',tactics:'Tactics',development:'Development'}
const sorts={minutes:'Minutes',rating:'Average rating',goals:'Goals',assists:'Assists',shots:'Shots',xG:'Expected goals',
  npxG:'Non-penalty xG',xG90:'xG per 90'}
const yearOf=(d:string)=>Number(d.slice(0,4))-(Number(d.slice(5,7))<7?1:0)
const label=(year:number)=>year+'/'+String(year+1).slice(-2)
const views=Object.keys(titles) as View[]
type Selected={name:string,player:number,offset:number}
type Range={from?:string,to?:string}
type Props={call:Call,office:Office,active:boolean}

function DateFilter({start,end,value,apply}:{start:string,end:string,value:Range,apply:(r:Range)=>void}){
  const outer=useRef<HTMLDetailsElement>(null)
  const [first,setFirst]=useState(value.from||start)
  const [last,setLast]=useState(value.to||end)
  function close(){
    if(outer.current){
      outer.current.open=false
      outer.current.querySelector('summary')?.focus()
    }
  }
  function update(event:FormEvent<HTMLFormElement>){
    event.preventDefault()
    apply({from:first===start?undefined:first,to:last===end?undefined:last})
    close()
  }
  return <details className="ss-dates" ref={outer} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();close()}}}
    onToggle={e=>{if(!e.currentTarget.open){setFirst(value.from||start);setLast(value.to||end)}}}>
    <summary>Dates · {day(value.from||start)} – {day(value.to||end)}</summary>
    <form onSubmit={update}>
      <label>From<input type="date" min={start} max={end} required value={first} onChange={e=>setFirst(e.target.value)}/></label>
      <label>Through<input type="date" min={first||start} max={end} required value={last} onChange={e=>setLast(e.target.value)}/></label>
      <button className="act" type="submit">Apply dates</button>
      <button type="button" className="an-link" onClick={()=>{setFirst(start);setLast(end);apply({});close()}}>Whole season</button>
    </form>
  </details>
}

export function Season({call,office,active}:Props){
  const {club,today}=office.profile
  const [view,setView]=useState<View>('overview')
  const [year,setYear]=useState(yearOf(today))
  const [range,setRange]=useState<Range>({})
  const [competition,setCompetition]=useState('competitive')
  const [sort,setSort]=useState('minutes'),[group,setGroup]=useState('plan')
  const [minMinutes,setMinimum]=useState(0),[search,setSearch]=useState('')
  const [offset,setOffset]=useState(0),[selected,select]=useState<Selected>()
  const [report,setReport]=useState<{key:string,data?:Data,error?:string}>()
  const [retry,refresh]=useState(0)
  const top=useRef<HTMLDivElement>(null),focus=useRef<string>('')
  const client=useRef(call)
  client.current=call
  const played=office.config.matches.filter(m=>m.played&&!m.ambiguous&&m.date<=today)
  const seasons=[...new Set([yearOf(today),...played.map(m=>yearOf(m.date))])].sort((a,b)=>b-a)
  const comps=[...new Set(played.filter(m=>yearOf(m.date)===year).map(m=>m.competition))].sort()
  const start=year+'-07-01',end=year===yearOf(today)?today:(year+1)+'-06-30'
  const development=view==='development',people=development||view==='players'
  const request=JSON.stringify({area:'season',view,season:year,...range,
    ...(!development&&{competition}),...((!selected||!development)&&{offset}),
    ...(view==='tactics'&&{group}),...(view==='players'&&!selected&&{minMinutes,sort}),
    ...(people&&search.trim()&&!selected&&{name:search.trim()}),...(selected&&{player:selected.player})})
  const key=request+':'+retry
  const ready=report?.key===key
  const data=ready?report.data:undefined,error=ready?report.error:undefined
  useEffect(()=>{
    if(!active||ready)return
    const controller=new AbortController(),{signal}=controller
    const args=JSON.parse(request)
    const handle=window.setTimeout(()=>{
      client.current<Data>('query',{request:args},signal).then(value=>{
        if(!signal.aborted)setReport({key,data:value})
      }).catch(reason=>{if(!signal.aborted)setReport({key,error:reason.message})})
    },args.name?190:0)
    return ()=>{window.clearTimeout(handle);controller.abort()}
  },[active,key,ready,request])
  useEffect(()=>{
    if(!active||!ready||!focus.current)return
    const node=top.current?.querySelector<HTMLElement>(focus.current)??top.current?.querySelector<HTMLElement>('h2')
    node?.focus({preventScroll:true})
    node?.scrollIntoView({block:'nearest'})
    focus.current=''
  },[active,ready,key])
  function reset(){
    select(undefined)
    setOffset(0)
  }
  function switchView(next:View){
    if(view===next&&!selected)return
    // A name is a search hint. Never assume a same-name record is the same
    // person in a different source, or carry a match-local player number.
    const keepSearch=people&&(next==='players'||next==='development')
    setView(next)
    reset()
    setSearch(keepSearch?(selected?.name??search):'')
    if(keepSearch&&next==='players')setMinimum(0)
  }
  function back(){
    if(selected){
      focus.current='[data-player="'+selected.player+'"]'
      select(undefined)
      setOffset(selected.offset)
    }
  }
  function page(n:number){
    focus.current='.ss-output'
    setOffset(n)
  }
  const canPage=data&&'total' in data&&data.total>data.rows.length
  return <div ref={top} className="ss-desk" onKeyDown={e=>{
    if(e.key==='Escape'&&!e.defaultPrevented&&selected&&!(e.target as HTMLElement).closest('details[open]'))back()
  }}>
    <header className="ss-mast">
      <Art name={club}/><div><h2 tabIndex={-1}>{selected?selected.name:club+' · '+label(year)}</h2>
        <p>{selected?(development?'Player attributes':'Player form')+' · '+club+' · '+label(year):'Season to '+fullDate(end)}</p></div>
      <div className="ss-tabs" role="group" aria-label="Season report">{views.map(v=><button key={v}
        aria-pressed={v===view} onClick={()=>switchView(v)}>{titles[v]}</button>)}</div>
    </header>
    <div className="an-controls box ss-filters">
      <div className={'ss-scope ss-scope-'+view}>
        {selected&&<button className="an-link ss-back" onClick={back}><Icon id="right"/>Back to {development?'development':'players'}</button>}
        {seasons.length>1&&<label>Season<select aria-label="Season" value={year} onChange={e=>{setYear(Number(e.target.value));setRange({});setCompetition('competitive');reset()}}>
          {seasons.map(y=><option key={y} value={y}>{label(y)}</option>)}</select></label>}
        {!development&&<label>Competition<select aria-label="Competition" value={competition} onChange={e=>{setCompetition(e.target.value);reset()}}>
          <option value="competitive">Competitive only</option>{comps.map(c=><option key={c}>{c}</option>)}<option value="all">All incl. friendlies</option>
        </select></label>}
        {people&&!selected&&<label>Find player<input type="search" value={search} placeholder="Player name" maxLength={80}
          onChange={e=>{setSearch(e.target.value);setOffset(0)}}/></label>}
        {view==='players'&&!selected&&<>
          <label>Sort by<select aria-label="Sort by" value={sort} onChange={e=>{setSort(e.target.value);setOffset(0)}}>
            {Object.entries(sorts).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="ss-minutes">Minutes<select aria-label="Minutes" value={minMinutes} onChange={e=>{setMinimum(Number(e.target.value));setOffset(0)}}>
            {[0,45,90,180,450,900].map(n=><option key={n} value={n}>{n?n+'+':'Any'}</option>)}</select></label>
        </>}
        {view==='tactics'&&<label>Compare by<select aria-label="Compare by" value={group} onChange={e=>{setGroup(e.target.value);setOffset(0)}}>
          <option value="plan">Opening plan</option><option value="opposition">Opposition shape</option>
        </select></label>}
        {development&&<p>Squad readings across all competitions</p>}
        <DateFilter key={year} start={start} end={end} value={range} apply={dates=>{setRange(dates);reset()}}/>
      </div>
    </div>
    <div className="ss-output" tabIndex={-1} aria-busy={!ready}>
      {error?<div className="ss-empty" role="alert">{error} <button className="act outline" onClick={()=>refresh(x=>x+1)}>Try again</button></div>:
        !data?<div className="ss-empty" role="status">Checking {titles[view].toLowerCase()}…</div>:<>
          <div role="status" className="ss-status">{titles[view]} · {selected?.name??(data.view==='development'?data.players+' players':data.counts.played+' played')}
            {('total' in data)&&' · '+data.total+' results'}</div>
          <Results data={data} open={p=>{focus.current='h2';select({name:p.name,player:p.player,offset});setOffset(0)}}/>
          {canPage&&<div className="ss-pages" role="group" aria-label="Season results pages">
            <button className="act outline" disabled={!offset} onClick={()=>page(Math.max(0,offset-(view==='tactics'?6:10)))}>Previous</button>
            <span>{offset+1}–{offset+data.rows.length} of {data.total}</span>
            <button className="act outline" disabled={data.next===null} onClick={()=>page(data.next!)}>Next</button>
          </div>}
          <p className="ss-source">{data.source} · {fullDate(data.asOf)} · {fullDate(data.period.from)} to {fullDate(data.period.to)}</p>
        </>}
    </div>
  </div>
}
