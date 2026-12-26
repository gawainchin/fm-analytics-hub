import {useEffect,useRef,useState,type FormEvent} from 'react'
import type {Call,Fixture} from './analytics'
import {attackingStarters,type Player} from './lineup'
import {day,type Office} from './model'
import {Icon} from './club'
import './match-visuals.css'

type Kind='player'|'trio'
type Panel={match:number,start:string,end:string,players?:number[]}
type ResultPanel={
  match:number,team:string,opponent:string,date:string,start:string,end:string,players:string[],ids:number[],
  coverage:string,samples:number,expectedSamples:number,missingSamples:number,repeatedSamples:number,
  sampleStepSeconds:number,inside:number,receptions:number,shotCount:number,missingReceptions:number,
  missingShots:number,pairs:{near:number,median:number}[],frontThree?:boolean
}
type Chart={png:string,caption:string,filename:string,panels:ResultPanel[],kind:Kind}
type Props={office:Office,fixtures:Fixture[],match:Fixture,tracking:number[],call:Call}
type Rosters=Record<number,Player[]>
const pairings=[[0,1],[0,2],[1,2]]
const period=(match:number):Panel=>({match,start:'00:00',end:'HT'})
const clock='(?:[12]@)?[0-9]{1,3}:[0-5][0-9]|HT|FT'

function firstPanels({office,fixtures,match,tracking}:Props){
  const first=period(match[0])
  const competition=(id:number)=>office.config.matches.find(m=>m.match===id)?.competition
  const prior=fixtures.find(f=>tracking.includes(f[0])&&f[2]<match[2]&&competition(f[0])===competition(match[0]))
  return prior&&tracking.includes(match[0])?[period(prior[0]),first]:[first]
}

async function roster(call:Call,match:number,side:number,signal:AbortSignal){
  const rows:Player[]=[]
  while(rows.length<=100){
    const page=await call<{players:Player[],total:number}>('evidence',{reference:{match,side,offset:rows.length}},signal)
    rows.push(...page.players)
    if(!page.players.length||rows.length>=page.total)break
  }
  if(!rows.length)throw Error('The match roster is empty. Choose another replay.')
  return rows
}

// Match starter names to keep player colours consistent across local roster IDs.
function suggest(rows:Player[],reference:Player[]){
  const home=attackingStarters(reference),options=attackingStarters(rows)
  const names=home.slice(0,3).map(p=>p[1])
  const chosen=names.map(name=>{
    const found=options.filter(p=>p[1]===name)
    return found.length===1&&home.filter(p=>p[1]===name).length===1?found[0][0]:undefined
  })
  const extras=options.filter(p=>!chosen.includes(p[0]))
  return Array.from({length:3},(_,i)=>chosen[i]??extras.shift()?.[0]??0)
}

function substitution(row?:Player){
  if(!row)return ''
  const [,,on,off]=row
  return on?'on '+on+'′':off&&off<90?'off '+off+'′':''
}

export function MatchVisuals(props:Props){
  const {call,office,fixtures,tracking,match}=props
  const [panels,setPanels]=useState<Panel[]>(()=>firstPanels(props))
  const [kind,setKind]=useState<Kind>('player'),[side,setSide]=useState(0)
  const [lists,setLists]=useState<Rosters>({}),[retry,reload]=useState(0)
  const [loading,setLoading]=useState(false),[rosterError,setRosterError]=useState('')
  const [chart,setChart]=useState<Chart>(),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const drawing=useRef<AbortController|undefined>(undefined)
  const submit=useRef<HTMLButtonElement>(null)
  const extraTrioPanels=useRef<Panel[]>([])
  const trio=kind==='trio',count=trio?3:1,limit=trio?4:2
  const ids=[...new Set(panels.map(p=>p.match).filter(id=>tracking.includes(id)))]
  const needed=ids.join('/')
  const unsupported=panels.some(p=>!tracking.includes(p.match))
  const ready=!unsupported&&!loading&&!rosterError&&panels.every(p=>p.players?.slice(0,count).filter(Boolean).length===count)
  const club=office.profile.club

  useEffect(()=>{
    const controller=new AbortController()
    const selectedSide=side
    const missing=ids.filter(id=>!lists[id])
    setLoading(missing.length>0)
    setRosterError('')
    Promise.all(missing.map(async id=>[id,await roster(call,id,selectedSide,controller.signal)] as const)).then(entries=>{
      if(controller.signal.aborted)return
      const available:Rosters={...lists,...Object.fromEntries(entries)}
      setLists(available)
      const reference=available[match[0]]??available[ids[ids.length-1]]??[]
      setPanels(current=>current.map(p=>p.players||!available[p.match]?p:
        {...p,players:suggest(available[p.match],reference)}))
    }).catch(e=>{if(!controller.signal.aborted)setRosterError(e.message)})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false)})
    return ()=>controller.abort()
  },[needed,side,retry])
  useEffect(()=>()=>drawing.current?.abort(),[])

  function reset(){
    drawing.current?.abort()
    setBusy(false)
    setChart(undefined)
    setError('')
  }
  function edit(i:number,changes:Partial<Panel>){
    reset()
    setPanels(panels.map((p,n)=>n===i?{...p,...changes}:p))
  }
  function changeMatch(i:number,id:number){
    const players=lists[id]?suggest(lists[id],lists[match[0]]??lists[id]):undefined
    edit(i,{match:id,players})
  }
  function changeKind(next:Kind){
    reset()
    setKind(next)
    if(next==='player'){
      extraTrioPanels.current=panels.slice(2)
      setPanels(panels.slice(0,2))
    }else setPanels([...panels,...extraTrioPanels.current])
  }
  function add(){
    reset()
    const previous=panels[panels.length-1]
    const start=previous.end==='FT'?'00:00':previous.end
    setPanels([...panels,{...previous,start,end:start==='00:00'?'HT':'FT'}])
  }
  function draw(event:FormEvent){
    event.preventDefault()
    if(!ready||busy)return
    reset()
    const request={kind,side,panels:panels.map(p=>({...p,start:p.start.trim(),end:p.end.trim(),players:p.players!.slice(0,count)}))}
    const controller=new AbortController()
    drawing.current=controller
    setBusy(true)
    call<Chart>('visual',{request},controller.signal).then(data=>{
      if(controller.signal.aborted)return
      if(data.kind!==request.kind||!data.png||data.panels.length!==request.panels.length||
        data.panels.some((p,i)=>p.match!==request.panels[i].match||p.ids.join('/')!==request.panels[i].players.join('/')||
          p.start!==request.panels[i].start||p.end!==request.panels[i].end))
        throw Error('The chart selection changed. Check your players and try again.')
      setChart(data)
      requestAnimationFrame(()=>{
        if(!controller.signal.aborted&&submit.current?.closest('form')?.getClientRects().length)
          submit.current.closest('form')?.nextElementSibling?.scrollIntoView({block:'start'})
      })
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)})
      .finally(()=>{if(!controller.signal.aborted)setBusy(false)})
  }
  if(!tracking.length)return <p role="status" className="an-message">
    No player tracking is available for these matches. Open Match reports for results and event data.</p>
  return <section className="mv-work" aria-label="Match visuals">
    <form className="an-controls box mv-editor" onSubmit={draw}>
      <div className="mv-head">
        <label>Chart<select aria-label="Chart" value={kind} onChange={e=>changeKind(e.target.value as Kind)}>
          <option value="player">Player heatmap</option><option value="trio">Front three</option>
        </select></label>
        <label>Team<select aria-label="Team" value={side} onChange={e=>{
          reset();extraTrioPanels.current=[];setSide(Number(e.target.value));setLists({});setPanels(panels.map(p=>({...p,players:undefined})))
        }}><option value="0">{club}</option><option value="1">Opposition</option></select></label>
        <p>{trio?'Compare three players during open-play passes from the attacking half.':
          'Show positions, passes received and shots across the full pitch.'}</p>
      </div>
      <div className="mv-panels">
        {panels.map((p,i)=>{
          const rows=lists[p.match]??[]
          const tracked=tracking.includes(p.match)
          const label='Panel '+(i+1)
          return <fieldset key={i} className="mv-panel" aria-label={label}>
            <div className="mv-line"><strong>{label}</strong>
              {panels.length>1&&<button className="an-link" type="button" aria-label={'Remove panel '+(i+1)}
                onClick={()=>{reset();setPanels(panels.filter((_,j)=>i!==j))}}>Remove</button>}
            </div>
            <div className="mv-fixture">
              <label>Match<select aria-label="Match" value={p.match} onChange={e=>changeMatch(i,Number(e.target.value))}>
                {fixtures.map(([id,name,date])=><option key={id} value={id}>{name} · {day(date)}{!tracking.includes(id)?' · No tracking':''}</option>)}
              </select></label>
              {(['start','end'] as const).map(key=><label key={key}>{key==='start'?'From':'Until'}
                <input aria-label={key==='start'?'From':'Until'} value={p[key]} required maxLength={8} pattern={clock} title="Enter HT, FT or a time such as 53:00."
                  onChange={e=>edit(i,{[key]:e.target.value})}/></label>)}
            </div>
            {!tracked?<p className="mv-warning">No tracking for this match. Choose a replay with tracking.</p>:
              <div className={'mv-players'+(trio?' mv-trio':'')}>
                {Array.from({length:count},(_,j)=>{
                  const name=trio?'Player '+(j+1):'Player'
                  const selected=rows.find(row=>row[0]===p.players?.[j])
                  const timing=substitution(selected)
                  return <label key={j}><span>{name}{timing&&<span className="mv-time"> · {timing}</span>}</span>
                  <select aria-label={name} title={selected?.[1]} value={p.players?.[j]??''} required disabled={!rows.length}
                    onChange={e=>{
                      const players=p.players!.slice(),next=Number(e.target.value),prior=players.indexOf(next)
                      if(prior>=0)players[prior]=players[j]
                      players[j]=next
                      edit(i,{players})
                    }}>
                    <option value="" disabled>{rows.length?'Choose player':'Opening roster…'}</option>
                    {rows.map(row=>{
                      const [id,player,on,off]=row
                      const extra=selected!==row&&substitution(row)
                      return <option value={id} key={id} disabled={!on&&!off}>{player}{extra?' · '+extra:''}
                        {rows.filter(p=>p[1]===player).length>1?' · #'+id:''}</option>
                    })}
                  </select>
                </label>})}
              </div>}
          </fieldset>
        })}
      </div>
      <div className="mv-actions">
        {panels.length<limit&&<button className="an-link" type="button" onClick={add}>+ Add panel</button>}
        <span>Use HT, FT or a time such as 53:00.</span>
        <button ref={submit} disabled={!ready||busy} className="act" type="submit">{busy?'Drawing chart…':'Draw chart'}<Icon id="right"/></button>
      </div>
      {rosterError?<p role="alert" className="mv-warning">{rosterError} <button type="button" className="an-link" onClick={()=>reload(retry+1)}>Retry roster</button></p>:
        error?<p role="alert" className="mv-warning">{error}</p>:
        <p className="mv-status" role="status">{busy?'Drawing your chart…':loading?'Loading players…':chart?'Chart ready. You can download the PNG below.':''}</p>}
    </form>
    {chart&&<Preview chart={chart}/>}
  </section>
}

function Preview({chart}:{chart:Chart}){
  const dialog=useRef<HTMLDialogElement>(null)
  const [zoom,setZoom]=useState(false)
  const image='data:image/png;base64,'+chart.png
  const player=chart.kind==='player'
  const title=player?'Player heatmap':chart.panels.every(p=>p.frontThree)?'Front three':'Three-player spacing'
  return <section className="mv-result" aria-label="Chart preview">
    <header className="mv-line">
      <h2>{title}</h2>
      <button className="an-link" type="button" onClick={()=>dialog.current?.showModal()}>Expand chart</button>
      <a className="act" href={image} download={chart.filename}>Download PNG</a>
    </header>
    <div className="mv-content">
      <img src={image} alt={chart.caption}/>
      <div className="mv-details">
        <h3>Tracking details</h3>
        {chart.panels.map((p,i)=><section key={i} className="mv-facts">
          <h4>{p.team} v {p.opponent} · {day(p.date)}</h4>
          <p>{p.start} – {p.end} · {p.players.join(' / ')}</p>
          <dl>
            <dt>{player?'Valid':'Shared'} samples</dt><dd>{p.samples} / {p.expectedSamples}</dd>
            <dt>Repeated positions</dt><dd>{p.repeatedSamples}</dd>
            {p.missingSamples>0&&<><dt className="mv-warning">Missing samples</dt><dd>{p.missingSamples}</dd></>}
            {player?<><dt>In the box</dt><dd>{p.inside} / {p.samples} · {(100*p.inside/p.samples).toFixed(1)}%</dd>
              <dt>Passes received</dt><dd>{p.receptions}</dd>
              <dt>Shots</dt><dd>{p.shotCount}</dd></>:null}
          </dl>
          {player&&p.missingReceptions+p.missingShots>0?<p className="mv-warning">
            Events without locations include {p.missingReceptions} receptions and {p.missingShots} shots.</p>:null}
          {!player&&<table>
            <thead><tr><th>Pair</th><th>Median gap</th><th>Within 8 m</th></tr></thead>
            <tbody>{p.pairs.map((pair,j)=><tr key={j}>
              <th scope="row">{pairings[j].map(index=>p.players[index]).join(' + ')}</th>
              <td>{pair.median.toFixed(1)} m</td><td>{pair.near}/{p.samples} ({Math.round(pair.near*100/p.samples)}%)</td>
            </tr>)}</tbody>
          </table>}
        </section>)}
        <p>{player?'Box share counts valid tracking positions.':'Distances use all three players’ positions at the same moment.'}
          {' '}Consecutive samples can repeat the same position.</p>
      </div>
    </div>
    <dialog ref={dialog} className="mv-zoom" aria-label={title+' enlarged'} onClose={()=>setZoom(false)}>
      <div className="modalheader line"><button type="button" className="an-link" onClick={()=>setZoom(!zoom)}>{zoom?'Fit chart':'Zoom in'}</button>
        <button type="button" aria-label="Close chart" onClick={()=>dialog.current?.close()}><Icon id="close"/></button>
      </div>
      <div className="mv-scroll" tabIndex={0} role="region" aria-label="Chart image">
        <img src={image} alt={chart.caption} className={zoom?'mv-enlarged':''}/>
      </div>
    </dialog>
  </section>
}
