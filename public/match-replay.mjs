import {FPS,clip} from "./strategy-model.mjs";
import {source,example,before,describe,project,sigma,toStrategy} from "./replay-model.mjs";
import {paintReplay,color} from "./replay-paint.mjs";
import {gifMenu,installGifExport} from "./strategy-gif.mjs";
import {openStrategyEditor} from "./strategy-editor.mjs";

const clock=value=>formatTime(Math.round(value));
const formatTime=ms=>Math.floor(ms/60000)+":"+String(Math.floor(ms/1000)%60).padStart(2,"0")+"."+String(Math.round(ms)%1000).padStart(3,"0");
const button=(id,name)=>'<button type="button" id="rp'+id+'">'+name+'</button>';
const check=(id,name,on=false)=>'<label><input id="rp'+id+'" type="checkbox" '+(on?'checked':'')+'>'+name+'</label>';
const calibrationFields={cx:"Center X",cy:"Center Y",length:"Length",width:"Width",angle:"Rotation °"};
const options=(select,items)=>select.replaceChildren(...items.map((text,i)=>new Option(text,i)));
const menu=`
  <header class="strategy-header"><h2>Match Replay <small>Experimental</small></h2>${button("Close","Close")}</header>
  <div class="strategy-content">
    <form class="strategy-toolbar" id="rpForm">
      <input aria-label="Match link or ID" id="rpLink" placeholder="AGLA game URL, HaloQuery link or match ID" maxlength="500" required>
      <button id="rpLoad">Import match</button>
      ${button("Example","Watch AGLA 013")}${button("Open","Open JSON")}
      <input hidden type="file" id="rpFile" accept=".json,application/json">
    </form>
    <details id="rpHelp"><summary>Supported sources</summary>
      <p>Open a public LateLeague AGLA Sigma game or a decoded libfilmshell JSON file. Files stay on this device. A Halo ID or HaloQuery link needs the corresponding AGLA series URL below. Season 10 Pro games 013–015 are linked here already. Direct Theater access requires Halo authorization.</p>
      <input id="rpSeries" placeholder="Matching AGLA series URL" aria-label="Matching AGLA series URL">
    </details>
    <output id="rpStatus" role="status">Try the recorded Sigma Stadium game from LateLeague, or open your own match.</output>
    <div id="rpStudio" hidden>
      <div class="rp-layout">
        <div class="rp-stage">
          <iframe title="Match replay court" src="/?strategy-court=1"></iframe>
          <input type="range" id="rpScrub" min="0" step="1" aria-label="Replay time">
          <div class="strategy-toolbar">
            ${button("Play","Play")}${button("Prev","−1 frame")}${button("Next","+1 frame")}
            <label>Seconds <input id="rpTime" type="number" step=".001"></label>
            <select id="rpSpeed" aria-label="Playback speed">${[.25,.5,1,2,4].map(n=>'<option '+(n===1?'selected':'')+' value="'+n+'">'+n+'×</option>').join("")}</select>
            <output id="rpClock"></output>
          </div>
        </div>
        <aside class="strategy-card strategy-stack">
          <strong>Players</strong>
          <div id="rpRoster"></div>
          <output id="rpFocus"></output><output id="rpSpacingReadout" hidden></output>
          <div class="strategy-toolbar">${check("Distance","Distance to")}<select id="rpCompare" aria-label="Compare with"></select></div>
          <strong>Match events</strong><select id="rpRound" aria-label="Jump to round" hidden></select>
          <select id="rpEvent" aria-label="Jump to event"></select>
          <div class="strategy-toolbar" id="rpJumps"></div>
          <output id="rpFeed"></output>
          <small id="rpCoverage"></small>
        </aside>
      </div>
      <div class="strategy-toolbar">
        ${button("Draw","Draw")}${button("Clear","Clear ink")}${button("Rotate","Vertical court")}
        ${check("Ink","Ink",true)}${check("Names","Names",true)}${check("Paths","2s trails",true)}${check("Runner","Carrier trail")}${check("Events","Events",true)}
        ${check("Heat","Player heatmap")}${check("Debug","Calibration grid")}${check("Locations","Death sites")}${check("Spacing","Team spacing")}
      </div>
      <div class="strategy-toolbar strategy-card">
        <label>From (s) <input id="rpFrom" type="number" step=".001"></label>${button("In","Set in")}
        <label>To (s) <input id="rpTo" type="number" step=".001"></label>${button("Out","Set out")}
        ${button("PNG","Download PNG")}
        <button data-action="gifSettings" aria-expanded="false">Export GIF</button>${button("Convert","Convert to Strategy")}
      </div>
      ${gifMenu.replace("> Callouts","> Events").replace("> Paths","> Trails")}
      <details class="strategy-card"><summary>Orthographic Sigma · provisional raw-coordinate fit</summary>
        <p>Background geometry is measured in the Blender scene. Raw replay scale and scoring volumes remain estimated. Yellow points are visual plates, not verified Halo objectives. Adjust the fit for each Forge version. Distances are relative to fitted length.</p>
        <div class="strategy-toolbar">${Object.entries(calibrationFields).map(([id,title])=>'<label>'+title+' <input id="rp'+id+'" type="number" value="'+sigma[id]+'"></label>').join("")}
        ${check("Flip","Invert across width")}${button("Reset","Reset fit")}</div>
      </details>
      <small>Film clock · 60 display frames/s, interpolated between samples. Thrust availability unknown. PNG uses visible layers. GIF and strategy clips up to 60 s. The heatmap shows sample density over the whole match and is for on-screen analysis only.</small>
    </div>
  </div>`;

export function openReplay(dialog,ordinary,theme) {
  if (dialog.open) return;
  dialog.innerHTML=menu;
  dialog.classList.add("match-replay");
  const get=id=>dialog.querySelector("#rp"+id);
  const on=(id,fn)=>get(id).onclick=fn;
  const status=text=>get("Status").textContent=text;
  const iframe=dialog.querySelector("iframe");
  const view={calibration:{...sigma},vertical:false,selected:0,compare:4};
  let board,model,ms,layer,heat,raf,playing=false,drawing=false,worker,request,converted;
  const ready=new Promise(resolve=>iframe.onload=()=>{
    board=iframe.contentWindow.strategyBoard;
    resolve();
  });
  const range=()=>({
    start:Math.round((get("From").valueAsNumber*1000-model.start)*FPS/1000),
    end:Math.round((get("To").valueAsNumber*1000-model.start)*FPS/1000)
  });
  const gif=installGifExport(dialog,{getBoard:()=>board,pause,range,getStrategy:()=>({
    replay:view,board:{},name:"Grifmaps "+(model.id||"match")+" "+get("From").value,
    frames:Math.round((model.end-model.start)*FPS/1000),startMs:model.start
  })});
  dialog.querySelector("#gifRange").parentElement.hidden=true;
  dialog.querySelector('[data-action="gifSettings"]').onclick=()=>{
    for(const [key,control] of [["Names","Names"],["Drawings","Ink"],["Paths","Paths"],["Callouts","Events"]])
      dialog.querySelector("#gif"+key).checked=get(control).checked;
    gif.toggle();
  };
  function stopRequest() {
    request?.abort();worker?.terminate();request=worker=null;
  }
  async function load(file) {
    pause();stopRequest();
    const controller=request=new AbortController();
    try {
      let blob=file;
      if (!file) {
        const {series,id}=source(get("Link").value);
        const known=["47f5557a-1900-435d-950e-31146ae8a257","ca950bd4-a3c6-4b86-9f78-d5cc1cd0c10c","fff4a549-7a9d-4f01-af47-f3b249ab8d38"];
        const key=series||(get("Series").value.trim()?source(get("Series").value).series:known.includes(id)&&source(example).series);
        if (!key) {
          get("Help").open=true;
          throw Error("ID recognized · "+id+". Add the matching AGLA series link above or open a decoded film. Grifmaps has no Halo sign-in.");
        }
        status("Retrieving the roster and saved movement from LateLeague…");
        const params=new URLSearchParams({series:key});
        if (id) params.set("id",id);
        const res=await fetch("/api/maps/replay?"+params,{signal:controller.signal,cache:"no-store"});
        if(!res.ok) throw Error((await res.json()).error||"No saved game available.");
        blob=await res.blob();
      }
      if (blob.size>150*1024*1024) throw Error("Choose a decoded file under 150 MB.");
      if (request!==controller) return;
      status("Reading "+(blob.size/1e6).toFixed(2)+" MB · indexing player tracks…");
      worker=new Worker(new URL("./replay-worker.mjs",import.meta.url),{type:"module"});
      worker.onmessage=async ({data})=>{
        if (request!==controller) return;
        worker.terminate();
        if (data.error) {status(data.error);return;}
        await ready;
        if (request!==controller) return;
        try {await show(data.model);} catch(err) {status("Unable to show this court. "+err.message);}
      };
      worker.onerror=()=>{worker.terminate();status("Replay could not be read. Check the file and try again.");};
      worker.postMessage(blob);
    } catch(e) {if (request===controller) status(e.message);}
  }
  get("Form").onsubmit=e=>{e.preventDefault();load();};
  on("Example",()=>{get("Link").value=example;load();});
  on("Open",()=>get("File").click());
  get("File").onchange=()=>{const file=get("File").files[0];if(file)load(file);get("File").value="";};
  function fit() {
    if (!layer||!iframe.isConnected) return;
    iframe.style.height=Math.ceil(iframe.contentDocument.querySelector("main").getBoundingClientRect().height)+2+"px";
    for (const canvas of [layer,heat]) {
      canvas.width=board.field.clientWidth*2;canvas.height=board.field.clientHeight*2;
      canvas.getContext("2d").scale(2,2);
    }
    density();paint();
  }
  function density() {
    const ctx=heat.getContext("2d"),w=heat.width/2,h=heat.height/2;
    ctx.clearRect(0,0,w,h);
    if (!get("Heat").checked) return;
    const bins=new Uint32Array(32*24);
    for (const p of model.tracks[view.selected]) {
      const [x,y]=project(p.x,p.y,view.calibration,view.vertical);
      if(x>=0&&y>=0&&x<100&&y<100) bins[Math.floor(x*.32)+32*Math.floor(y*.24)]++;
    }
    const peak=Math.max(1,...bins);
    bins.forEach((n,i)=>{
      if(!n) return;
      ctx.fillStyle="rgba(255,100,0,"+Math.pow(n/peak,.65)*.75+")";
      ctx.fillRect((i%32)*w/32,Math.floor(i/32)*h/24,w/32,h/24);
    });
  }
  function select(i) {
    view.selected=i;
    [...get("Roster").children].forEach((b,j)=>b.setAttribute("aria-pressed",j===i));
    density();paint();
  }
  function initCourt() {
    const doc=iframe.contentDocument;
    doc.documentElement.classList.add("replay-court");
    layer=doc.createElement("canvas");heat=doc.createElement("canvas");
    for(const canvas of [heat,layer]) {
      canvas.style.cssText="inset:0;width:100%;height:100%;pointer-events:none;z-index:4";
      board.field.append(canvas);
    }
    board.connect({changed(){},selected(){},moved(){},keydown,resize:fit});
    board.field.addEventListener("pointerdown",e=>{
      if (drawing) return;
      e.stopImmediatePropagation();
      const r=board.field.getBoundingClientRect();
      let nearest=24;
      last?.players.forEach((p,i)=>{
        if (!p) return;
        const [u,v]=project(p.x,p.y,view.calibration,view.vertical);
        const d=Math.hypot(u*r.width/100+r.left-e.clientX,v*r.height/100+r.top-e.clientY);
        if(d<nearest){nearest=d;select(i);}
      });
    },true);
  }
  async function show(next) {
    pause();gif.cancel();model=view.model=next;
    const firstWave=Math.max(...model.tracks.map(track=>track[0].ms));
    ms=firstWave-model.start<1500?firstWave:model.start;
    view.vertical=false;view.compare=4;view.selected=0;
    get("Studio").hidden=false;
    get("Rotate").textContent="Vertical court";
    get("Help").open=false;
    if (!layer) initCourt();
    await board.load({...ordinary,arena:"sigma-orthographic",isVerticalCourt:false,drawing:null,playArrows:[],playerSize:30,
      fieldPoints:[{x:3.0494,y:50},{x:97.0163,y:50}],
      markers:model.names.map((label,i)=>({x:50,y:50,label,hidden:false,rotation:0,highlight:false,thrust:false,color:color(i)}))},theme);
    setDraw(false);
    get("Roster").replaceChildren(...model.names.map((name,i)=>{
      const b=document.createElement("button");b.type="button";b.style.borderLeft="4px solid "+color(i);
      b.textContent=(i%4+1)+" "+name;b.title=name;b.onclick=()=>select(i);return b;
    }));
    options(get("Compare"),model.names);get("Compare").value=4;
    options(get("Event"),["Jump to event…",...model.events.map(e=>clock(e.ms)+" · "+describe(model,e))]);
    const rounds=model.events.filter(e=>e.kind==="Round start"||e.kind==="Round observed");
    get("Round").hidden=!rounds.length;
    options(get("Round"),["Jump to round…",...rounds.map((e,i)=>"Round "+(e.number||i+1)+" · "+clock(e.ms))]);
    get("Round").onchange=e=>{const entry=rounds[e.target.value-1];if(entry)seek(entry.ms);e.target.value=0;};
    const kinds=["Carry begins","Kill","Goal","Round start"];
    get("Jumps").replaceChildren();
    for(const [i,kind] of kinds.entries()) {
      const entries=model.events.filter(e=>e.kind===kind);
      if (!entries.length) continue;
      for(const d of [-1,1]) {
        const b=document.createElement("button");
        b.textContent=(d<0?"‹ ":"› ")+["Carry","Kill","Goal","Round"][i];
        b.title=(d<0?"Previous ":"Next ")+kind;
        b.onclick=()=>{
          const target=d<0?entries.findLast(e=>e.ms<ms-.5):entries.find(e=>e.ms>ms+.5);
          if(target) seek(target.ms);
        };
        get("Jumps").append(b);
      }
    }
    const missing=kinds.slice(1).filter(k=>!model.events.some(e=>e.kind===k));
    get("Coverage").textContent=missing.length?"No timestamps for "+missing.map(k=>k.toLowerCase()+"s").join(", ")+".":"";
    get("Locations").disabled=!model.events.some(e=>e.kind==="Kill");
    for(const key of ["From","To","Time","Scrub"]) {
      const n=key==="Scrub"?1:1000;
      get(key).min=model.start/n;get(key).max=model.end/n;
    }
    get("From").value=model.start/1000;get("To").value=Math.min(model.end,model.start+5000)/1000;
    reset();fit();select(0);gif.refresh();
    status(model.map+" · "+model.count.toLocaleString()+" samples · "+model.carries.length+" carries"+(model.id?" · "+model.id:"")+(model.asset?" · Map "+model.asset:"")+(model.version?" · Version "+model.version:""));
  }
  let last;
  function settings() {
    return {names:get("Names").checked,paths:get("Paths").checked,callouts:get("Events").checked};
  }
  function paint() {
    if(!layer||!model)return;
    const ctx=layer.getContext("2d"),w=layer.width/2,h=layer.height/2;
    ctx.clearRect(0,0,w,h);
    last=paintReplay(ctx,w,h,view,ms,settings());
    const p=last.players[view.selected];
    get("Focus").textContent=model.names[view.selected]+" · "+(!p?"no sample":p.recorded?"recorded":"interpolated")+
      (last.distance==null?"":" · "+last.distance.toFixed(1)+"% of length");
    if(view.spacing) {
      const means=[0,4].map(base=>{
        const team=last.players.slice(base,base+4).filter(Boolean);
        let sum=0,n=0;
        team.forEach((a,i)=>team.slice(i+1).forEach(b=>{sum+=Math.hypot(a.x-b.x,a.y-b.y);n++;}));
        return n?(100*sum/n/view.calibration.length).toFixed(1)+"%":"—";
      });
      get("SpacingReadout").textContent="Mean pair gap (% length) · Red "+means[0]+" / Blue "+means[1];
    }
    const current=last.carrier;
    const recent=last.event;
    let timing="";
    if(recent?.previousKill!=null) timing=" · "+(recent.previousKill/1000).toFixed(3)+"s since victim’s last kill";
    if(recent?.interval!=null) timing=" · "+(recent.interval/1000).toFixed(3)+"s since prior swing";
    get("Feed").textContent=(current>=0?"Carrier · "+model.names[current]:"No recorded carrier")+
      (last.event?" | "+clock(last.event.ms)+" "+describe(model,last.event)+timing:"");
    get("Scrub").value=ms;
    if(document.activeElement!==get("Time"))get("Time").value=(ms/1000).toFixed(3);
    get("Clock").textContent=clock(ms)+" / "+clock(model.end);
  }
  function pause() {
    cancelAnimationFrame(raf);playing=false;
    if(get("Play")) get("Play").textContent="Play";
  }
  function seek(t) {
    pause();if(!Number.isFinite(t))return;
    ms=clip(t,model.start,model.end);paint();
    get("Time").value=(ms/1000).toFixed(3);
  }
  function toggle() {
    if (playing) return pause();
    if(ms>=model.end) ms=model.start;
    playing=true;setDraw(false);get("Play").textContent="Pause";
    let t=performance.now();
    function tick(now) {
      if (!playing) return;
      ms=Math.min(model.end,ms+Math.max(0,now-t)*Number(get("Speed").value));t=now;paint();
      if (ms>=model.end) pause();else raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
  }
  function setDraw(value) {
    drawing=value;
    if(drawing){pause();get("Ink").checked=true;update();}
    board.setMode(drawing?"draw":"move");
    get("Draw").setAttribute("aria-pressed",drawing);
  }
  function keydown(e) {
    if (e.target.closest?.("input,select,textarea")||!model) return;
    e.stopImmediatePropagation();
    if (e.key===" "&&!e.target.closest?.("button")) {e.preventDefault();toggle();}
    if (["ArrowLeft","ArrowRight"].includes(e.key)) {
      e.preventDefault();seek(ms+(e.key==="ArrowLeft"?-1:1)*1000/FPS);
    }
  }
  on("Play",toggle);on("Next",()=>seek(ms+1000/FPS));on("Prev",()=>seek(ms-1000/FPS));
  get("Scrub").oninput=e=>seek(e.target.valueAsNumber);
  get("Time").onchange=e=>seek(e.target.valueAsNumber*1000);
  get("Event").onchange=e=>{const event=model.events[e.target.value-1];if(event)seek(event.ms);e.target.value=0;};
  get("Compare").onchange=e=>{view.compare=Number(e.target.value);paint();};
  for (const id of ["Debug","Distance","Locations","Ink","Spacing","Runner","Paths","Names","Events","Heat","Flip",...Object.keys(calibrationFields)])
    get(id).onchange=update;
  function update() {
    for(const key of Object.keys(calibrationFields)) {
      const v=get(key).valueAsNumber;
      if(Number.isFinite(v)&&Math.abs(v)<=1e7&&(!["length","width"].includes(key)||v>=1))view.calibration[key]=v;
      else get(key).value=view.calibration[key];
    }
    view.calibration.flip=get("Flip").checked;
    view.debug=get("Debug").checked;
    view.spacing=get("Spacing").checked;
    get("SpacingReadout").hidden=!view.spacing;
    iframe.contentDocument.getElementById("drawingCanvas").style.visibility=get("Ink").checked?"visible":"hidden";
    view.distance=get("Distance").checked;view.runner=get("Runner").checked;view.locations=get("Locations").checked;
    density();paint();
  }
  function reset() {
    for(const id of Object.keys(calibrationFields))get(id).value=sigma[id];
    get("Flip").checked=false;update();
  }
  on("Reset",reset);
  on("Rotate",()=>{
    pause();view.vertical=!view.vertical;board.orient(view.vertical);
    get("Rotate").textContent=view.vertical?"Horizontal court":"Vertical court";fit();
  });
  on("Draw",()=>setDraw(!drawing));on("Clear",()=>board.clear());
  on("In",()=>{get("From").value=(ms/1000).toFixed(3);gif.refresh();});
  on("Out",()=>{get("To").value=(ms/1000).toFixed(3);gif.refresh();});
  get("From").oninput=get("To").oninput=gif.refresh;
  on("PNG",async ()=>{
    pause();
    const pose=structuredClone({...view,model:null}),time=ms,opts=settings();pose.model=model;
    const setup=await board.prepareGif(Number(dialog.querySelector("#gifResolution").value),get("Ink").checked);
    const canvas=document.createElement("canvas");
    canvas.width=setup.background.width;canvas.height=setup.background.height;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(setup.background,0,0);setup.background.close();
    ctx.scale(canvas.width/setup.width,canvas.height/setup.height);
    paintReplay(ctx,setup.width,setup.height,pose,time,opts);
    const a=document.createElement("a");a.href=canvas.toDataURL();a.download="Grifmaps "+Math.round(time)+"ms.png";a.click();
  });
  on("Convert",()=>{
    pause();
    try {
      const start=get("From").valueAsNumber*1000,end=get("To").valueAsNumber*1000;
      if(!Number.isFinite(start+end)||start<model.start||end>model.end)throw Error("Choose timestamps within this replay.");
      converted=toStrategy(model,board.snapshot(),start,end,view.calibration);
      dialog.close();
    } catch(e){status(e.message);}
  });
  on("Close",()=>dialog.close());
  dialog.onkeydown=keydown;
  dialog.onclose=()=>{
    stopRequest();pause();gif.cancel();
    dialog.onclose=dialog.onkeydown=null;
    dialog.classList.remove("match-replay");
    dialog.replaceChildren();
    if(converted)openStrategyEditor(dialog,ordinary,theme,converted);
  };
  dialog.showModal();
}
