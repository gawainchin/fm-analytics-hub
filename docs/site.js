/* All plotted observations come from scripts/build_site.py. No analytics service runs on Pages. */
(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const officePreview = document.querySelector('.office-preview')
  function previewSkin() {
    const skin = document.documentElement.dataset.skin
    const file = skin === 'fm' ? 'office.png' : 'office-' + skin + '.png'
    officePreview.href = file
    officePreview.querySelector('img').src = file
  }
  previewSkin()
  new MutationObserver(previewSkin).observe(document.documentElement, {attributes:true, attributeFilter:['data-skin']})
  const plots = byId("plots");
  const player = byId("player");
  const tool = byId("tool");
  const label = document.createElement("span");
  tool.append(label);
  const step = byId("step");
  const pct = (a, b) => Math.round(100 * a / b) + "%";
  const periods = ["First half", "Second half"];
  const clocks = ["0–45′", "45–90′"];
  const methods = {
    trio: "A shared sample records all three players in the same six-second slot with an open-play pass from the attacking half. The maps are cropped at halfway. Median distances include all shared positions across the pitch. Overlapping colours alone cannot tell us whether the players were there at the same time.",
    movement: "Both pitches share one density scale. Each half has 450 fictional positions at six-second intervals, including stoppages. Box share counts positions inside the opposition penalty area. Circles mark completed open-play passes received, excluding crosses. A change in position alone cannot explain the score.",
    exits: "An exit is an open-play pass from the defensive third to a point beyond it. A threat here means a failed exit followed by an opponent action within five seconds and a shot or final-third action within fifteen. This is a turnover proxy. It cannot measure pressure directly.",
    goals: "The numbered points mark the final four completed passes and the shot in each move. Step through the two sequences together. Connecting lines join recorded pass endpoints. They do not track the path of the ball or a player’s run. Shot values are fictional expected goals (xG).",
  };
  const readings = [
    ["More time in the box", "Vale was inside the box for 21 of 450 recorded positions in the first half and 138 of 450 in the second. Compare the cluster around the centre circle with the one near the penalty spot."],
    ["Quinn supplied both goals", "Ellis Quinn received 17 passes after the break, up from nine. He found Nico Vale with the final pass for both goals. Open Goals to compare the moves."],
    ["Arlen moved into the box", "Joel Arlen went from zero recorded positions in the box to 57. He took no shots but played the pass to Ellis Quinn just before the winning assist."],
  ];
  let mode = "movement";
  const lines = '<g fill="none" stroke="#c6e4e6" stroke-opacity=".68" stroke-width="2.4">' +
    '<rect x="1.2" y="1.2" width="677.6" height="1047.6"/><path d="M0 525H680"/>' +
    '<circle cx="340" cy="525" r="91.5"/><circle cx="340" cy="525" r="3.5"/>' +
    '<path d="M138.4 0V165H541.6V0 M248.4 0V55H431.6V0 M267 165A91.5 91.5 0 0 0 413 165"/>' +
    '<circle cx="340" cy="110" r="3.5"/><path d="M138.4 1050V885H541.6V1050 M248.4 1050V995H431.6V1050 M267 885A91.5 91.5 0 0 1 413 885"/>' +
    '<circle cx="340" cy="940" r="3.5"/></g>';
  const xy = ([x, y]) => [x * .68, y * 1.05];
  function diamond(point) {
    const [x,y] = xy(point);
    return '<path transform="translate('+x+' '+y+')" d="M0-15 15 0 0 15-15 0Z" fill="#ffce66" stroke="#17253b" stroke-width="4"/>';
  }
  function dot(point) {
    const [x,y] = xy(point);
    return '<circle cx="'+x+'" cy="'+y+'" r="9.7" stroke="#f8fbff" fill="#0d1b32" stroke-width="4.4"/>';
  }
  function figure(heading, time, summary, detail, description, overlay) {
    const figure = document.createElement("figure");
    const title = document.createElement("div");
    title.className = "plot-top";
    const titleText = document.createElement("strong");
    titleText.textContent = heading;
    title.append(titleText, document.createTextNode(time));
    const pitch = document.createElement("div");
    pitch.className = "pitch";
    pitch.setAttribute("role","img");
    pitch.setAttribute("aria-label",description);
    const svg = document.createElementNS("http://www.w3.org/2000/svg","svg");
    svg.setAttribute("viewBox","0 0 680 1050");
    svg.setAttribute("class","overlay");
    svg.setAttribute("aria-hidden","true");
    // Only fixed drawing commands, numeric positions and indices from the shipped sample.
    svg.innerHTML = lines + overlay;
    pitch.append(svg);
    const caption = document.createElement("figcaption");
    const value = document.createElement("strong");
    value.textContent = summary;
    caption.append(value, document.createTextNode(detail));
    figure.append(title,pitch,caption);
    plots.append(figure);
    return pitch;
  }

  // Evaluate one Gaussian per recorded position in pitch metres. Use the same
  // maximum across the two panels so identical intensities have the same colour.
  const width = 204, height = 315;
  function field(points) {
    const values = new Float32Array(width * height);
    const sigma = 3 * 4.1, radius = Math.ceil(sigma * 3.5);
    for (const [x,y] of points) {
      const cx = x * width / 1000, cy = y * height / 1000;
      const x0 = Math.max(0, Math.floor(cx-radius)), x1 = Math.min(width, Math.ceil(cx+radius));
      const y0 = Math.max(0, Math.floor(cy-radius)), y1 = Math.min(height, Math.ceil(cy+radius));
      for (let row=y0; row<y1; row++) {
        const dy = (cy-row) ** 2;
        for (let col=x0; col<x1; col++) {
          values[row*width+col] += Math.exp(-((cx-col)**2+dy)/(2*sigma*sigma));
        }
      }
    }
    return values;
  }
  const palette = [[13,45,57],[13,79,88],[12,143,135],[21,193,153],[179,220,102],[255,221,96],[255,141,63],[251,68,51]];
  function paint(pitch, sample, peak) {
    const canvas = document.createElement("canvas");
    canvas.width=width; canvas.height=height;
    canvas.setAttribute("aria-hidden","true");
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(width,height);
    sample.forEach((intensity,i) => {
      const t = Math.min(1,(intensity/peak)**.77)*(palette.length-1);
      const n = Math.min(palette.length-2,Math.floor(t)), fraction = t-n;
      for (let k=0;k<3;k++) pixels.data[4*i+k] = palette[n][k]*(1-fraction) + palette[n+1][k]*fraction;
      pixels.data[4*i+3] = 255;
    });
    ctx.putImageData(pixels,0,0);
    pitch.prepend(canvas);
  }
  function showReading(heading, verdict, key) {
    byId("finding").textContent = heading;
    byId("verdict").textContent = verdict;
    byId("legend").innerHTML = key;
    byId("method-copy").textContent = methods[mode];
  }
  function movement() {
    const person = matchData.players[player.selectedIndex];
    const surfaces = person.halves.map(h=>field(h.positions));
    const peak = Math.max(...surfaces.map(f=>f.reduce((a,b)=>Math.max(a,b),0)));
    person.halves.forEach((h,i)=>{
      const summary = pct(h.inBox,h.positions.length) + " in the box";
      const detail = h.receptions.length+" receptions · "+h.shots.length+" shots";
      const description = person.name+", "+periods[i]+". "+h.inBox+" of "+h.positions.length+" samples inside the box. "+detail+".";
      const pitch = figure(periods[i],clocks[i],summary,detail,description,
        h.receptions.map(dot).join("") + h.shots.map(diamond).join(""));
      paint(pitch,surfaces[i],peak);
    });
    showReading(...readings[player.selectedIndex],
      '<span class="key"><i class="marker"></i>Pass received</span><span class="key"><i class="marker diamond"></i>Shot</span><span class="key">Low <i class="density"></i> High density</span>');
  }
  function trio() {
    label.textContent = "Attacking half";
    const colours = [[255,178,60],[44,217,248],[255,111,185]];
    const bands = matchData.trio.map(({points, samples})=>points.map(track=>{
      const values=field(track.filter(([,y])=>y<=500));
      return values.slice(0,width*Math.floor(height/2)).map(v=>v/samples);
    }));
    const peak = Math.max(...bands.flat().map(layer=>layer.reduce((a,b)=>Math.max(a,b),0)));
    matchData.trio.forEach((panel,i)=>{
      const pitch = figure(periods[i], clocks[i], panel.samples+" samples", "Six-second intervals",
        periods[i]+", shared attacking positions. See the table for all three pairs.", "");
      pitch.classList.add("half");
      pitch.querySelector("svg").setAttribute("viewBox","0 0 680 525");
      const canvas=document.createElement("canvas");
      canvas.width=width; canvas.height=Math.floor(height/2);
      canvas.setAttribute("aria-hidden","true");
      const context=canvas.getContext("2d");
      const pixels=context.createImageData(width,canvas.height);
      for(let j=0;j<width*canvas.height;j++){
        const weights = bands[i].map(layer=>(layer[j]/peak)**.73);
        const blend = Math.max(1,(weights[0]+weights[1]+weights[2])**.72);
        const rgb = [13,45,57].map((v,k)=>v + weights.reduce((s,w,a)=>s+w*(colours[a][k]-v),0)/blend);
        pixels.data.set([...rgb,255],j*4);
      }
      context.putImageData(pixels,0,0);
      pitch.prepend(canvas);
    });
    showReading("The front three moved closer","The median gap between Vale and Quinn dropped from 18.8 to 12.0 metres. They were within eight metres of one another in nine of 61 shared samples after the break, up from zero of 50.",
      '<span class="key"><i class="shirt vale"></i>Nico Vale</span><span class="key"><i class="shirt quinn"></i>Ellis Quinn</span><span class="key"><i class="shirt arlen"></i>Joel Arlen</span>');
    const pairNames = ["Vale & Quinn","Vale & Arlen","Quinn & Arlen"];
    const table = document.createElement("table");
    table.innerHTML='<caption>Median gap and samples within 8 m</caption><thead><tr><th scope="col">Pair</th><th scope="col">First half</th><th scope="col">Second half</th></tr></thead>';
    const body=table.createTBody();
    pairNames.forEach((name,i)=>{
      const row=body.insertRow();
      const header=document.createElement("th");
      header.scope="row"; header.textContent=name; row.append(header);
      matchData.trio.forEach(h=>{
        const cell=row.insertCell(), pair=h.pairs[i];
        const gap=document.createElement("strong");
        gap.textContent=pair.median.toFixed(1)+" m";
        cell.append(gap,document.createTextNode(pair.near+"/"+h.samples));
      });
    });
    const link=document.createElement("a");
    link.href="front-three.png"; link.textContent="Open full-size front-three chart";
    byId("pairs").replaceChildren(table,link);
  }
  function exits() {
    label.textContent = "Defensive-third exits";
    matchData.exits.forEach((half,i) => {
      const n = half.passes.length;
      const count = half.completed+" of "+n+" completed";
      const failed = n-half.completed;
      const threat = half.threats+" quick threat"+(half.threats===1?"":"s")+" from "+failed+" failures";
      let routes = '<path d="M0 700H680" stroke="#cde3e9" stroke-width="2.5" stroke-opacity=".8" stroke-dasharray="12 8"/>';
      for (const [a,b,c,d,ok] of [...half.passes].sort((a,b)=>b[4]-a[4])) {
        const [x,y]=xy([a,b]),[u,v]=xy([c,d]);
        const colour=ok?"#6cecd2":"#ff9279";
        const dash=ok?"":' stroke-dasharray="12 7"';
        routes+='<path d="M'+x+' '+y+'L'+u+' '+v+'" fill="none" stroke="'+colour+'" stroke-opacity=".75" stroke-width="4"'+dash+'/>';
        routes+='<circle cx="'+u+'" cy="'+v+'" r="6" fill="'+colour+'" stroke="#123945" stroke-width="1.5"/>';
      }
      const rate=pct(half.completed,n);
      routes+='<g text-anchor="middle" fill="#eefcff" font-family="Archivo, sans-serif"><text x="340" y="353" font-size="111" font-weight="780">'+rate+'</text><text x="340" y="406" font-size="32" fill="#afced8">Completed</text></g>';
      figure(periods[i],clocks[i],count,threat,periods[i]+". "+count+". "+threat+".",routes);
    });
    showReading("Seven more exits completed","Northbridge tried 26 passes out of their own third in each half. Completions rose from 16 to 23. Failed exits led to six quick threats before the break and one afterwards.",
      '<span class="key"><i class="pass"></i>Completed</span><span class="key"><i class="pass lost"></i>Failed</span><span>Dot marks pass endpoint</span>');
  }
  function goals() {
    label.textContent = "Final four passes";
    const n = Number(step.value);
    byId("progress").textContent = n+" of 5";
    step.setAttribute("aria-valuetext",(n===5 ? "Shot" : "Pass "+n)+" of each move");
    matchData.goals.forEach((goal,i) => {
      const all = goal.steps;
      const rows = all.slice(0,n);
      const current = rows[n-1];
      let overlay = '<polyline points="'+rows.map(r=>xy(r.at).join(",")).join(" ")+'" stroke="#6cecd2" fill="none" stroke-width="6" stroke-linejoin="round"/>';
      rows.forEach(({at},j)=>{
        const [x,y] = xy(at);
        const fill = j===4 ? "#ffce66" : j===n-1 ? "#6cecd2" : "#e5fbf6";
        overlay+='<g transform="translate('+x+' '+y+')"><circle r="21" fill="'+fill+'" stroke="#0d2d39" stroke-width="4"/><text y="9" font-size="27" font-family="Archivo, sans-serif" text-anchor="middle" fill="#0b192d" font-weight="800">'+(j+1)+'</text></g>';
      });
      const title = i===0 ? "Equaliser" : "Winner";
      const detail = current.time+" · "+(n<5?"Pass to "+all[n].name:goal.xg.toFixed(3)+" xG");
      const description = title+". "+rows.map(({name,time})=>time+" "+name).join(", ")+". "+detail;
      figure(title,all[4].time,current.name,detail,description,overlay);
    });
    showReading("Two assists from Quinn","Ellis Quinn set up Nico Vale twice, first from the right and then from a narrower position. Use the slider to follow the last four passes and the shot in each move.",
      '<span class="key"><i class="pass"></i>Completed pass</span><span>1–4 passers</span><span>5 shot location</span>');
  }
  function render(){
    const link = byId("go-to-play");
    link.href = mode === "goals" ? "#heatmaps" : "#goals";
    link.textContent = mode === "goals" ? "Compare heatmaps" : "Trace both goals";
    plots.replaceChildren();
    player.hidden = mode !== "movement";
    label.hidden = mode === "movement";
    byId("playback").hidden = mode !== "goals";
    byId("pairs").hidden = mode !== "trio";
    ({movement,trio,exits,goals})[mode]();
  }
  function choose(group,key,onChange){
    const options = [...document.querySelectorAll(group)];
    for (const button of options) button.addEventListener("click",()=>{
      if(button.getAttribute("aria-pressed")==="true") return;
      options.forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
      onChange(button.dataset[key]);
    });
  }
  // A shared match link must open the same evidence, including on a fresh visit.
  const views = [...document.querySelectorAll("[data-mode]")];
  function selectView(view) {
    views.forEach(button => button.setAttribute("aria-pressed", String(button === view)));
    mode = view.dataset.mode;
    render();
  }
  function followLink() {
    const view = views.find(button => "#" + button.id === location.hash);
    if (view) selectView(view);
    else if (!location.hash || location.hash === "#match") selectView(views[0]);
  }
  player.addEventListener("change",render);
  step.addEventListener("input",render);
  const commands = byId("commands");
  const clone = commands.textContent.split("\n").slice(0,2).join("\n")+"\n";
  const examples = {
    office: commands.textContent,
    cli: clone+'python3 -m fm31.ask catalog\npython3 -m fm31.ask query \'{"area":"exits","matches":[8104],"split":"HT"}\'',
    mcp: clone+"python3 -m venv .venv\n.venv/bin/python -m pip install -r requirements-mcp.txt\nnpm --prefix office ci\n.venv/bin/python -B chat_demo.py",
  };
  const notes = {
    office: byId("install-note").innerHTML,
    cli: "This uses only the Python standard library. Compare the completed and attempted passes in each half.",
    mcp: 'Open <a href="http://127.0.0.1:27219/">the live local chat</a> after starting the server. To use another client, see the <a href="https://github.com/gawainchin/fm-analytics-hub/blob/main/MCP.md">client setup guide</a>. The npm step enables PNG charts.',
  };
  choose("[data-install]","install",value=>{
    commands.textContent=examples[value];
    byId("install-note").innerHTML=notes[value];
    byId("copy-status").textContent="";
  });
  byId("copy").addEventListener("click",async()=>{
    try{
      await navigator.clipboard.writeText(commands.textContent);
      byId("copy-status").textContent="Copied";
    }catch{
      const range=document.createRange();
      range.selectNodeContents(commands);
      const selection=window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
      byId("copy-status").textContent="Selected. Use your copy shortcut.";
    }
  });
  if(typeof matchData !== "undefined") {
    views.forEach(view => view.addEventListener("click", () => {
      if (mode !== view.dataset.mode) selectView(view);
      history.replaceState(null, "", "#" + view.id);
    }));
    window.addEventListener("hashchange", followLink);
    if (views.some(button => "#" + button.id === location.hash)) followLink();
    else render();
  }
  else {
    byId("go-to-play").hidden = true;
    plots.textContent="Couldn’t load the fictional match. Reload the page or run the demo locally.";
    document.querySelectorAll("[data-mode], #player").forEach(item=>item.disabled=true);
  }
})();
