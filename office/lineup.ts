// Match-local player ID, display name and estimated on/off minutes.
export type Player=[number,string,number|null,number|null]
export function attackingStarters(players:Player[]){
  const starters=players.filter(row=>row[2]===0).reverse()
  const featured=['Nico Vale','Ellis Quinn','Joel Arlen'].flatMap(name=>{
    const matches=starters.filter(p=>p[1]===name)
    return matches.length===1?matches:[]
  })
  return [...featured,...starters.filter(p=>!featured.includes(p))]
}
