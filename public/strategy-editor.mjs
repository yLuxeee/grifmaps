import {FPS,LIMIT,EASES,EVENTS,clip,makeStrategy,setKey,sampleFrame,routeKeys,exampleNames,exampleStrategy,captionFor,sameThrust} from "./strategy-model.mjs";
import {gifMenu,installGifExport} from "./strategy-gif.mjs";

const STORAGE = "grifmaps.playbook.v1";
const categories = ["Offensive","Defensive","Neutral","Custom"];
const arenas = [["grid","Grid"],["football","Football"],["basketball","Basketball"],["chalk","Chalkboard"],
  ["soccer","Soccer"],["ice","Ice rink"],["infinite-sigma","Infinite Sigma"],["sigma-orthographic","Infinite Sigma — Orthographic"]];
const options = values => values.map(value => {
  const [key,label] = Array.isArray(value) ? value : [value,value];
  return `<option value="${key}">${label}</option>`;
}).join("");
const button = (action,label,title = label) => `<button type="button" data-action="${action}" title="${title}">${label}</button>`;
const team = i => i < 4 ? "#ef4444" : "#3b82f6";
const stamp = frame => (frame/FPS).toFixed(3);
const clone = structuredClone;

export function openStrategyEditor(dialog, ordinary, theme, imported) {
  if (dialog.open) return;
  const tracks = Array.from({length:8},(_,i) => `<div class="strategy-track" data-track="${i}" style="--key-color:${team(i)};--track-tint:${team(i)}44"><button class="track-label" type="button" data-player="${i}"></button></div>`).join("");
  dialog.innerHTML = `
    <header class="strategy-header"><h2>Strategy Editor</h2>${button("close","Close")}</header>
    <div class="strategy-content">
      <small>The Strategy Editor is currently in beta. Some features may not work as expected.</small>
      <div class="strategy-meta">
        <label>Strategy name <input id="strategyName" maxlength="80"></label>
        <label>Callout <input id="strategyCallout" maxlength="32"></label>
        <label>Category <select id="strategyCategory">${options(categories)}</select></label>
        ${button("save","Save strategy")}
      </div>
      <div class="strategy-toolbar">
        ${button("move","Move")}${button("draw","Draw")}${button("route","Draw route")}${button("clear","Clear drawing")}
        ${button("export","Download PNG")}
        <button type="button" data-action="gifSettings" aria-expanded="false" aria-controls="strategyGif">Export GIF</button>
        <label>Background <select id="strategyArena">${options(arenas)}</select></label>
        <label>Player size <input type="number" id="strategyPlayerSize" min="28" max="90" step="1"></label>
        ${button("orient","Vertical court")}
      </div>
      ${gifMenu}
      <div id="strategyCaption" aria-live="off"></div>
      <iframe title="Strategy editing court" src="/?strategy-court=1"></iframe>
      <details class="strategy-card" open>
        <summary>Timeline · 60 fps</summary>
        <div class="strategy-toolbar">
          ${button("begin","|◀","Jump to beginning")}${button("prior","◀","Previous frame")}${button("play","Play")}
          ${button("next","▶","Next frame")}${button("end","▶|","Jump to end")}${button("restart","Restart")}
          ${button("priorKey","Previous key")}${button("nextKey","Next key")}
          <label>Frame <input type="number" id="strategyFrame" min="0" value="0" step="1"></label>
          <label>Seconds <input type="number" id="strategyTime" min="0" value="0" step="0.001"></label>
          <label>Duration (s) <input type="number" id="strategyDuration" min="1" max="60" step="0.1"></label>
          <label>Speed <select id="strategySpeed">${options([["0.25","¼×"],["0.5","½×"],["1","1×"],["1.5","1½×"],["2","2×"]])}</select></label>
          <label>Zoom <select id="strategyZoom">${options([["1","1×"],["2","2×"],["4","4×"],["8","8×"]])}</select></label>
        </div>
        <div class="strategy-timeline">
          <div class="strategy-timeline-content">
            <input class="strategy-scrub" type="range" min="0" value="0" aria-label="Timeline playhead">
            <div class="strategy-head-line"></div>
            ${tracks}
            <div class="strategy-track" data-event-track><span class="track-label">Events</span></div>
          </div>
        </div>
        <div class="strategy-toolbar">
          <label><input id="strategyAuto" type="checkbox" checked> Auto Keyframe</label>
          ${button("key","Add / update key")}${button("all","Key all players")}
          <label>Interpolation <select id="strategyEase">${options(EASES)}</select></label>
          <label><input id="strategyMulti" type="checkbox"> Multi-select</label>
          ${button("shiftKeys","Move selection to playhead")}${button("deleteKeys","Delete keys")}
          ${button("copy","Copy")}${button("paste","Paste")}${button("duplicateKeys","Duplicate at playhead")}
          ${button("clearTrack","Clear player track")}${button("undo","Undo")}${button("redo","Redo")}
        </div>
        <div class="strategy-toolbar">
          ${button("thrust","Add thrust event","Toggle selected player's thrust event at the playhead")}
          <label><input type="checkbox" id="strategyStartingThrust"> Starting thrust badge</label>
          <output id="strategyEventSelection"></output>
          ${button("deleteEvent","Delete selected event")}
        </div>
        <div class="strategy-toolbar">
          <label><input type="checkbox" id="strategyPrevGhost"> Previous ghost</label>
          <label><input type="checkbox" id="strategyNextGhost"> Next ghost</label>
          <label><input type="checkbox" id="strategyPaths"> All paths</label>
          <label><input type="checkbox" id="strategyTrajectory" checked> Selected path</label>
          <label><input type="checkbox" id="strategyPathKeys" checked> Path keyframes</label>
          <label><input type="checkbox" id="strategyCaptions" checked> Show callouts</label>
          <label>Route duration (s) <input type="number" id="strategyRouteTime" value="2" min=".1" max="60" step=".1"></label>
          ${button("convert","Convert selected route")}
        </div>
        <small>Space plays or pauses · ←/→ steps one frame · Shift + ←/→ jumps keys · K adds a key · T toggles a thrust event</small>
      </details>
      <div class="strategy-two-columns">
        <details class="strategy-card">
          <summary>Events and callouts</summary>
          <div class="strategy-stack">
            <div class="strategy-toolbar">
              <label>Type <select id="strategyEventType">${options(EVENTS)}</select></label>
              <label>Frame <input type="number" id="strategyEventFrame" value="0" min="0"></label>
              <label>Player <select id="strategyEventPlayer"></select></label>
            </div>
            <label><span>Label</span><input id="strategyEventLabel" maxlength="48"></label>
            <label><span>Notes</span><textarea id="strategyEventNote" maxlength="360"></textarea></label>
            <div class="strategy-toolbar">${button("addEvent","Add event")}${button("updateEvent","Update event")}${button("deleteEvent","Delete event")}</div>
            <div class="strategy-event-list"></div>
          </div>
        </details>
        <details class="strategy-card strategy-library">
          <summary>Team playbook</summary>
          <div class="strategy-stack">
            <label><span>Description</span><textarea id="strategyDescription" maxlength="1000"></textarea></label>
            <label><span>Player notes</span><textarea id="strategyInstruction" maxlength="500"></textarea></label>
            <div class="strategy-toolbar">
              <label>Find <input type="search" id="strategySearch"></label>
              <label>Category <select id="strategyFilter">${options(["All",...categories])}</select></label>
            </div>
            <label>Saved strategies <select id="strategySaved"></select></label>
            <div class="strategy-toolbar">${button("new","New")}${button("load","Load")}${button("duplicate","Duplicate saved")}${button("delete","Delete saved")}</div>
            <div class="strategy-toolbar"><label>Example <select id="strategyExample">${options(exampleNames)}</select></label>${button("example","Open editable example")}</div>
          </div>
        </details>
      </div>
      <output id="strategyStatus" role="status"></output>
    </div>`;
  const get = id => dialog.querySelector("#strategy"+id);
  const frameView = dialog.querySelector("iframe");
  const timeline = dialog.querySelector(".strategy-timeline-content");
  const scrub = dialog.querySelector(".strategy-scrub");
  const trackRows = [...dialog.querySelectorAll("[data-track]")];
  const eventTrack = dialog.querySelector("[data-event-track]");
  const head = dialog.querySelector(".strategy-head-line");
  const play = dialog.querySelector('[data-action="play"]');
  const status = message => { const output = get("Status"); if (output) output.textContent = message; };
  const eventList = dialog.querySelector(".strategy-event-list");
  const defaults = clone(ordinary);
  let board, guides, ball, current = imported || makeStrategy(defaults);
  let selected = 0, frame = 0, drafts = new Map(), selectedKeys = new Set(), eventId = null, clipboard = [];
  let history = [], future = [], raf = null, dirty = false, loading = true;
  let library = [];
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || "[]");
    if (Array.isArray(saved)) library = saved.filter(value => value?.version === 1 &&
      value.tracks?.length === 8 && value.board?.markers?.length === 8 && Array.isArray(value.events) &&
      Number.isInteger(value.frames) && value.frames >= FPS && value.frames <= LIMIT);
  } catch { status("The saved playbook could not be read."); }

  const gif = installGifExport(dialog,{getBoard:()=>board,getStrategy:()=>current,pause});

  function persist(next) {
    try {
      localStorage.setItem(STORAGE,JSON.stringify(next));
      library = next;
      updateLibrary();
      return true;
    } catch { status("Could not save the playbook. Browser storage may be full or unavailable."); return false; }
  }
  function updateLibrary() {
    const name = get("Saved").value || current.id;
    const query = get("Search").value.trim().toLowerCase();
    const category = get("Filter").value;
    const results = library.filter(item => (category === "All" || item.category === category) &&
      [item.name,item.callout,item.description,item.category].join(" ").toLowerCase().includes(query));
    get("Saved").replaceChildren(...results.map(item => new Option(item.callout ? item.name+" · "+item.callout : item.name,item.id)));
    if (results.some(item => item.id === name)) get("Saved").value = name;
  }
  function syncFields() {
    get("Name").value = current.name;
    get("Callout").value = current.callout;
    get("Category").value = current.category;
    get("Description").value = current.description;
    get("Instruction").value = current.instructions[selected];
    get("Arena").value = current.board.arena;
    get("PlayerSize").value = current.board.playerSize ?? 52;
    get("StartingThrust").checked = current.board.markers[selected].thrust !== false;
    get("Duration").value = current.frames/FPS;
    get("Frame").max = get("EventFrame").max = scrub.max = current.frames;
    get("Time").max = current.frames/FPS;
    dialog.querySelector('[data-action="orient"]').textContent = current.board.isVerticalCourt ? "Horizontal court" : "Vertical court";
  }
  function remember() {
    history.push(clone(current));
    if (history.length > 40) history.shift();
    future = [];
    dirty = true;
  }
  function refresh() {
    syncFields();
    renderTracks();
    renderEvents();
    paintFrame();
    gif.refresh();
  }
  function edit(change) {
    pause();
    remember();
    change();
    refresh();
  }
  async function load(value) {
    pause();
    loading = true;
    current = clone(value);
    if(current.board.arena==="sigma-rectified") current.board.arena="sigma-orthographic";
    dirty = false;
    frame = selected = 0;
    history = []; future = []; drafts.clear(); selectedKeys.clear(); eventId = null;
    try { await board.load(current.board,theme); }
    finally { loading = false; }
    if (dialog.open && frameView.isConnected) {
      setMode("move");
      refresh();
    }
  }
  async function restoreHistory(from,to) {
    const next = from.pop();
    if (!next) return;
    pause();
    to.push(clone(current));
    const previousBoard = current.board;
    current = next;
    dirty = true;
    frame = Math.min(frame,current.frames);
    drafts.clear(); selectedKeys.clear(); eventId = null;
    if (previousBoard.isVerticalCourt !== current.board.isVerticalCourt ||
        previousBoard.arena !== current.board.arena || previousBoard.drawing !== current.board.drawing ||
        previousBoard.playerSize !== current.board.playerSize) {
      loading = true;
      try { await board.load(current.board,theme); }
      finally { loading = false; }
    }
    refresh();
  }
  function readCourt() {
    const {drawing,fieldPoints,playArrows,markers} = board.snapshot();
    current.board = {...current.board,drawing,fieldPoints,playArrows,
      markers:current.board.markers.map((marker,i) => ({...markers[i],x:marker.x,y:marker.y,hidden:marker.hidden}))};
  }
  function permitReplace() {
    return !dirty || confirm("Discard the current unsaved strategy edits?");
  }
  function setMode(mode) {
    board.setMode(mode);
    for (const [action,value] of [["move","move"],["draw","draw"],["route","arrows"]]) {
      dialog.querySelector(`[data-action="${action}"]`).setAttribute("aria-pressed",String(value===mode));
    }
  }
  function selectTrack(index) {
    selected = index;
    get("Instruction").value = current.instructions[index];
    get("StartingThrust").checked = current.board.markers[index].thrust !== false;
    updateThrustControl();
    get("EventPlayer").value = index;
    for (const [i,row] of trackRows.entries()) row.classList.toggle("is-selected",i===index);
    get("Ease").value = current.tracks[selected].find(key => key.frame === frame)?.ease || get("Ease").value;
    paintGuides();
  }
  function selectAndFocus(index) { selectTrack(index); board.select(index); }
  function keyId(i,frame) { return i+":"+frame; }
  function getSelectedKeys() {
    const result = [];
    for (const [player,track] of current.tracks.entries()) {
      for (const key of track) if (selectedKeys.has(keyId(player,key.frame))) result.push({player,...key});
    }
    return result.sort((a,b) => a.frame-b.frame || a.player-b.player);
  }
  function seek(value) {
    pause();
    if (!Number.isFinite(value)) return;
    const target = clip(Math.round(value),0,current.frames);
    if (target !== frame) drafts.clear();
    frame = target;
    if (!eventId) get("EventFrame").value = frame;
    paintFrame();
    const key = current.tracks[selected].find(entry => entry.frame===frame);
    if (key) get("Ease").value = key.ease;
  }
  function mark(i,point) {
    const [x,y] = point;
    const track = current.tracks[i];
    setKey(track,{frame,x,y,ease:track.find(key=>key.frame===frame)?.ease || get("Ease").value});
    selectedKeys.add(keyId(i,frame));
    drafts.delete(i);
  }
  function enterKey(all = false) {
    const {points} = sampleFrame(current,frame);
    edit(() => {
      selectedKeys.clear();
      for (const [i,point] of points.entries()) if (all || i === selected) mark(i,drafts.get(i) || point);
    });
  }
  function paste(keys, target, remove = false) {
    if (!keys.length) { status("Select keyframes first."); return; }
    const offset = clip(target-keys[0].frame,-keys[0].frame,current.frames-keys.at(-1).frame);
    edit(() => {
      if (remove) for (const {player,frame} of keys) current.tracks[player] = current.tracks[player].filter(key=>key.frame!==frame);
      selectedKeys.clear();
      for (const {player,...key} of keys) {
        const shifted = {...key,frame:key.frame+offset};
        setKey(current.tracks[player],shifted);
        selectedKeys.add(keyId(player,shifted.frame));
      }
    });
  }
  function renderTracks() {
    const labels = current.board.markers.map((marker,i) => marker.label || (i < 4 ? "R"+(i+1) : "B"+(i-3)));
    get("EventPlayer").replaceChildren(...labels.map((label,i) => new Option(label,i)));
    get("EventPlayer").value = current.events.find(event=>event.id===eventId)?.player ?? selected;
    for (const [index,row] of trackRows.entries()) {
      row.classList.toggle("is-selected",index===selected);
      const label = row.firstElementChild;
      label.textContent = labels[index];
      label.title = labels[index];
      row.replaceChildren(label,...current.tracks[index].map(key => {
        const marker = document.createElement("button");
        marker.type = "button";
        marker.className = "strategy-key";
        marker.classList.toggle("is-picked",selectedKeys.has(keyId(index,key.frame)));
        marker.dataset.keyFrame = key.frame;
        marker.dataset.keyPlayer = index;
        marker.style.left = "clamp(8px,"+key.frame/current.frames*100+"%,calc(100% - 8px))";
        marker.title = labels[index]+" · frame "+key.frame+" · "+key.ease;
        marker.setAttribute("aria-label",marker.title);
        marker.setAttribute("aria-pressed",String(selectedKeys.has(keyId(index,key.frame))));
        return marker;
      }));
    }
    const markers = current.events.map(event => {
      const marker = document.createElement("button");
      marker.type = "button";
      marker.className = "strategy-key";
      marker.dataset.event = event.id;
      marker.style.left = "clamp(8px,"+event.frame/current.frames*100+"%,calc(100% - 8px))";
      marker.title = (event.label || event.type)+" · frame "+event.frame;
      marker.setAttribute("aria-label",marker.title);
      return marker;
    });
    eventTrack.replaceChildren(eventTrack.firstElementChild,...markers);
  }
  function renderEvents() {
    eventList.replaceChildren(...current.events.map(event => {
      const item = document.createElement("button");
      item.type = "button";
      item.dataset.event = event.id;
      item.textContent = stamp(event.frame)+"s · "+(event.label || event.type);
      item.title = event.note;
      item.setAttribute("aria-pressed",String(event.id === eventId));
      return item;
    }));
    for (const button of dialog.querySelectorAll('[data-action="updateEvent"],[data-action="deleteEvent"]')) button.disabled = !eventId;
    const chosen = current.events.find(event=>event.id===eventId);
    get("EventSelection").textContent = chosen ? (chosen.label || chosen.type)+" · frame "+chosen.frame : "";
  }
  function chooseEvent(id) {
    const event = current.events.find(value => value.id===id);
    if (!event) return;
    eventId = id;
    selectedKeys.clear();
    renderTracks();
    seek(event.frame);
    get("EventType").value = event.type;
    get("EventFrame").value = event.frame;
    get("EventPlayer").value = event.player;
    get("EventLabel").value = event.label;
    get("EventNote").value = event.note;
    renderEvents();
  }
  function saveEvent(replace) {
    const event = {id:replace ? eventId : crypto.randomUUID(),
      frame:clip(Math.round(Number(get("EventFrame").value)),0,current.frames),type:get("EventType").value,
      player:Number(get("EventPlayer").value),label:get("EventLabel").value.trim(),note:get("EventNote").value.trim()};
    if (event.type === "Callout" && !event.label) { status("Enter a label for the callout."); return; }
    edit(() => {
      current.events = [...current.events.filter(value=>value.id!==event.id && !sameThrust(value,event)),event].sort((a,b)=>a.frame-b.frame);
      eventId = event.id;
    });
    chooseEvent(event.id);
  }
  function thrustAtPlayhead() {
    return current.events.find(event=>event.type==="Thrust" && event.player===selected && event.frame===frame);
  }

  function updateThrustControl() {
    const existing = Boolean(thrustAtPlayhead());
    const button = dialog.querySelector('[data-action="thrust"]');
    button.textContent = existing ? "Remove thrust event" : "Add thrust event";
    button.setAttribute("aria-pressed",String(existing));
  }

  function toggleThrust() {
    const existing=thrustAtPlayhead();
    const event={id:crypto.randomUUID(),type:"Thrust",player:selected,frame,label:"",note:""};
    edit(()=>{
      selectedKeys.clear();
      if (existing) {
        current.events=current.events.filter(value=>!sameThrust(value,event));
        eventId=null;
      } else {
        current.events=[...current.events,event].sort((a,b)=>a.frame-b.frame);
        eventId=event.id;
      }
    });
    if (!existing) chooseEvent(event.id);
    status(existing ? "Thrust event removed." : "Thrust event added at frame "+frame+".");
  }

  function svg(tag,attrs) {
    const element = guides.ownerDocument.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [key,value] of Object.entries(attrs)) element.setAttribute(key,value);
    return element;
  }
  function paintGuides() {
    if (!guides || loading) return;
    guides.replaceChildren();
    if (raf !== null) return;
    const path = i => [current.board.markers[i],...current.tracks[i]];
    const nodes = [];
    const ratio = board.field.clientWidth / Math.max(1,board.field.clientHeight);
    for (const [i,track] of current.tracks.entries()) {
      if (get("Paths").checked || (i===selected && get("Trajectory").checked)) {
        if (track.length) nodes.push(svg("polyline",{points:path(i).map(p=>p.x+","+p.y).join(" "),
          fill:"none",stroke:team(i),"stroke-width":i===selected ? 2.5 : 1.5,
          "vector-effect":"non-scaling-stroke","stroke-dasharray":"4 3",opacity:i===selected ? 1 : .6}));
      }
      if (get("PathKeys").checked && i===selected) {
        for (const point of track) nodes.push(svg("ellipse",{cx:point.x,cy:point.y,rx:.6,ry:.6*ratio,fill:"#fff",stroke:team(i),"stroke-width":".3"}));
      }
    }
    const selectedTrack = current.tracks[selected];
    const previous = selectedTrack.filter(key=>key.frame<frame).at(-1) || (frame ? current.board.markers[selected] : null);
    const next = selectedTrack.find(key=>key.frame>frame);
    for (const [enabled,point,fill] of [[get("PrevGhost").checked,previous,team(selected)],[get("NextGhost").checked,next,"#c8f4ff"]]) {
      if (enabled && point) nodes.push(svg("ellipse",{cx:point.x,cy:point.y,rx:2,ry:2*ratio,fill,stroke:team(selected),opacity:".55"}));
    }
    guides.append(...nodes);
  }
  function paintFrame() {
    if (!board || loading) return;
    const state = sampleFrame(current,frame);
    for (const [i,marker] of board.markers.entries()) {
      board.position(i,...(drafts.get(i) || state.points[i]));
      marker.classList.toggle("is-hidden",state.hidden[i]);
      marker.classList.toggle("strategy-pulse",Boolean(state.pulses[i]));
      if(Number.isFinite(state.aims[i])){
        marker.dataset.aim=String(state.aims[i]);
        marker.style.setProperty("--replay-aim",state.aims[i]+"rad");
      } else delete marker.dataset.aim;
      marker.dataset.strategyPulse = state.pulses[i];
      marker.dataset.thrust = String(current.board.markers[i].thrust !== false);
    }
    ball.hidden = !state.ball;
    if (state.ball) [ball.style.left,ball.style.top] = state.ball.map(n=>n+"%");
    const caption = get("Caption");
    const line = captionFor(current,state,get("Captions").checked);
    if (caption.textContent !== line) caption.textContent = line;
    if (document.activeElement !== get("Frame")) get("Frame").value = frame;
    if (document.activeElement !== get("Time")) get("Time").value = stamp(frame);
    scrub.value = frame;
    head.style.left = frame/current.frames*100+"%";
    updateThrustControl();
    if (raf === null) paintGuides();
  }
  function pause() {
    if (raf === null) return;
    cancelAnimationFrame(raf);
    raf = null;
    play.textContent = "Play";
    board.field.inert = false;
    paintGuides();
  }
  function togglePlayback() {
    if (raf !== null) { pause(); return; }
    drafts.clear();
    if (frame >= current.frames) frame = 0;
    const startFrame = frame, startTime = performance.now(), speed = Number(get("Speed").value);
    board.field.inert = true;
    play.textContent = "Pause";
    const tick = now => {
      const next = clip(startFrame+Math.floor((now-startTime)*FPS*speed/1000),0,current.frames);
      if (next!==frame) { frame = next; paintFrame(); }
      if (frame===current.frames) pause();
      else raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    guides.replaceChildren();
    paintFrame();
  }
  function jumpKey(direction) {
    const keys = current.tracks[selected];
    const key = direction < 0 ? keys.filter(item=>item.frame < frame).at(-1) : keys.find(item=>item.frame > frame);
    seek(key?.frame ?? (direction < 0 ? 0 : current.frames));
  }
  function rotateCourt() {
    pause();
    readCourt();
    const vertical = !current.board.isVerticalCourt;
    const rotate = ({x,y}) => vertical ? {x:y,y:100-x} : {x:100-y,y:x};
    edit(() => {
      board.orient(vertical);
      const snapshot = board.snapshot();
      Object.assign(current.board,{isVerticalCourt:vertical,fieldPoints:snapshot.fieldPoints,
        drawing:snapshot.drawing,playArrows:snapshot.playArrows});
      current.board.markers.forEach(marker => Object.assign(marker,rotate(marker)));
      for (const track of current.tracks) for (const key of track) {
        Object.assign(key,rotate(key));
        if(Number.isFinite(key.aim))key.aim+=vertical?-Math.PI/2:Math.PI/2;
      }
      drafts.clear();
    });
  }
  const actions = {
    close: () => { if (permitReplace()) dialog.close(); },
    begin:()=>seek(0), prior:()=>seek(frame-1), next:()=>seek(frame+1), end:()=>seek(current.frames),
    play:togglePlayback, restart:()=>{seek(0);togglePlayback();},
    priorKey:()=>jumpKey(-1),nextKey:()=>jumpKey(1),
    key:()=>enterKey(),all:()=>enterKey(true),thrust:toggleThrust,gifSettings:gif.toggle,
    shiftKeys:()=>paste(getSelectedKeys(),frame,true),
    deleteKeys:()=>{
      if (selectedKeys.size) edit(()=>{
        current.tracks = current.tracks.map((track,i) => track.filter(key=>!selectedKeys.has(keyId(i,key.frame))));
        selectedKeys.clear();
      });
    },
    copy:()=>{clipboard=getSelectedKeys();status(clipboard.length ? "Copied "+clipboard.length+" keyframe(s)." : "Select keyframes first.");},
    paste:()=>paste(clipboard,frame),
    duplicateKeys:()=>paste(getSelectedKeys(),frame),
    clearTrack:()=>{
      if (current.tracks[selected].length) edit(()=>{current.tracks[selected]=[];selectedKeys.clear();drafts.delete(selected);});
    },
    undo:()=>restoreHistory(history,future),redo:()=>restoreHistory(future,history),
    move:()=>setMode("move"),draw:()=>{pause();setMode("draw");},route:()=>{pause();setMode("arrows");},
    clear:()=>{pause();board.clear();dirty=true;},export:()=>board.export(),orient:rotateCourt,
    convert:()=>{
      const route = board.snapshot().playArrows.find(value=>value.index===selected);
      const end = Math.min(current.frames,frame+Math.round(Number(get("RouteTime").value)*FPS));
      if (!route || end<=frame) {status("Draw a route for the selected player and leave time after the playhead.");return;}
      const keys = routeKeys(route.points,frame,end);
      if (keys.length) edit(()=>keys.forEach(key=>setKey(current.tracks[selected],key)));
    },
    addEvent:()=>saveEvent(false),updateEvent:()=>saveEvent(true),
    deleteEvent:()=>{
      if (!eventId) return;
      edit(()=>{current.events=current.events.filter(event=>event.id!==eventId);eventId=null;});
      status("Timeline event deleted.");
    },
    save:()=>{
      pause();
      readCourt();
      current.name = get("Name").value.trim() || "Untitled strategy";
      current.callout = get("Callout").value.trim();
      const saved = clone(current);
      const next = library.some(item=>item.id===saved.id) ?
        library.map(item=>item.id===saved.id ? saved : item) : [...library,saved];
      if (persist(next)) {
        dirty=false;
        get("Saved").value=current.id;
        syncFields();
        status(drafts.size ? "Strategy saved. Add a keyframe to keep a staged position." : "Strategy saved.");
      }
    },
    new:()=>{if (permitReplace()) return load(makeStrategy(defaults));},
    example:()=>{if (permitReplace()) return load(exampleStrategy(defaults,get("Example").value));},
    load:()=>{
      const saved = library.find(item=>item.id===get("Saved").value);
      if (saved && permitReplace()) return load(saved);
    },
    duplicate:()=>{
      const saved = library.find(item=>item.id===get("Saved").value);
      if (!saved || !permitReplace()) return;
      const copy = {...clone(saved),id:crypto.randomUUID(),name:(saved.name.slice(0,72)+" (copy)")};
      if (persist([...library,copy])) {get("Saved").value=copy.id;return load(copy);}
    },
    delete:()=>{
      const saved = library.find(item=>item.id===get("Saved").value);
      if (saved && confirm('Delete "'+saved.name+'" from the playbook?')) {
        if (persist(library.filter(item=>item.id!==saved.id))) {
          if (current.id===saved.id) dirty=true;
          status("Strategy deleted.");
        }
      }
    },
  };

  function pickKey(target,event) {
    eventId=null;
    renderEvents();
    const i = Number(target.dataset.keyPlayer), at = Number(target.dataset.keyFrame);
    const id = keyId(i,at);
    if (event.shiftKey || event.ctrlKey || event.metaKey || get("Multi").checked) {
      if (selectedKeys.has(id)) selectedKeys.delete(id);
      else selectedKeys.add(id);
    } else if (!selectedKeys.has(id)) selectedKeys = new Set([id]);
    selectAndFocus(i);
    seek(at);
    renderTracks();
  }
  dialog.onclick = async event => {
    if (!board || loading) {
      if (event.target.closest('[data-action="close"]')) dialog.close();
      return;
    }
    const trigger = event.target.closest("[data-action],[data-key-frame],[data-event],[data-player]");
    if (!trigger) return;
    try {
      if (trigger.dataset.action) await actions[trigger.dataset.action]?.();
      else if (trigger.dataset.keyFrame !== undefined) pickKey(trigger,event);
      else if (trigger.dataset.event) chooseEvent(trigger.dataset.event);
      else selectAndFocus(Number(trigger.dataset.player));
    } catch {status("That strategy change could not be completed.");}
  };
  let keyDrag = null;
  timeline.addEventListener("pointerdown",event=>{
    const key = event.target.closest("[data-key-frame]");
    if (!key || event.button!==0 || event.shiftKey || event.ctrlKey || event.metaKey || get("Multi").checked) return;
    keyDrag = {key,id:event.pointerId,x:event.clientX,at:Number(key.dataset.keyFrame),active:false};
    key.setPointerCapture(event.pointerId);
  });
  timeline.addEventListener("pointermove",event=>{
    if (keyDrag?.id!==event.pointerId) return;
    const delta = event.clientX-keyDrag.x;
    if (Math.abs(delta)>4) keyDrag.active=true;
    if (!keyDrag.active) return;
    const to = clip(Math.round(keyDrag.at+delta/timeline.clientWidth*current.frames),0,current.frames);
    keyDrag.key.style.left = to/current.frames*100+"%";
  });
  timeline.addEventListener("pointercancel",()=>{keyDrag=null;renderTracks();});
  timeline.addEventListener("pointerup",event=>{
    if (keyDrag?.id!==event.pointerId) return;
    const {key,x,at,active} = keyDrag;
    keyDrag=null;
    if (!active) return;
    const player=Number(key.dataset.keyPlayer);
    const id=keyId(player,at);
    if (!selectedKeys.has(id)) selectedKeys = new Set([id]);
    const keys=getSelectedKeys();
    if (!keys.length) return;
    const shift=Math.round((event.clientX-x)/timeline.clientWidth*current.frames);
    paste(keys,keys[0].frame+shift,true);
    seek(clip(at+shift,0,current.frames));
  });
  scrub.oninput = () => seek(Number(scrub.value));
  get("Frame").onchange = () => {seek(Number(get("Frame").value));get("Frame").value=frame;};
  get("Time").onchange = () => {seek(Number(get("Time").value)*FPS);get("Time").value=stamp(frame);};
  get("Speed").value = "1";
  get("Zoom").onchange = () => {timeline.style.width=Number(get("Zoom").value)*100+"%";};
  get("Duration").onchange = () => {
    const length = clip(Math.round(Number(get("Duration").value)*FPS),FPS,LIMIT);
    if (length<current.frames && (current.events.some(event=>event.frame>length) || current.tracks.some(track=>track.some(key=>key.frame>length))) &&
        !confirm("Trim keys and events beyond the new duration?")) {syncFields();return;}
    edit(()=>{
      current.frames=length;
      current.tracks=current.tracks.map(track=>track.filter(key=>key.frame<=length));
      current.events=current.events.filter(event=>event.frame<=length);
      frame=Math.min(frame,length);
      eventId=null;selectedKeys.clear();drafts.clear();
    });
  };
  get("PlayerSize").onchange = () => edit(()=>{
    current.board.playerSize=clip(Math.round(Number(get("PlayerSize").value)),28,90);
    board.setPlayerSize(current.board.playerSize);
  });
  get("StartingThrust").onchange = () => edit(()=>{
    current.board.markers[selected].thrust=get("StartingThrust").checked;
  });
  get("Arena").onchange = () => edit(()=>{current.board.arena=get("Arena").value;board.arena(current.board.arena);});
  get("Ease").onchange = ()=>{
    const keys = getSelectedKeys();
    const atFrame = current.tracks[selected].find(key=>key.frame===frame);
    if (!keys.length && atFrame) keys.push({player:selected,...atFrame});
    const ease = get("Ease").value;
    if (keys.length) edit(()=>keys.forEach(({player,...key})=>setKey(current.tracks[player],{...key,ease})));
  };
  for (const [id,key] of [["Name","name"],["Callout","callout"],["Category","category"],["Description","description"]]) {
    get(id).onchange = () => edit(()=>{ current[key]=get(id).value; });
  }
  get("Instruction").onchange = () => edit(()=>{current.instructions[selected]=get("Instruction").value;});
  get("Search").oninput = get("Filter").onchange = updateLibrary;
  for (const id of ["PrevGhost","NextGhost","Paths","Trajectory","PathKeys","Captions"]) get(id).onchange=paintFrame;
  function keydown(event) {
    if (!dialog.open || loading || event.target.closest?.("input,textarea,select,[contenteditable=true]")) return;
    const key = event.key.toLowerCase();
    const modifier = event.ctrlKey || event.metaKey;
    const action = modifier ? ({z:event.shiftKey?"redo":"undo",y:"redo",c:"copy",v:"paste",s:"save"})[key] :
      ({arrowleft:event.shiftKey?"priorKey":"prior",arrowright:event.shiftKey?"nextKey":"next",home:"begin",end:"end",k:"key",t:"thrust",delete:eventId ? "deleteEvent" : "deleteKeys"})[key];
    if (!(action || key===" " && !event.target.closest?.("button"))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    actions[action || "play"]();
  }
  dialog.onkeydown = keydown;
  dialog.oncancel = event => {
    if (!permitReplace()) event.preventDefault();
  };
  dialog.onclose = ()=>{
    gif.cancel();
    pause();
    dialog.onclick = dialog.onkeydown = dialog.oncancel = dialog.onclose = null;
    dialog.replaceChildren();
  };
  frameView.onload = async () => {
    board = frameView.contentWindow.strategyBoard;
    if (!board) {status("The editing court could not be opened.");return;}
    const doc = frameView.contentDocument;
    guides = doc.createElementNS("http://www.w3.org/2000/svg","svg");
    guides.setAttribute("class","strategy-guides");
    guides.setAttribute("viewBox","0 0 100 100");
    guides.setAttribute("preserveAspectRatio","none");
    guides.setAttribute("aria-hidden","true");
    ball = doc.createElement("span");
    ball.className = "strategy-ball";
    ball.setAttribute("aria-label","Ball");
    board.field.append(guides,ball);
    board.connect({
      selected:selectTrack,keydown,
      resize:()=>{
        if (!frameView.isConnected) return;
        frameView.style.height = Math.ceil(doc.querySelector("main").getBoundingClientRect().height)+2+"px";
        paintGuides();
      },
      moved:(i,point)=>{
        if (loading || raf !== null) return;
        if (get("Auto").checked) edit(()=>{selectedKeys.clear();mark(i,point);});
        else {
          drafts.set(i,point);
          status("Position staged. Add / update key to record it at this frame.");
        }
      },
      changed:()=>{if (!loading) dirty=true;},
    });
    try { await load(current); dirty=Boolean(imported); }
    catch {status("The strategy court could not load.");}
  };
  updateLibrary();
  dialog.showModal();
}
