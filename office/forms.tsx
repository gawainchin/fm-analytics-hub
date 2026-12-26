import type {StaffDraft} from './staff'
import {useState} from 'react'
import {api,scoped,Check,day,Decision,Match,nextBackup,Office,targetFor,venue} from './model'
type Counts={decisions:number,followups:number,conflicts:number}
const count=(n:number,label:string)=>n+' '+label+(n===1?'':'s')
type Refresh=(message:string)=>Promise<void>
function message(e:unknown){return e instanceof Error?e.message:'Could not reach the Office. Please retry.'}

export function Notebook({office}:{office:Office}){
  const {reviews,config}=office
  return <section>
    <h2>{office.profile.club} · Demo notebook</h2>
    <p>{count(reviews.decisions.length,'decision')} · {count(reviews.followups.length,'match plan')}</p>
    <p>Choose a question in the inbox, review its evidence and save a verdict for the next match.
      Your notes stay in the local demo database.</p>
    <a className="act outline" href={'/api/v1/'+scoped(config.scope,'export')} download>Download notebook</a>
  </section>
}

export function Plan({office,c,d,draft,source,refresh}:{office:Office,c:Check,d:Decision,draft?:string,source:(text?:string)=>void,refresh:Refresh}){
  const target=targetFor(c,office)
  const earlier=!!c.finding&&office.config.today<c.fixture.date
  const [text,setText]=useState(draft??(target?.played?c.finding??'':c.check))
  const [editing,setEditing]=useState(draft!==undefined)
  const [error,setError]=useState(''),[busy,setBusy]=useState(false)
  async function save(){
    if(!text.trim()||busy)return
    setBusy(true)
    try{
      const ref={parent:c.parent,fixture:c.fixture,expected_rev:c.rev}
      if(target?.played&&target.match){
        await api(scoped(office.config.scope,'finding'),'PATCH',{...ref,match:target.match,text:text.trim()},office.refresh?.generation)
        await refresh('Finding saved for '+target.opponent+'. Your original plan is unchanged.')
      }else if(target&&!target.played){
        await api(scoped(office.config.scope,'followup'),'PATCH',{...ref,check:text.trim()},office.refresh?.generation)
        await refresh('Observation saved locally.')
      }
    }catch(e){setError(message(e))}finally{setBusy(false)}
  }
  const match=office.config.matches.find(m=>m.match===d.match)
  return <>
    <h2>{target?target.opponent+' '+venue(target.venue):earlier?'Finding from a later report':'Fixture needs confirmation'}</h2>
    <p>{c.fixture.competition} · {day(c.fixture.date,{day:'numeric',month:'long',year:'numeric'})} {c.player&&' · '+c.player}</p>
    {!target&&!earlier&&<p className="hint">The saved fixture no longer has one exact match. The original observation is preserved.</p>}
    <h3>{target?.played||c.finding?'What you planned to watch':'What to watch'}</h3>
    {target&&!target.played&&!c.finding?<><label htmlFor="watch">Next observation</label>
      <textarea id="watch" rows={3} maxLength={2000} value={text} onChange={e=>setText(e.target.value)}/>
      <div className="actionbar"><button className="act" onClick={save} disabled={busy||!text.trim()||text.trim()===c.check}>Save observation</button>
        {text!==c.check&&<span className="draft-note">Unsaved draft</span>}</div></>:<p className="plan-text">{c.check}</p>}
    {(target?.played||c.finding)&&<section className="finding">
      <h3>What happened</h3>
      {earlier&&<p className="hint">This finding comes from a later report. Open that report to edit it.</p>}
      {editing&&target?.played?<><label htmlFor="finding">What did you notice against {target.opponent}?</label>
        <textarea id="finding" autoFocus rows={3} maxLength={2000} value={text}
          placeholder="Describe what you saw or what remains unclear." onChange={e=>setText(e.target.value)}/>
        <div className="actionbar">
          <button className="act" disabled={busy||!text.trim()||text.trim()===c.finding} onClick={save}>Save finding</button>
          <button className="cancel" disabled={busy} onClick={()=>{setEditing(false);setText(c.finding??'');setError('')}}>Cancel</button>
          {text!==(c.finding??'')&&<span className="draft-note">Unsaved draft</span>}
        </div></>:<>
        {c.finding?<p className="plan-text">{c.finding}</p>:<p>No finding recorded yet.</p>}
        {target?.played&&<button className="act" onClick={()=>setEditing(true)}>{c.finding?'Edit finding':'Record finding'}</button>}
      </>}
    </section>}
    {error&&<div role="alert" className="veto">{error}</div>}
    <h3>Original decision · {match?.opponent||'Saved review'}</h3>
    <p>{d.question}</p><p className="hint">{d.verdict||'No verdict recorded'}{d.reason?' · '+d.reason:''}</p>
    <button className="act outline" disabled={busy} onClick={()=>source(target?.played&&!editing?undefined:text)}>{d.kind==='manual'?'Open original review':'Review original evidence'}</button>
  </>
}

export function Carry({office,d,next,refresh,suggestion}:{suggestion?:StaffDraft,office:Office,d:Decision,next:Match,refresh:Refresh}){
  const manual=d.kind==='manual'
  const [question,setQuestion]=useState(d.question)
  const [text,setText]=useState(suggestion?.check??''),[verdict,setVerdict]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false)
  const ready=!!(question.trim()&&text.trim()&&verdict&&!busy)
  async function save(){
    if(!ready)return
    setBusy(true)
    try{
      const review=manual?{...d,question:question.trim(),original:question.trim()}:d
      const r=await api<Counts>(scoped(office.config.scope,'import'),'POST',nextBackup(office.config.scope,review,next,text.trim(),verdict),office.refresh?.generation)
      if(r.decisions!==1||r.followups!==1)throw Error('Reopen the Office to check the saved decision.')
      await refresh('Decision saved for '+next.opponent+'.')
    }catch(e){setError(message(e))}finally{setBusy(false)}
  }
  return <section className="decision-form">
    {manual&&<><h2>Manual review</h2><label htmlFor="question">What question did this match raise?</label>
      <textarea id="question" rows={2} maxLength={2000} value={question} onChange={e=>setQuestion(e.target.value)}/>
      <p className="muted">This review uses your own observations. No event comparison will be attached.</p></>}
    <div className="over">Next match · {day(next.date)}</div><h3>Your verdict</h3>
    <div className="seg" role="group" aria-label="Your verdict">{['Keep','Adjust','Test again','Inconclusive'].map(v=>
      <button key={v} aria-pressed={v===verdict} onClick={()=>setVerdict(v)}>{v}</button>)}</div>
    <label htmlFor="watch">What will you watch against {next.opponent} on {day(next.date)}?</label>
    {suggestion&&<p className="muted">{suggestion.role} draft · Edit as needed or close to discard.</p>}
    <textarea id="watch" rows={suggestion?6:2} maxLength={2000} value={text} placeholder="Write your next observation" onChange={e=>setText(e.target.value)}/>
    <p className="muted">Choose a verdict and add an observation. Any tactical change stays unconfirmed.</p>
    <button className="act" disabled={!ready} onClick={save}>Take to {next.opponent}</button>
    {error&&<div className="veto" role="alert">{error}</div>}
  </section>
}
