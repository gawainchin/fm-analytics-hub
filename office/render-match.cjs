// Offline chart renderer. Receives only the selected, oriented observations on stdin.
const {createCanvas}=require('@napi-rs/canvas')
const {readFileSync}=require('node:fs')
const bg='#081b28', white='#eff7fb', sub='#b1c8d5', lineColor='#274654', accent='#73e0d7'
const colours=['#ffab44','#2ad7fc','#fc67bc']
const stops=[[14,43,51],[14,90,102],[20,175,154],[232,223,89],[255,144,65],[255,76,57]]
const rgb=colours.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)))
const pairs=[[0,1],[0,2],[1,2]]
const clean=s=>String(s).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu,' ').trim()
const unit=(num,word)=>num+' '+word+(num===1?'':'s')
const period=p=>p.start==='00:00' && p.end==='HT'?'First half':
  p.start==='HT' && p.end==='FT'?'Second half':
  p.start==='00:00' && p.end==='FT'?'Full match':p.start+' – '+p.end
const date=s=>new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'})
const same=(p,fn)=>p.every(x=>fn(x)===fn(p[0]))
const W=240,H=368

// Normalize by valid slots before comparing intensities. All panels share one peak.
// A sample can contribute to the simultaneous distance even if it lies below halfway.
function density(points,half){
  const height=half?H/2:H, values=new Float32Array(W*height)
  const sigma=half?12.8:14.4, radius=Math.ceil(sigma*3.7)
  const weight=1/points.length, denom=-.5/(sigma*sigma)
  for(const [u,v] of points){
    if(half && v>.5) continue
    const px=u*W,py=v*H
    const left=Math.max(0,Math.floor(px)-radius),right=Math.min(W,Math.ceil(px)+radius)
    const xs=[]
    for(let i=left;i<right;i++)xs.push(Math.exp(denom*(i+.5-px)**2))
    for(let j=Math.max(0,Math.floor(py)-radius);j<Math.min(height,Math.ceil(py)+radius);j++){
      const y=Math.exp(denom*(j+.5-py)**2)*weight
      for(let i=left;i<right;i++)values[j*W+i]+=xs[i-left]*y
    }
  }
  return values
}
function ramp(u){
  const z=Math.min(.999999,Math.max(0,u))*(stops.length-1),i=Math.floor(z)
  return stops[i].map((c,k)=>c+(stops[i+1][k]-c)*(z-i))
}
function field(bands,peak,half){
  const frame=createCanvas(W,half?H/2:H), c=frame.getContext('2d')
  const pixels=c.createImageData(W,frame.height)
  for(let i=0;i<bands[0].length;i++){
    let shade
    if(!half) shade=ramp((bands[0][i]/peak)**.71)
    else{
      const weights=bands.map(a=>(a[i]/peak)**.73)
      const norm=Math.max(1,(weights[0]+weights[1]+weights[2])**.72)
      shade=[10,34,45].map((base,k)=>base+weights.reduce((s,u,j)=>s+u*(rgb[j][k]-base),0)/norm)
    }
    pixels.data.set([...shade,255],4*i)
  }
  c.putImageData(pixels,0,0)
  return frame
}

function render(data,scale){
  const half=data.kind==='trio', panels=data.panels, n=panels.length, one=n===1
  const cols=n===4?2:n, pad=one?30:40, gap=40, pw=one?520:480, ph=pw*H/W
  const width=pad*2+cols*pw+(cols-1)*gap
  const sameTeam=same(panels,p=>p.team), sameTime=same(panels,period)
  const samePlayers=same(panels,p=>JSON.stringify(p.players)) && sameTeam
  const localLegend=!samePlayers && half
  const head=one?103:108
  const rowPitch=(half?ph/2:ph)
  const bounds=localLegend?98:(!half&&!samePlayers)?93:66
  const legendSpace=half&&samePlayers?45:0
  const below=half?268:111
  const panelH=bounds+rowPitch+below, pitchBlock=head+legendSpace
  const bottom=pitchBlock+Math.ceil(n/cols)*panelH
  const footerH=half?(one?157:112):(one?158:124)
  const height=Math.ceil(bottom+footerH)
  const canvas=createCanvas(Math.ceil(width*scale),Math.ceil(height*scale))
  const x=canvas.getContext('2d')
  x.scale(scale,scale)
  x.fillStyle=bg;x.fillRect(0,0,width+1,height+1)
  function text(label,a,b,size=18,col=white,weight=500,align='left',max=width-2*pad){
    let t=clean(label)
    const font=()=>{x.font=weight+' '+size+'px "Helvetica Neue", Arial, sans-serif'}
    font()
    const min=Math.min(size,Math.max(14,Math.floor(size*.75)))
    while(size>min && x.measureText(t).width>max){size--;font()}
    if(x.measureText(t).width>max){
      const parts=Array.from(t)
      while(parts.length && x.measureText(parts.join('')+'…').width>max)parts.pop()
      t=parts.join('')+'…'
    }
    x.textAlign=align;x.fillStyle=col;x.fillText(t,a,b)
  }
  function rule(x1,y1,x2,y2,colour=lineColor,size=1){
    x.strokeStyle=colour;x.lineWidth=size;x.beginPath();x.moveTo(x1,y1);x.lineTo(x2,y2);x.stroke()
  }
  function dot(a,b,r,fill,stroke,thick=2){
    x.beginPath();x.arc(a,b,r,0,Math.PI*2)
    if(fill){x.fillStyle=fill;x.fill()}
    if(stroke){x.strokeStyle=stroke;x.lineWidth=thick;x.stroke()}
  }
  function marker(a,b,shot){
    if(!shot)return dot(a,b,5.7,'#0b2231','#fff',2.6)
    x.save();x.translate(a,b);x.rotate(Math.PI/4);x.fillStyle='#ffd269';x.strokeStyle='#0b2231';x.lineWidth=2.4
    x.fillRect(-6.5,-6.5,13,13);x.strokeRect(-6.5,-6.5,13,13);x.restore()
  }
  const series=panels.map(p=>half?colours.map((_,k)=>density(p.teams.map(t=>t[k]),true)):[density(p.full,false)])
  const peak=Math.max(...series.flat().map(arr=>arr.reduce((a,b)=>Math.max(a,b),0)))
  if(!(peak>0))throw Error('No visible samples')
  function pitch(p,k,a,top){
    const rim='rgba(218,247,242,0.72)',sx=pw/(2*p.w),sy=ph/(2*p.h)
    x.save();x.translate(a,top)
    x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high'
    x.drawImage(field(series[k],peak,half),0,0,pw,rowPitch)
    x.strokeStyle=rim;x.lineWidth=1.55;x.strokeRect(0,0,pw,rowPitch)
    x.save();x.beginPath();x.rect(0,0,pw,rowPitch);x.clip()
    for(let i=0;i<(half?1:2);i++){
      x.save();if(i){x.translate(pw,ph);x.rotate(Math.PI)}
      for(const [r,d] of [[20.16,16.5],[9.16,5.5]])x.strokeRect(pw/2-r*sx,0,2*r*sx,d*sy)
      dot(pw/2,11*sy,1.9,rim)
      const ang=Math.asin(5.5/9.15)
      x.beginPath();x.ellipse(pw/2,11*sy,9.15*sx,9.15*sy,0,ang,Math.PI-ang);x.stroke()
      x.restore()
    }
    if(!half)rule(0,ph/2,pw,ph/2,rim,1.5)
    x.beginPath();x.ellipse(pw/2,ph/2,9.15*sx,9.15*sy,0,0,Math.PI*2);x.stroke()
    x.restore()
    if(!half){
      for(const [u,v] of p.received)marker(u*pw,v*ph,false)
      for(const [u,v] of p.shots)marker(u*pw,v*ph,true)
    }
    x.restore()
  }
  function legend(names,a,y,room){
    const column=room/3
    names.forEach((name,i)=>{
      const u=a+i*column
      dot(u+7,y-6,6.6,colours[i])
      text(name,u+22,y,room>600?22:18,colours[i],700,'left',column-26)
    })
  }
  function playerSummary(p,a,y){
    text((p.inside/p.samples*100).toFixed(1)+'% in the box',a,y+36,25,white,700,'left',pw*.48)
    text(p.receptions+(p.receptions===1?' pass received':' passes received'),a+pw,y+36,22,white,700,'right',pw*.51)
    text(p.inside+' of '+p.samples+' valid positions',a,y+63,18,sub,500,'left',pw*.65)
    text(unit(p.shotCount,'shot'),a+pw,y+63,18,sub,500,'right',pw*.3)
    const missing=p.missingReceptions+p.missingShots
    const rest=missing?'   ·   '+unit(missing,'event')+' unplaced':''
    text(p.sampleStepSeconds+' s intervals   ·   '+p.missingSamples+' missing   ·   '+p.repeatedSamples+' repeated'+rest,
         a,y+89,16,sub,500,'left',pw)
  }
  function trioSummary(p,a,y){
    text(unit(p.samples,'shared sample'),a,y+36,23,white,700,'left',pw*.61)
    text(p.sampleStepSeconds+' s intervals',a+pw,y+35,17,sub,500,'right',pw*.38)
    const absent=p.players.filter((_,i)=>!p.teams.some(t=>t[i][1]<=.5))
    const note=absent.length?'   ·   Outside view: '+absent.join(', '):''
    text(p.missingSamples+' missing   ·   '+p.repeatedSamples+' repeated'+note,a,y+61,16,sub,500,'left',pw)
    const mid=a+pw*.64
    text('Pair',a,y+98,17,sub,600)
    text('Median gap',mid,y+98,17,sub,600,'right')
    text('Within 8 m',a+pw,y+98,17,sub,600,'right')
    const short=p.players.map(name=>clean(name).split(/\s+/).pop())
    p.pairs.forEach((pair,i)=>{
      const [l,r]=pairs[i],v=y+134+48*i
      const names=new Set(short).size===3?short:p.players
      rule(a,v-24,a+pw,v-24)
      dot(a+5,v-2,4.8,colours[l]);dot(a+17,v-2,4.8,colours[r])
      text(names[l]+' + '+names[r],a+30,v+4,18,white,600,'left',pw*.45-25)
      text(pair.median.toFixed(1)+' m',mid,v+4,18,white,500,'right',85)
      const fraction=pair.near/p.samples
      text(pair.near+'/'+p.samples+'  ('+Math.round(fraction*100)+'%)',a+pw,v+4,18,white,700,'right',pw*.33)
      x.fillStyle='#254452';x.fillRect(a+pw*.7,v+12,pw*.3,3)
      x.fillStyle=accent;x.fillRect(a+pw*.7,v+12,pw*.3*fraction,3)
    })
  }
  const team=panels[0].team
  const group=panels.every(p=>p.frontThree)?'Front three':'Three-player spacing'
  const title=half?(sameTeam?team+' / '+group:group):
    (samePlayers?panels[0].players[0]:'Player comparison')
  const tag=sameTime?period(panels[0]).toUpperCase():'MATCH PERIODS'
  text(title,pad,51,one?34:40,white,700,'left',width-2*pad-(one?0:265))
  if(!one)text(tag,width-pad,48,18,accent,700,'right',246)
  const orient=(sameTeam&&!half?team+' attacking':'Attacking')+' upwards'
  text(orient+'   ·   '+(half?'Attacking half   ·   Brighter areas show a larger share of samples':'All phases, including stoppages'),
       pad,87,one?17:20,sub,500)
  if(half&&samePlayers)legend(panels[0].players,pad,128,width-pad*2)
  panels.forEach((p,k)=>{
    const a=pad+(k%cols)*(pw+gap),y=pitchBlock+Math.floor(k/cols)*panelH,top=y+bounds
    const venue=data.side===0?p.venue:({H:'A',A:'H'}[p.venue]||'N')
    const opp=data.side===0?p.name:data.club
    const headline=data.side===0?opp:p.team+' v '+opp
    text(headline,a,y+28,26,white,700,'left',pw*.62)
    text(sameTime&&!one?date(p.date):period(p),a+pw,y+27,18,accent,600,'right',pw*.36)
    const dateLabel=sameTime&&!one?'':date(p.date)+'   ·   '
    const where={H:'Home',A:'Away',N:'Neutral'}[venue]||'Neutral'
    const duration=Number(p.minutes.toFixed(1))+(half?' min together':' min on pitch')
    const windowLabel=!sameTime&&!['First half','Second half','Full match'].includes(period(p))?'':p.start+' – '+p.end+'   ·   '
    text(dateLabel+where+'   ·   '+windowLabel+duration,a,y+51,16,sub,500,'left',pw)
    if(localLegend)legend(p.players,a,y+82,pw)
    if(!half&&!samePlayers)text(p.players[0],a,y+79,21,white,700,'left',pw)
    pitch(p,k,a,top)
    if(half)trioSummary(p,a,top+rowPitch)
    else playerSummary(p,a,top+rowPitch)
  })
  rule(pad,bottom,width-pad,bottom)
  function note(str,dy){text(str,pad,bottom+dy,one?16:18,sub,500)}
  if(half){
    const notes=one?[
      'One sample per slot with an open-play pass from the attacking half.',
      'The colours blend where players used the same areas.',
      'Distances use simultaneous positions across the full pitch.',
      'Repeated positions count. One scale covers all three players.'
    ]:[
      'One shared sample per slot with an open-play pass from the attacking half. Repeated positions count.',
      'Colours blend where players used the same area. All panels share one density scale.',
      'Distances use simultaneous positions across the full pitch, including positions outside the view.'
    ]
    notes.forEach((s,i)=>note(s,32+27*i))
  }else{
    marker(pad+8,bottom+34,false); text('Pass received',pad+27,bottom+41,18,white,600)
    marker(pad+196,bottom+34,true);text('Shot',pad+215,bottom+41,18,white,600)
    const x0=one?pad+119:width-pad-440,x1=width-pad-122,y0=bottom+(one?69:34)
    text('Low density',x0-12,y0+6,17,sub,500,'right')
    const gradient=x.createLinearGradient(x0,0,x1,0)
    stops.forEach((s,i)=>gradient.addColorStop(i/(stops.length-1),'rgb('+s.join(',')+')'))
    x.fillStyle=gradient;x.fillRect(x0,y0-6,x1-x0,12)
    text('High density',width-pad,y0+6,17,sub,500,'right')
    if(one){
      note('Box share uses valid tracking samples, including repeats.',108)
      note('Open-play passes only. Crosses and restarts are excluded.',133)
    }else{
      note('Both pitches share one scale. Box share uses valid tracking samples, including repeated positions.',80)
      note('Circles mark completed open-play passes received. Crosses and restarts are excluded.',106)
    }
  }
  return canvas.toBuffer('image/png')
}
if(require.main===module){
  const data=JSON.parse(readFileSync(0,'utf8'))
  const scale=data.panels.length>2?1.4:1.6
  process.stdout.write(render(data,scale))
}
module.exports={render}
