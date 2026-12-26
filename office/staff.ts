import {Decision,Event,Game,evidence} from './model'

export type StaffDraft={role:string,check:string}

// A comparison of full halves for the opposition question only. Keep the
// manager's verdict and the notebook entirely outside this calculation.
export function staffReport(game:Game,question:Decision){
  if(question.kind!=='ten')return
  const result=evidence(game,question)
  if(!result)return
  const receiver=game.control.rosters[1].find(p=>p.id===question.subjects[0])
  if(!receiver||!receiver.name||game.control.rosters[1].filter(p=>p.name===receiver.name).length!==1)return
  const [,second]=result.halves
  const halves=result.halves.map(h=>({
    shots:h.values.Shots.events.length,xg:h.values.xG.unit,
    receptions:h.values['Final-third receptions'].events.length
  }))
  const [a,b]=halves
  const figures={name:receiver.name,halves}
  if(result.halves.some(h=>h.missing||h.mins!==45))
    return {...figures,reason:'The player needs two full halves with known reception locations for staff to compare them.'}
  const totals=game.stats?.[1]
  if(a.xg===null||b.xg===null||result.halves.some(h=>h.values.Shots.events.some(e=>e.xg==null||e.xg<0||e.xg>1))||
    totals&&(totals.shots!==a.shots+b.shots||!Number.isFinite(totals.xg)||Math.abs(totals.xg-a.xg-b.xg)>.001))
    return {...figures,reason:'The replay lacks complete, consistent shot data for a staff comparison.'}
  if(b.shots>=a.shots||+b.xg.toFixed(3)>=+a.xg.toFixed(3)||!a.receptions||b.receptions<a.receptions)return figures

  // Follow only events after the reception, never a prior shot or the next move.
  const moves=second.values['Final-third receptions'].events.map(e=>{
    const seq=result.sequence(e)
    return seq.slice(seq.indexOf(e))
  }).filter(move=>move.every(e=>typeof e.t==='string'&&/^\d{1,3}:[0-5]\d$/.test(e.t)))
  const shot=(move:Event[])=>move.find(e=>e.k==='shot')
  const goal=moves.find(m=>shot(m)?.result==='Goal'&&shot(m)?.actor===receiver.id)
  const other=moves.find(m=>m.length>1&&!shot(m))
  const pair=goal&&other?[other,goal]:undefined
  const finish=goal&&shot(goal)
  const share=finish?.xg&&b.xg>0?Math.round(finish.xg/b.xg*100):0
  const coach={
    role:'Defensive coach',
    reading:'Their shot count and xG fell after the break. Next match, I’d count how many shots we allow inside the box.',
    check:'In the first 15 minutes, count opposition shots and mark how many came from inside the box.'
  }
  const analyst={
    role:'Analyst',
    reading:receiver.name+(a.receptions===b.receptions?' received just as many passes':' received more passes')+' in the final third after the break.'+
      (share&&finish?' His goal at '+finish.t+' accounted for '+share+'% of their second-half xG.':' I’d watch what the receiver does next.'),
    check:'Can their main receiver turn towards goal? Check his first three final-third receptions. Note unclear turns or fewer than three receptions.'
  }
  return {...figures,pair,views:[coach,analyst]}
}
