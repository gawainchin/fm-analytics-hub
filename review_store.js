// Resolve a saved plan against exactly one fixture in the demo calendar.
const uid=()=>crypto.randomUUID()
const fixture=f=>({fid:f.fixture_id||null,team:f.opponent_id,venue:f.venue,date:f.date,competition:f.competition||''})
const key=f=>JSON.stringify(f.fid?['fixture',f.fid]:[f.team,f.venue,f.date,f.competition])
function resolve(t,list){
 const matches=list.filter(f=>t.match?f.match===t.match:
  t.fixture.fid?f.fixture_id===t.fixture.fid&&f.opponent_id===t.fixture.team:key(fixture(f))===key(t.fixture))
 if(matches.length!==1)return null
 const row=matches[0],expected=t.fixture
 if(row.ambiguous||row.played&&!row.match||t.match&&!row.played||
    row.opponent_id!==expected.team||row.date!==expected.date||row.venue!==expected.venue||
    (row.competition||'')!==expected.competition||expected.fid&&row.fixture_id!==expected.fid)return null
 return matches[0]
}
module.exports={resolve,fixture,uid}
