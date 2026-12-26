import {useState} from 'react'
import {Art,Icon} from './club'
import {day} from './model'

export type View='overview'|'players'|'tactics'|'development'
export type Period={season:number,from:string,to:string,competition?:string}
export type Paged={offset:number,total:number,next:number|null}
type Header={period:Period,coverage:string,asOf:string,source:string}
type Counted=Header&{counts:{played:number,results:number,xG:number,sheets:number,plans:number}}
type Pair=[number,number]|null
type Span={first:string,last:string,played:number}
type RecordLine={games:number,wins:number,draws:number,losses:number,goals:Pair,xG:Pair,xGGames:number,xGDPerGame:number|null}
type Match={match:number,date:string,competition:string,venue:string,opponent:string,score:Pair}
type Fixture=Match&{xG:Pair,opening:{formation:string,against:string,mentality:string,changes:number|null}|null,sheet?:boolean}
type Overview=Counted&Paged&{view:'overview',team:RecordLine,comparison:(RecordLine&Span)[],rows:Fixture[]}
type Tactic=Counted&Paged&{view:'tactics',team:RecordLine,recent:Fixture[],group:string,
  rows:(RecordLine&{formation:string,mentality:string,against:string|null,changed:number})[]}
type Stats={minutes:number,rating:number|null,goals:number,assists:number,shots:number,onTarget:number,
  xG:number,npxG:number,completed:number,attempted:number}
type Form=Stats&{apps:number,starts:number,xG90:number|null}
type Player={player:number,name:string}
type Players=Counted&Paged&{view:'players',players:number,conflicts:number,minutes:number,appearances:number}&(
  {rows:(Form&Player)[],sort:string}|Player&{form:Form,comparison:(Form&Span&{sheets:number})[],
  rows:(Match&Stats&{status:'played'|'absent'|'unverified',starter:boolean})[]})
type Value=[string,number|null,number|null]
type Reading=Player&{compared:number,up:number,down:number,examples:Value[],status:string}
type Development=Header&{view:'development',observations:number,first:string|null,last:string|null,compared:number,
  players:number,changed:number,conflicts:number,up:number,down:number}&(
  (Paged&{rows:Reading[]})|{detail:Reading,attributes:Value[]})
export type Data=Overview|Players|Tactic|Development
export type Pick=(player:Player)=>void
export const fullDate=(d:string)=>day(d,{day:'numeric',month:'short',year:'numeric'})
const fmt=(n:number|null,places=2)=>n==null?'—':n.toFixed(places)
const pair=(v:Pair,decimals=0)=>v?v.map(n=>fmt(n,decimals)).join(' – '):'—'
const signed=(x:number|null)=>x==null?'—':(x>0?'+':'')+fmt(x)
const attr=(key:string)=>key.charAt(0).toUpperCase()+key.slice(1).replaceAll('_',' ')
const count=(n:number,word:string)=>n+' '+word+(n===1?'':'s')
const when=(m:Span)=>day(m.first)+(m.first===m.last?'':' – '+day(m.last))
const wdl=(t:RecordLine)=>t.games?t.wins+'W '+t.draws+'D '+t.losses+'L':'—'
const outcome=(g:Pair)=>g?g[0]===g[1]?'D':g[0]>g[1]?'W':'L':''
function Score({goals}:{goals:Pair}){
  return goals?<span className="ss-score"><b data-score={outcome(goals)}>{outcome(goals)}</b>{pair(goals)}</span>:<>—</>
}
function Opponent({match:m}:{match:Match}){
  return <div className="ss-opponent"><Art name={m.opponent}/><div>{m.opponent} <span>({m.venue})</span>
    <small>{day(m.date)} · {m.competition}</small></div></div>
}
function PlayerButton({row,open}:{row:Player,open:Pick}){
  return <button className="ss-player" data-player={row.player} onClick={()=>open(row)}><span>{row.name}</span><Icon id="right"/></button>
}
function Facts({team:t}:{team:RecordLine}){
  return <div className="ss-record"><b>{wdl(t)}</b><span>Goals <strong>{pair(t.goals)}</strong></span>
    <span>xG <strong>{pair(t.xG,2)}</strong></span><span>xG difference per game <strong>{signed(t.xGDPerGame)}</strong></span>
    {t.xGGames!==t.games&&<span>xG covers {t.xGGames} of {t.games} results</span>}</div>
}
function Fixtures({rows,plans=false}:{rows:Fixture[],plans?:boolean}){
  const ceiling=Math.max(1,...rows.flatMap(r=>r.xG??[]))
  return <table className={'ss-table ss-fixtures'+(plans?' ss-starts':'')} aria-label={plans?'Opening plans by match':'Season results'}>
    <thead><tr><th>Opponent</th><th>Result</th>
      {plans?<><th>Plan</th><th>Faced</th><th>Changes</th><th className="ss-wide">xG for – against</th></>:
        <><th className="ss-chance"><span>xG for</span><span>Against</span></th><th className="ss-wide">Opening plan</th></>}</tr></thead>
    <tbody>{rows.map(m=><tr key={m.match}>
      <th scope="row"><Opponent match={m}/></th><td><Score goals={m.score}/></td>
      {plans?<><td>{m.opening?.formation}<small>{m.opening?.mentality}</small></td>
        <td>{m.opening?.against}</td><td>{m.opening?.changes??'—'}</td><td className="ss-wide">{pair(m.xG,2)}</td></>:
      <><td className="ss-chance">{m.xG?<div className="ss-xg"><strong>{fmt(m.xG[0])}</strong>
        <div aria-hidden="true"><i style={{width:(50*m.xG[0]/ceiling)+'%'}}/><i style={{width:(50*m.xG[1]/ceiling)+'%'}}/></div>
        <strong>{fmt(m.xG[1])}</strong></div>:<span>Unavailable</span>}</td>
        <td className="ss-wide">{m.opening?<>{m.opening.formation}<small>{m.opening.mentality}</small></>:<small>Unavailable</small>}</td></>}
    </tr>)}</tbody></table>
}
function TeamForm({data:d}:{data:Overview}){
  const c=d.counts
  return <>
    <Facts team={d.team}/>
    <div className="ss-columns">
      <div><h3>Match by match</h3><Fixtures rows={d.rows}/>
        <p className="ss-note">Club score first. Each pair of bars shows expected goals on the same scale across this page.</p>
      </div>
      <div className="ss-side">
        <h3>Recent form</h3>
        {d.comparison.length===2?<><table className="ss-table ss-comparison"><thead><tr><th>Last {2*d.comparison[0].played} games</th>
          {d.comparison.map((t,i)=><th key={i}>{when(t)}</th>)}</tr></thead>
          <tbody>{['Results','Goals','xG for','xG against','xG diff / game'].map((k,i)=>
            <tr key={k}><th scope="row">{k}</th>{d.comparison.map((t,j)=>
              <td key={j}>{[wdl(t),pair(t.goals),fmt(t.xG?.[0]??null),fmt(t.xG?.[1]??null),signed(t.xGDPerGame)][i]}</td>)}</tr>)}
          </tbody></table>
          <p className="ss-note">{d.comparison.every(t=>t.games===t.played&&t.xGGames===t.played)?
            'Both periods include results and xG for every fixture.':
            d.comparison.map(t=>when(t)+' · '+t.games+'/'+t.played+' results, '+t.xGGames+'/'+t.played+' xG records').join(' / ')}</p></>:
          <p className="ss-note">Two played fixtures are needed for a form comparison.</p>}
        <h3>Available evidence</h3>
        <dl className="ss-list">{([['Results',c.results],['Expected goals',c.xG],['Player records',c.sheets],['Opening plans',c.plans]] as const)
          .map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n} of {c.played}</dd></div>)}</dl>
      </div>
    </div>
  </>
}
function Tactics({data:d}:{data:Tactic}){
  return <>
    <Facts team={d.team}/>
    <div className="ss-message">{d.total===1?(d.group==='plan'?'One opening plan recorded. ':'One match-up recorded. '):''}
      {d.counts.plans} of {d.counts.played} games have opening plans. Full-time outcomes include tactical changes and substitutions.</div>
    <table className="ss-table ss-tactics" aria-label="Opening plan comparisons">
      <thead><tr><th>Opening plan</th><th>Played</th><th>Results</th><th className="ss-wide">Goals</th><th>xG</th>
        <th className="ss-wide">xG diff / game</th><th className="ss-wide">Plan changed</th></tr></thead>
      <tbody>{d.rows.map((r,i)=><tr key={i}><th scope="row">{r.formation} · {r.mentality}{r.against&&<small>v {r.against}</small>}</th>
        <td>{r.games}</td><td>{wdl(r)}</td><td className="ss-wide">{pair(r.goals)}</td><td>{pair(r.xG,2)}
          {r.xGGames!==r.games&&<small>in {r.xGGames}/{r.games}</small>}</td>
        <td className="ss-wide">{signed(r.xGDPerGame)}</td><td className="ss-wide">{r.changed} of {r.games}</td></tr>)}</tbody>
    </table>
    <h3>Latest {d.recent.length} with a recorded plan</h3><Fixtures rows={d.recent} plans/>
    <p className="ss-note">Changes count recorded instruction changes. The starting shape alone cannot explain the final score.</p>
  </>
}

function PlayerForm({data:d,open}:{data:Players,open:Pick}){
  const c=d.counts
  if('form' in d){
    const f=d.form
    return <>
      <div className="ss-record"><b>{count(f.apps,'appearance')} · {count(f.starts,'start')}</b><span>{f.minutes} min</span>
        <span>{count(f.goals,'goal')} · {count(f.assists,'assist')}</span><span>xG <strong>{fmt(f.xG)}</strong></span>
        <span>Non-penalty xG <strong>{fmt(f.npxG)}</strong></span><span>xG / 90 <strong>{fmt(f.xG90)}</strong></span>
        <span>Avg rating <strong>{fmt(f.rating)}</strong></span></div>
      {f.minutes<90&&<p className="ss-warning">Under 90 minutes played. Treat per-90 figures with caution.</p>}
      <div className="ss-columns">
        <div><h3>Match log</h3><table className="ss-table ss-log" aria-label="Player match log">
          <thead><tr><th>Opponent</th><th className="ss-wide">Result</th><th>Min</th><th>G / A</th>
            <th className="ss-wide">Shots</th><th>xG</th><th className="ss-wide">npxG</th><th>Rating</th></tr></thead>
          <tbody>{d.rows.map(m=><tr key={m.match}>
            <th scope="row"><Opponent match={m}/></th><td className="ss-wide"><Score goals={m.score}/></td>
            {m.status==='played'?<><td>{m.minutes}<small>{m.starter?'Start':'Sub'}</small></td><td>{m.goals} / {m.assists}</td>
              <td className="ss-wide">{m.shots}</td><td>{fmt(m.xG)}</td><td className="ss-wide">{fmt(m.npxG)}</td>
              <td><strong>{fmt(m.rating)}</strong></td></>:<td colSpan={6}>{m.status==='absent'?'Did not play':'No player records'}</td>}
          </tr>)}</tbody></table>
          <p className="ss-note">{f.onTarget} of {f.shots} shots on target · {f.completed} of {f.attempted} passes completed. {c.sheets} of {c.played} team sheets available.</p>
        </div>
        <div className="ss-side"><h3>Recent form</h3>{d.comparison.length===2?<table className="ss-table ss-comparison">
          <thead><tr><th>Club fixtures</th>{d.comparison.map((t,i)=><th key={i}>{when(t)}</th>)}</tr></thead>
          <tbody>{['Team sheets','Appearances','Minutes','Goals / assists','xG','Non-penalty xG','Avg rating'].map((key,i)=><tr key={key}>
            <th scope="row">{key}</th>{d.comparison.map((t,j)=><td key={j}>{[t.sheets+' / '+t.played,t.sheets?t.apps:'—',t.sheets?t.minutes:'—',
              t.apps?t.goals+' / '+t.assists:'—',t.apps?fmt(t.xG):'—',t.apps?fmt(t.npxG):'—',fmt(t.rating)][i]}</td>)}</tr>)}</tbody>
        </table>:<p className="ss-note">Two club fixtures are needed to compare periods.</p>}
        <p className="ss-note">Ratings average appearances. Each period spans the same number of club matches. Playing time may differ.</p></div>
      </div>
    </>
  }
  return <>
    <p className="ss-message">{d.players} players · {d.appearances} appearances · {d.minutes.toLocaleString('en-GB')} minutes from {c.sheets} of {c.played} team sheets.
      {d.conflicts>0&&' '+d.conflicts+' conflicting identities excluded.'}</p>
    {d.rows.length?<table className="ss-table ss-ranks" aria-label="Player performance">
      <thead><tr><th>Player</th><th className="ss-wide">Apps</th><th className="ss-wide">Starts</th>
        <th>Min</th><th className="ss-wide">G</th><th className="ss-wide">A</th><th className="ss-wide">Shots</th>
        <th>xG</th><th className="ss-wide">npxG</th><th className="ss-wide">xG / 90</th><th>Rating</th></tr></thead>
      <tbody>{d.rows.map(r=><tr key={r.player}>
        <th scope="row"><PlayerButton row={r} open={open}/><small className="ss-narrow">{count(r.apps,'app')} · {r.goals} G · {r.assists} A · {count(r.shots,'shot')}<br/>{fmt(r.npxG)} npxG · {fmt(r.xG90)} xG/90</small></th>
        <td className="ss-wide">{r.apps}</td><td className="ss-wide">{r.starts}</td><td>{r.minutes}</td>
        <td className="ss-wide">{r.goals}</td><td className="ss-wide">{r.assists}</td><td className="ss-wide">{r.shots}</td>
        <td>{fmt(r.xG)}</td><td className="ss-wide">{fmt(r.npxG)}</td><td className="ss-wide">{fmt(r.xG90)}</td><td><strong>{fmt(r.rating)}</strong></td>
      </tr>)}</tbody></table>:<p className="ss-empty">No players match these filters. Clear the name or lower the minutes threshold.</p>}
    <p className="ss-note">Choose a player for the match log. xG includes penalties. npxG excludes them. Short appearances can inflate per-90 rates.</p>
  </>
}
function Readings({data:d,open}:{data:Development,open:Pick}){
  const [all,setAll]=useState(false)
  const both=d.observations>1
  if(!d.first||!d.last)return <p className="ss-empty">No squad readings in this period. Choose a wider date range or check the next save.</p>
  const first=day(d.first),last=day(d.last)
  const header=<p className="ss-message">{both?<><strong>{first} – {fullDate(d.last)}</strong> · {d.changed} of {d.compared} comparable players changed.
    {' '}{d.players-d.compared} with one reading. {d.conflicts>0&&d.conflicts+' conflicting identities excluded.'}</>:
    <><strong>One reading · {fullDate(d.first)}</strong>. A second dated save is needed to compare attributes.</>}</p>
  if('detail' in d){
    const p=d.detail
    const cells=d.attributes.filter(([,a,b])=>all||a!==b||!p.compared)
    return <>
      <p className="ss-message">{p.compared?<>{first} – {fullDate(d.last)} · {p.up} up and {p.down} down across {p.compared} attributes.</>:
        <>One reading for {p.name} on {fullDate(p.status==='first only'?d.first:d.last)}. No comparison available.</>}</p>
      {!!p.compared&&<label className="ss-check"><input type="checkbox" checked={all} onChange={e=>setAll(e.target.checked)}/>Include unchanged attributes</label>}
      {cells.length?<div className="ss-attribute-list">{cells.map(([key,a,b])=>
        <div className="ss-attribute" key={key}><strong>{attr(key)}</strong>
          <span>{a&&b?a+' → '+b:(a??b)}</span>
          <b className={a&&b&&a<b?'ss-up':'ss-down'}>{a&&b&&a!==b?(b>a?'+':'')+(b-a):''}</b>
        </div>)}</div>:<p className="ss-empty">All comparable attributes stayed the same.</p>}
    </>
  }
  return <>
    {header}
    {d.rows.length?<table className="ss-table ss-reading" aria-label="Dated attributes">
      <thead><tr><th>Player</th>{both?<><th className="ss-wide">Attributes compared</th><th>Up</th><th>Down</th><th>Examples</th></>:<th>Reading</th>}</tr></thead>
      <tbody>{d.rows.map(r=><tr key={r.player}>
        <th scope="row"><PlayerButton row={r} open={open}/></th>
        {r.compared?<><td className="ss-wide">{r.compared}</td><td className={r.up?'ss-up':''}>{r.up?'+'+r.up:0}</td>
          <td className={r.down?'ss-down':''}>{r.down?'−'+r.down:0}</td>
          <td>{r.examples.map(([key,a,b])=><span key={key}>{attr(key)} {a} → {b}</span>)}{!r.examples.length&&'Unchanged'}</td></>:
          <td colSpan={both?4:1}>{r.status==='first only'?first:last} only</td>}
      </tr>)}</tbody></table>:<p className="ss-empty">No player matches this name. Try a shorter search.</p>}
  </>
}
export function Results({data:d,open}:{data:Data,open:Pick}){
  if(d.view==='development')return <><Readings data={d} open={open}/>
    <p className="ss-note">Visible attributes on the 1–20 scale. Includes players on loan. Changes between the first and last reading cannot establish a training effect or current availability.</p></>
  if(!d.counts.played)return <p className="ss-empty">No played fixtures in this selection. Widen the dates or choose another competition.</p>
  if(d.coverage==='unavailable')return <p className="ss-empty">{d.counts.played} played, but no verified {d.view==='players'?'player records':d.view==='tactics'?'opening plans':'scores'} here. Try another period or competition.</p>
  if(d.view==='overview')return <TeamForm data={d}/>
  if(d.view==='tactics')return <Tactics data={d}/>
  return <PlayerForm data={d} open={open}/>
}
