import {type ReactNode} from 'react'
import {Icon} from './club'
import {day} from './model'
import './analytics-results.css'

type Names = Record<number,string>
type ResultProps = {
  area:string, result:any, inspect:(reference:any)=>void, players?:Names, matches?:Names
}
type Metric = [string,(w:any)=>ReactNode]
type ChartProps = {title:string, windows:any[], labels:string[], rows:Metric[], detail?:Metric[]}
const known = (n:unknown):n is number => typeof n==='number' && Number.isFinite(n)
const num = (n:number,digits=2) => known(n)? n.toLocaleString('en-GB',{maximumFractionDigits:digits}):'—'
const xg = (n:number) => !known(n)?'—':n>0 && n<.001?'<0.001':n.toFixed(3)
const signed = (n:number) => (n>0?'+':'')+num(n)
const score = (s:number[]) => s.join('–')
const date = (s:string) => day(s,{day:'numeric',month:'short',year:'numeric'})
const game = (id:number,names:Names) => names[id] || 'Match '+id
const titleCase = (s:string) => s.slice(0,1).toUpperCase()+s.slice(1).replaceAll('_',' ')
const period = (s:string) => s.replace(/^([12])@/,'H$1 ')
const limitsList = (value:any) => typeof value==='string'?[value]:value || []

function labels(q:any,windows:any[]) {
  const split=windows.length===2?(q.split||'HT'):null
  const bounds=[q.start || '00:00',split,q.end || 'FT'].filter(Boolean).map(period)
  return bounds.slice(1).map((end:string,i:number)=>bounds[i]+' – '+end)
}

// A second-half event needs the actual half-time tick, including added time.
// Without that anchor, show its period and event number alone.
function displayClock(tick:number, half:number|undefined, windows:any[], q:any) {
  const cut=windows.length===2?(q.split||'HT'):null
  const points=[q.start,cut,q.end].filter((_,i)=>i!==1||cut)
  let second:number|undefined
  points.forEach((value:string,i:number)=>{
    const base=i===windows.length?windows.at(-1)?.ticks?.[1]:windows[i]?.ticks?.[0]
    if(!known(base) || !value)return
    if(value==='HT')second=base
    const parsed=value.match(/^(?:([12])@)?(\d+):(\d+)$/)
    if(parsed && (parsed[1]==='2'||(!parsed[1] && +parsed[2]>=45)))
      second=base-4*((+parsed[2]-45)*60+(+parsed[3]))
  })
  const p=half ?? (known(second)?(tick<second?1:2):tick<=10800?1:null)
  if(!p || (p===2 && !known(second)))return p?'H'+p:''
  const seconds=p===1?Math.floor((tick-1)/4):2700+Math.floor((tick-second!)/4)
  return 'H'+p+' · '+String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0')
}

function fraction(n:number,d:number) {
  if(!known(n)||!known(d))return known(d)?'— / '+d:'—'
  if(!d)return <span className="ar-quiet" title="No qualifying actions">0 / 0</span>
  return <span className="ar-rate"><span>{n} / {d}</span><strong>{num(n*100/d,1)}%</strong>
    <i aria-hidden="true"><b style={{width:Math.min(100,100*n/d)+'%'}}/></i></span>
}

function Matrix({title,windows,labels,rows,detail}:ChartProps) {
  const body=(metrics:Metric[])=>metrics.map(([label,show],row)=>
    <tr key={row}><th scope="row">{label}</th>{windows.map((w,i)=>
      <td key={i}>{w && !w.unavailable ? show(w) ?? '—' : '—'}</td>)}</tr>)
  const head=<thead><tr><th scope="col">{title}</th>{windows.map((_,i)=>
    <th key={i} scope="col">{labels[i]}</th>)}</tr></thead>
  return <div className="ar-matrix">
    <table aria-label={title}>{head}<tbody>{body(rows)}</tbody></table>
    {!!detail?.length && <details><summary>Next actions and losses</summary>
      <table aria-label={title+' · Next actions and losses'}>{head}<tbody>{body(detail)}</tbody></table>
    </details>}
  </div>
}

function elapsed(minutes:number){
  const seconds=Math.round(minutes*60)
  return Math.floor(seconds/60)+'m '+String(seconds%60).padStart(2,'0')+'s'
}

function ExitReading({r}:{r:any}){
  if(r.coverage!=='observed'||r.windows?.length!==2)return null
  const [before,after]=r.windows.map((w:any)=>w.us)
  if(![before,after].every(x=>x?.exitLosses>0 && known(x.exitThreats)))return null
  const cut=period(r.selection.split||'HT')
  return <p className="ar-reading">{r.opponent} threatened within 15 seconds of <b>{before.exitThreats} of {before.exitLosses}</b> possible exit losses before {cut==='HT'?'half-time':cut} and <b>{after.exitThreats} of {after.exitLosses}</b> afterwards.</p>
}

function Windows({windows,head}:{windows:any[],head:string[]}) {
  return <div className="ar-windows">{windows.map((w,i)=><div key={i}>
    <strong>{head[i]}</strong>
    {w.scoreFrom && <span>{score(w.scoreFrom)} → {score(w.scoreUntil)}</span>}
    {w.unavailable?<span className="ar-amber">{w.unavailable}</span>:
      <small>{elapsed(w.minutes)}{w.addedMinutes>0?' incl. '+elapsed(w.addedMinutes)+' added':''}</small>}
    {w.unavailable && known(w.sharedMinutes) && <small>{num(w.sharedMinutes)} shared min</small>}
  </div>)}</div>
}

const shotRows:Metric[]=[['Shots',w=>w.shots],['Expected goals',w=>xg(w.xG)]]
const exitRows:Metric[]=[
  ['Successful exits',w=>fraction(w.completed,w.attempts)],
  ['Failed exits',w=>w.failed],
  ['Possible losses on exits',w=>w.exitLosses],
  ['Quick threats per exit loss',w=>fraction(w.exitThreats,w.exitLosses)]
]
const exitDetail:Metric[]=[
  ['Passes in own third',w=>fraction(w.ownComplete,w.ownPasses)],
  ['Next action kept possession',w=>w.next.kept],['Incomplete next pass',w=>w.next.incomplete],
  ['Next action was a shot',w=>w.next.shot],['Next action unknown',w=>w.next.unknown],
  ['Threats per loss, all zones',w=>fraction(w.allThreats,w.allLosses)],
  ['Missing locations',w=>w.missingLocations]
]
const creationRows:Metric[]=[
  ...shotRows,['Box entries',w=>w.boxEntries],['Completed open-play crosses',w=>fraction(w.completedCrosses,w.openCrosses)],
  ['Shots from passing moves',w=>w.linkedShots],['Shots from moves with a cross',w=>w.crossChainShots],
  ['Missing locations',w=>w.missingLocations]
]
const oppositionRows:Metric[]=[
  ['Starting shape',w=>w.observedStart],['Final-third receptions',w=>w.finalThird],
  ['Through the middle',w=>fraction(w.centralFinalThird,w.finalThird)],
  ['Next pass / cross',w=>(w.next.pass||0)+' / '+(w.next.cross||0)],
  ['Next shot / unknown',w=>(w.next.shot||0)+' / '+(w.next.unknown||0)],
  ['Shots in linked moves',w=>w.linkedShots],['Linked xG',w=>xg(w.linkedXG)],
  ['Team goals',w=>w.teamGoals],['Team shots',w=>w.shots],['Team xG',w=>xg(w.xG)],['Missing locations',w=>w.missingLocations]
]

function Teams({result:r,area}:{result:any,area:string}) {
  const head=labels(r.selection,r.windows)
  const rows:Metric[]=area==='exits'?[...exitRows,...shotRows]:[
    ...shotRows,['Shots in added time',w=>w.addedTimeShots],['Open-play crosses',w=>w.openCrosses],
    ['Box entries',w=>w.boxEntries],...exitRows]
  return <div className="ar-grid">{['us','opponent'].map((key,i)=>
    <Matrix key={key} windows={r.windows.map((w:any)=>w[key])} title={i?r.opponent:'Our team'}
      labels={head} rows={rows} detail={exitDetail}/>)}</div>
}

function Delivery({r,area}:{r:any,area:string}) {
  const q=r.selection, head=labels(q,r.windows), attack=area==='creation'
  const listKey=attack?'recipients':'receivers'
  const names=new Map<number,string>()
  for(const w of r.windows)for(const p of w[listKey]||[])names.set(p.id,p.name)
  function recipient(w:any,id:number) {
    const p=w[listKey]?.find((item:any)=>item.id===id)
    if(!attack||!p)return p
    const {unavailable,...fields}=p
    const time=known(p.minutes)?elapsed(p.minutes):'Unknown'
    return {...fields,time:unavailable?<span className="ar-amber">{unavailable}</span>:time}
  }
  const rows:Metric[]=attack?creationRows:[...oppositionRows]
  if(!attack && q.players?.length)rows.push(['Selected players’ goals',w=>w.selectedPlayerGoals])
  return <div className="ar-grid"><Matrix title={attack && !q.side?'Our team':r.opponent}
      windows={r.windows} labels={head} rows={rows}/>
    {names.size>0 && <div className="ar-stack">
      {[...names].map(([id,name])=><Matrix key={id} title={name} labels={head}
        windows={r.windows.map((w:any)=>recipient(w,id))}
        rows={attack?[
          ['Time on pitch',p=>p.time],['Received',p=>p.received],['Crosses received',p=>p.crosses],['Into the box',p=>p.boxEntries],
          ['Linked shots',p=>p.linkedShots],['Linked xG',p=>xg(p.linkedXG)]
        ]:[['Central receptions',p=>p.central]]}/>)}
      <p className="ar-note">{attack?'Estimated time on pitch includes stoppages in the selected score state. One move can involve several receivers.':'Up to three central receivers per period.'} A dash means no figure was supplied.</p>
    </div>}
  </div>
}

function Combinations({r}:{r:any}) {
  const q=r.selection, head=labels(q,r.windows), first=r.windows.find((w:any)=>w.players)
  const names=new Map<number,string>(first.players.map((p:any)=>[p.id,p.name]))
  const group:Metric[]=[['Shared minutes',w=>num(w.sharedMinutes)]]
  if(names.size===3)group.push(['Moves through all three',w=>w.moves],['Closed triangles',w=>w.loops],
    ['Gained '+(q.metres??10)+' m or more',w=>w.progressive],['Closed and advanced',w=>w.progressiveLoops],
    ['Shots from these moves',w=>w.shotsInPossession],['Linked xG',w=>xg(w.xG)],['Missing locations',w=>w.missingLocations])
  return <>
    <Matrix title={names.size===3?'Three-player moves':'Shared time'} windows={r.windows} labels={head} rows={group}/>
    <div className="ar-grid">
      <div className="ar-stack"><h3>Passes received</h3>
        {first.players.map((p:any,i:number)=><Matrix key={p.id} title={p.name} labels={head}
          windows={r.windows.map((w:any)=>w.players?.[i])} rows={[
            ['Received',x=>x.receptions],['Minutes',x=>num(x.minutes)],['Per 90 min',x=>num(x.per90)]
          ]}/>)}
      </div>
      <div className="ar-stack"><h3>Completed exchanges</h3>
        {first.pairs.map((p:any,i:number)=><Matrix key={i} title={names.get(p.a)+' / '+names.get(p.b)} labels={head}
          windows={r.windows.map((w:any)=>w.pairs?.[i])} rows={[
            ['From '+names.get(p.a),x=>x.aToB],['From '+names.get(p.b),x=>x.bToA],
            ['Shared minutes',x=>num(x.minutes)],['Total per 90 min',x=>num(x.per90)],
            ['Outside shared time',x=>x.excluded]
          ]}/>)}
      </div>
    </div>
  </>
}

function Spacing({r,players}:{r:any,players:Names}) {
  const q=r.selection, head=labels(q,r.windows), ids:number[]=q.players
  const name=(i:number)=>players[ids[i]] || 'Player '+ids[i]
  const pairs:Metric[]=[['Shared minutes',w=>num(w.sharedMinutes)],['Sample step',w=>num(w.sampleStepSeconds)+' s']]
  if(r.windows.some((w:any)=>known(w.expectedSamples))){
    pairs.push(['Valid samples',w=>fraction(w.samples,w.expectedSamples)],['Missing samples',w=>w.missingSamples])
  }
  ;[[0,1],[0,2],[1,2]].forEach(([a,b],i)=>{
    pairs.push([name(a)+' / '+name(b),w=>fraction(w.within8mAB_AC_BC[i],w.samples)],
      ['Without repeats',w=>fraction(w.withoutRepeats.within8m[i],w.withoutRepeats.samples)])
  })
  return <div className="ar-grid">
    <div className="ar-stack"><Matrix title="Within 8 m" windows={r.windows} labels={head} rows={pairs}/>
      <p className="ar-note">Counts use aligned samples. The second line removes consecutive identical positions for all three players.</p>
      <p className="ar-note">Depth runs from halfway towards goal. Negative lateral values mean left of centre.</p>
    </div>
    <div className="ar-stack">{ids.map((id,i)=>{
      const rows:Metric[]=[
        ['Starting slots, with / without ball',w=>w.startingPhaseSlots[i]?.join(' / ')],
        ['Mean depth',w=>signed(w.meanDepthFromHalfwayM[i])+' m'],
        ['Mean lateral position',w=>signed(w.meanLateralM[i])+' m'],
        ['Left channel',w=>fraction(w.leftThird[i],w.samples)]
      ]
      if(q.phase==='recovery')rows.push(['Depth change after 6 s',w=>known(w.depthChange6sM?.[i])?signed(w.depthChange6sM[i])+' m':'—'],
        ['Left channel after 6 s',w=>fraction(w.leftThirdAfter6s?.[i],w.samples)])
      return <Matrix key={id} title={name(i)} labels={head} windows={r.windows} rows={rows}/>
    })}</div>
  </div>
}

const excludedReasons:Record<string,string> = {
  'competition':'Different competition','no events':'No verified events','no exposure':'No time in this score state',
  'incomplete data':'Incomplete data','upcoming':'Upcoming fixture','no verified match':'No verified result'
}
function Exclusions({items,matches}:{items:any[],matches:Names}) {
  return items?.length?<div className="ar-excluded"><strong>Excluded</strong>
    {items.map(([key,reason])=><span key={key}>{typeof key==='number'?game(key,matches):key} · {excludedReasons[reason] || reason}</span>)}
  </div>:null
}

function Trends({r,matches}:{r:any,matches:Names}) {
  const head=labels(r.selection,r.windows)
  return <>
    <Matrix title={r.selection.side?'Opponents combined':'Our team combined'} windows={r.windows} labels={head} rows={[
      ['Matches included',w=>w.included.length+' / '+r.selection.matches.length],
      ['Minutes covered',w=>num(w.minutes,3)],...shotRows,['Successful exits',w=>fraction(w.completed,w.attempts)],
      ['Quick threats per exit loss',w=>fraction(w.threats,w.losses)]
    ]}/>
    <div className="ar-grid">{r.windows.map((w:any,i:number)=><div className="ar-stack" key={i}>
      <h3>{head[i]} · Match breakdown</h3>
      {w.included.map((m:any)=><p className="ar-row" key={m.match}>
        <strong>{game(m.match,matches)} · {num(m.min,3)} min</strong>
        <span>{m.completed}/{m.attempts} exits · {m.threats}/{m.losses} losses led to a threat</span>
      </p>)}
      <Exclusions items={w.excluded} matches={matches}/>
    </div>)}</div>
  </>
}

function Scout({r,matches}:{r:any,matches:Names}) {
  const next=r.nextOpponent
  if(!next)return null
  const other=next.otherGames
  return <section className="ar-context"><h3>Next opponent · {next.opponent} · {date(next.date)}</h3>
    {other?<p>{other.games} matches · {other.observedStarts} · {xg(other.xGForPerGame)} xG for and {xg(other.xGAgainstPerGame)} against per game</p>:
    next.priorMeetings?.length?<p>Previous meetings · {next.priorMeetings.map((id:number)=>game(id,matches)).join(', ')}</p>:
    <p>No verified scouting sample for this fixture.</p>}
    <small>{other?'Scouting figures describe the sample only.':next.priorMeetings?.length?next.limits:null}</small>
  </section>
}

function Context({r}:{r:any}) {
  if(!r.goals)return null
  const changes=r.provisionalChanges || r.provisionalOwnChanges || []
  const team=(side:number)=>side?r.opponent:'Our team'
  return <details className="ar-context">
    <summary>Match context · Goals, substitutes and changes</summary>
    {!r.goals.length && <p>No goals in this window.</p>}
    {r.goals.map(([p,t,s]:any[],i:number)=><p key={i}><b>H{p} · {t}</b> Goal · {team(s)}</p>)}
    {[...r.substitutions].sort((a,b)=>a[0]-b[0]).map(([min,s,names],i)=>
      <p key={i}><b>{min}′ · {team(s)}</b> On · {names.join(', ')}</p>)}
    <h3>Our provisional changes · {r.changeCount}</h3>
    {changes.map((x:any,i:number)=><p key={i}>
      <b>{displayClock(x.tick,undefined,r.windows,r.selection) || 'Tick '+x.tick}</b> {x.diff.join(' · ')}</p>)}
    {r.changeCount>changes.length && <p>Showing {changes.length} of {r.changeCount} changes.</p>}
    {!r.confirmedInstructions?.length && <small>No confirmed instructions in this selection.</small>}
    {r.confirmedInstructions?.map((entry:any,i:number)=><p key={i}>{entry.instruction || entry.label || entry.diff?.join(' · ') || 'Recorded instruction'} · {displayClock(entry.tick,undefined,r.windows,r.selection) || 'Tick '+entry.tick}</p>)}
    {r.opponentChanges===null && <small>Opponent instructions are unverified.</small>}
  </details>
}

function Memory({r,matches}:{r:any,matches:Names}) {
  if(!r.reviews?.length)return <p className="ar-empty">No shared decisions match these fixtures.</p>
  return <div className="ar-stack">
    {r.reviews.map((review:any,i:number)=><section className="ar-context" key={i}>
      <h3>{game(review.match,matches)} · {review.question || 'Untitled decision'}</h3>
      <p><b>Manager’s verdict</b> {review.verdict || 'No verdict recorded'}</p>
      {review.checks.map((c:any,j:number)=><p key={j}><b>{c.match?game(c.match,matches):'Follow-up'} · {titleCase(c.status)}</b> {c.finding || 'No finding recorded'}</p>)}
      {review.moreChecks>0 && <small>{review.moreChecks} more follow-ups in the notebook.</small>}
    </section>)}
    {r.more>0 && <p className="ar-note">{r.more} more shared decisions. Select fewer fixtures to narrow this list.</p>}
    <p className="ar-note">Only decisions shared for this review are visible.</p>
  </div>
}

const feeLabels:Record<string,string>={unknown:'Budget check unavailable',over:'Above budget',within:'Within budget',straddles:'Range crosses budget'}
const rangeText=(r:number[])=>r?.length?r.map(n=>num(n)).join(' – '):'Unknown'
function Recruitment({r}:{r:any}) {
  const person=(p:any)=><div className="ar-player" key={p.id}>
    <div className="ar-row"><strong>{p.name} · {p.age??'Age unknown'}</strong>
      <b>{known(p.fit20)?num(p.fit20)+' / 20':'Fit unknown'}{known(p.deltaVsBest)?' · '+signed(p.deltaVsBest)+' vs best':''}</b>
    </div>
    <div className="ar-attributes">{r.equalWeights.map((key:string,i:number)=>
      <div key={key}><span>{titleCase(key)}</span><b>{num(p.ratings[i])}</b></div>)}</div>
    <p>{p.option==='incumbent'?'Current player':titleCase(p.option)} · {known(p.weeklyWage)?num(p.weeklyWage)+' per week':'Wage unknown'} · {p.available===true?'Available':p.available===false?'Unavailable':'Availability unknown'}{p.availableFrom?' until '+date(p.availableFrom):''}</p>
    {p.option!=='incumbent' && <p>Fee {rangeText(p.feeRange)} · {feeLabels[p.feeBudget]}</p>}
    {p.option==='loan' && <p>{known(p.weeks)?p.weeks+' weeks':'Term unknown'} · {known(p.wageShare)?num(p.wageShare*100)+'% wage share':'Share unknown'} · Total {rangeText(p.termCost)}</p>}
  </div>
  const roles:Record<string,string>={physical:'Physical striker',link:'Link striker',runner:'Runner'}
  return <>
    <p className="ar-note">{roles[r.role]} · Four equally weighted attributes out of 20.
      {known(r.selection.budget)?' Fee budget '+num(r.selection.budget)+'.':''} Amounts use the save’s units.</p>
    <div className="ar-grid">
      <section className="ar-stack"><h3>Current forwards</h3>{r.incumbents.map(person)}
        {!r.incumbents.length && <p className="ar-empty">No current striker available for comparison.</p>}</section>
      <section className="ar-stack"><h3>External options</h3>{r.external.map(person)}
        {!r.external.length && <p className="ar-empty">No verified external targets match this selection.</p>}
        {r.otherOptions>0 && <p className="ar-note">{r.otherOptions} further options outside the top four.</p>}
        {r.outsideAge>0 && <p className="ar-note">{r.outsideAge} outside the age range.</p>}</section>
    </div>
  </>
}

function Cover({r}:{r:any}) {
  const filled=r.assignments.filter((a:any)=>a.player!=null).length
  return <div className="ar-stack">
    <h3>{filled} of {r.assignments.length} positions covered by distinct eligible players</h3>
    <p className="ar-note">Slots show the position with the ball, then without it. One player can qualify for several slots.</p>
    {r.assignments.map((a:any)=><div className="ar-row ar-cover" key={a.slot}>
      <b>{r.selection.slots[a.slot].join(' → ')}</b>
      <strong className={a.name?'':'ar-amber'}>{a.name || 'Unfilled'}</strong>
      <span>{a.legalChoices} eligible · {a.unverified} unverified{a.example?' incl. '+a.example:''}</span>
    </div>)}
  </div>
}

function SummaryOnly({r}:{r:any}) {
  if(!r.totalsUsThenOpponent)return <p className="ar-empty">No verified events for {r.opponent || 'this selection'}. Choose a fixture with replay data.</p>
  return <>
    <p className="ar-empty">Only full-match totals are available. Time, score and player filters cannot be applied.</p>
    <Matrix title="Full match" windows={r.totalsUsThenOpponent} labels={['Our team',r.opponent]}
      rows={[['Goals',w=>w.goals],['Shots',w=>w.shots],['On target',w=>w.onTarget],['Expected goals',w=>xg(w.xG)]]}/>
  </>
}

function Answer({area,result:r,matches={},players={}}:Omit<ResultProps,'inspect'>) {
  if(r.reason)return <p className="ar-empty">{area==='memory'?
    'No notebook access for this review. Only explicitly shared decisions can appear here.':
    r.reason==='No verified squad'?'A verified squad snapshot is needed for this comparison.':r.reason}</p>
  if(area==='memory')return <Memory r={r} matches={matches}/>
  if(area==='recruitment')return <Recruitment r={r}/>
  if(area==='cover')return <Cover r={r}/>
  if(r.comparison)return <div className="ar-grid">{r.comparison.map((item:any)=>
    <section className="ar-stack" key={item.match}>
      <h3>{item.opponent} · {titleCase(item.coverage)}</h3>
      {item.windows.length?<><Windows windows={item.windows} head={labels(r.selection,item.windows)}/>
        {item.windows.some((w:any)=>!w.unavailable) &&
          <Delivery r={{...item,selection:r.selection}} area={area}/>}</>:
        <p className="ar-empty">No verified events for this fixture.</p>}
    </section>)}</div>
  if(!r.windows?.length)return r.excluded?.length?<p className="ar-empty">No verified comparison for these fixtures.</p>:<SummaryOnly r={r}/>
  if(area==='trends')return <Trends r={r} matches={matches}/>
  return <>
    {area==='exits'&&<ExitReading r={r}/>}
    <Windows windows={r.windows} head={labels(r.selection,r.windows)}/>
    {r.windows.some((w:any)=>!w.unavailable) && <>
      {(area==='change'||area==='exits') && <Teams result={r} area={area}/>}
      {(area==='creation'||area==='opposition') && <Delivery r={r} area={area}/>}
      {area==='combinations' && <Combinations r={r}/>}
      {area==='spacing' && <Spacing r={r} players={players}/>}
    </>}
  </>
}

export function AnalyticsResults({area,result:r,inspect,players={},matches={}}:ResultProps) {
  const notes:string[]=limitsList(r.limits)
  return <div className="analysis-results" data-area={area}>
    {r.squadDate && <p className={r.coverage==='historical only'?'ar-empty':'ar-note'}>
      Squad records · {date(r.squadDate)}{r.coverage==='historical only'?' · Historical only. Current fitness, eligibility and availability are unverified.':''}
    </p>}
    <Answer area={area} result={r} players={players} matches={matches}/>
    <Exclusions items={r.excluded} matches={matches}/>
    {!!r.evidence?.length && <div className="ar-evidence">
      <strong>Inspect moves</strong>
      {r.evidence.map((ref:any)=>{
        const windows=r.comparison?.find((row:any)=>row.match===ref.match)?.windows || r.windows || []
        const time=ref.time || displayClock(ref.tick,ref.period,windows,r.selection)
        return <button type="button" key={ref.tag} data-event={ref.event} onClick={()=>inspect(ref)}>
          <Icon id="ball"/><span>{r.selection.matches?.length>1?game(ref.match,matches)+' · ':''}{time} · Event {ref.event}</span>
          <Icon id="next"/>
        </button>
      })}
    </div>}
    <Context r={r}/>
    {area==='opposition' && <Scout r={r} matches={matches}/>}
    <footer className="ar-limits">
      <strong>{r.source} · {date(r.asOf)}</strong>
      {notes.map((line,i)=><span key={i}>{line}</span>)}
      {area==='trends' && !!r.windows?.length && <span>Rates use total attempts or losses across included matches. A fixture can qualify for one period only.</span>}
      {!!r.windows?.length && area!=='trends' && <span>Scores show our team first. A dash means the figure is unavailable.</span>}
    </footer>
  </div>
}
