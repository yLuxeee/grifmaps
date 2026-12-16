import {FPS, LIMIT, makeStrategy, clip} from "./strategy-model.mjs";

export const example = "https://lateleague.org/agla/match/season10/pro/013";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export function source(input) {
  const value=input.trim().toLowerCase();
  if (uuid.test(value)) return {id:value};
  let u;
  try {u=new URL(value);} catch {}
  if (u && ["https:","http:"].includes(u.protocol) && !u.username && !u.password && !u.port) {
    const host=u.hostname.replace(/^www\./,"");
    const id=/^\/matches\/([^/]+)\/?$/.exec(u.pathname)?.[1];
    if (host==="haloquery.com" && uuid.test(id)) return {id};
    const path=/^\/agla\/match\/(season\d{1,3}\/(?:pro\/|am\/)?\d{1,5})\/?$/.exec(u.pathname);
    if (host==="lateleague.org" && path) return {series:path[1]};
  }
  throw Error("Enter a Halo match ID, a HaloQuery match link or a LateLeague AGLA game URL.");
}

// Series metadata is authoritative. A series URL may list several distinct Halo matches.
export function gamesFromSeries(data) {
  return data.games.flatMap(({match,details})=>(details?.games||[]).filter(g=>uuid.test(g.haloMatchId) &&
    Number.isSafeInteger(g.id)).map(g=>({
      id:g.haloMatchId.toLowerCase(), number:match.seasonMatchNumber, game:g.id, map:g.mapName,
      roster:details.playerStats.filter(p=>p.aglaMatchGameId===g.id).map(p=>({
        id:p.playerId,name:p.xboxGamertag||p.displayName,team:p.teamId
      }))
    })));
}

// Provisional raw axes, not feet. End-line spawn clusters are around 15399 / 17422.
// The existing court has goal markers at 4% and 96%. Different Forge builds need their own fit.
export const sigma={cx:16361,cy:16410,length:2200,width:1600,angle:-90,flip:false};
// Store reflections in court space so turning the display preserves the play.
export function orientPoint(u,v,c,vertical=false){
  if(c.flipX)u=100-u;
  if(c.flip)v=100-v;
  return vertical?[v,100-u]:[u,v];
}
export function replayGoals(c,vertical=false){
  return [3.0494,97.0163].map(u=>{
    const [x,y]=orientPoint(u,50,c,vertical);
    return {x,y};
  });
}
export function orientationKey(m){
  // Local libfilmshell exports sometimes omit the match UUID. Scope those
  // to the actual recording rather than applying a change across a Forge map.
  const signature=[m.asset,m.version,m.start,m.end,m.count,...m.tracks.flatMap(t=>[t[0].x,t[0].y,t.at(-1).ms])];
  return "grifmaps.replay.orientation.v1."+(m.id||signature.join("."));
}
export function project(x,y,c,vertical=false) {
  const a=c.angle*Math.PI/180, dx=x-c.cx,dy=y-c.cy;
  const u=50+(dx*Math.cos(a)+dy*Math.sin(a))*100/c.length;
  const v=50+(-dx*Math.sin(a)+dy*Math.cos(a))*100/c.width;
  return orientPoint(u,v,c,vertical);
}
export function aimVector(yaw,c,vertical=false){
  // libfilmshell world +X is decreasing raw[1], +Y is increasing raw[0].
  const angle=yaw-c.angle*Math.PI/180;
  const u=Math.sin(angle)*(c.flipX?-1:1),v=-Math.cos(angle)*(c.flip?-1:1);
  return vertical?[v,-u]:[u,v];
}

const validTime=n=>Number.isFinite(n)&&n>=0&&n<=14400000;
const tickMs=t=>Math.round(t*1000/FPS);
// Tracks stay red-first. Only presentation is blue-first.
export const numberFor=i=>i<4?i+5:i-3;
export const playerLabel=(model,i)=>model.names[i]?numberFor(i)+" · "+model.names[i]:"";

// OpenSpartan libfilmshell's item catalogue identifies 523b4648 as Generic Ball.
// A pickup alone has no duration. Require the matching equipped slot and a
// recorded endpoint. Never treat a gap in movement as a drop or score.
function filmCarries(data,ids) {
  const pickups=(data.events||[]).filter(({event:e})=>e.type==="pickup"&&e.item==="523b4648")
    .sort((a,b)=>a.tick-b.tick);
  if(!pickups.length) return {};
  const carries=[];
  for(const [i,{tick,event:{player}}] of pickups.entries()){
    const state=data.player_states?.[player];
    if(!ids.has(player)||!state?.held||!state.weapons) continue;
    const slot=state.held.findLast(h=>h.tick<=tick)?.slot;
    if(slot==null||!state.weapons.some(w=>w.tick===tick&&w.slot===slot&&w.weapon==="523b4648")) continue;
    const end=Math.min(
      state.weapons.find(w=>w.tick>tick&&w.slot===slot&&w.weapon!=="523b4648")?.tick??Infinity,
      state.held.find(h=>h.tick>tick&&h.slot!==slot)?.tick??Infinity,
      data.lives.find(l=>l.player===player&&l.death>tick)?.death??Infinity,
      pickups[i+1]?.tick??Infinity);
    if(Number.isFinite(end)&&end>tick) carries.push({playerId:player,start:tickMs(tick),end:tickMs(end)});
  }
  return {carries,partialPossession:carries.length!==pickups.length};
}
// libfilmshell's Generic Ball, Gravity Hammer and Energy Sword tags. Used
// only to qualify additional custom variants on a verified Sigma map.
export function hasGrifballLoadouts(film,compact) {
  if(!compact.carries?.length||compact.roster.length!==8)return false;
  return compact.roster.every(({id})=>{
    const weapons=film.player_states?.[id]?.weapons||[];
    const hammer=weapons.find(w=>["841ac5e5","00007ee6"].includes(w.weapon));
    return hammer&&weapons.some(w=>w.tick===hammer.tick&&["4ff3937e","0000ae3c","0c55765f"].includes(w.weapon));
  });
}
export function filmData(data) {
  const active=new Set(data.lives.filter(l=>l.samples?.length).map(l=>l.player));
  const playing=data.players.filter(p=>active.has(p.id));
  const starters=playing.filter(p=>p.present_at_start===true);
  const selected=playing.length>8 && starters.length===8 ? starters : playing;
  const ids=new Set(selected.map(p=>p.id));
  const roster=selected.map(p=>{
    if (p.teams?.some(t=>t.team!==p.team)) throw Error("Team changes are not supported.");
    return {id:p.id,name:p.kind?.human?.gamertag||p.kind?.bot?.name,team:p.team};
  });
  const lives=data.lives.filter(l=>ids.has(l.player) && l.samples?.length).map(l=>({
    playerId:l.player,death:l.death==null?null:tickMs(l.death),points:l.samples.map(s=>[tickMs(s.tick),...s.raw,s.yaw,s.speed])
  }));
  const events=[];
  for (const {tick,event:e} of data.events||[]) {
    if (e.type==="kill" && !e.inferred && e.scored!==false)
      events.push({ms:tickMs(tick),kind:"Kill",playerId:e.victim,killer:e.killer});
    if (e.type==="action" && (e.kind==="thruster"||e.kind?.melee))
      events.push({ms:tickMs(tick),kind:e.kind==="thruster"?"Dash":"Melee",playerId:e.player});
  }
  // The first scoreboard change in a round is a navigation anchor, not its exact start.
  const rounds=new Map();
  for(const {tick,round} of data.scoreboard?.changes||[]) {
    if(Number.isSafeInteger(round)&&round>=0&&!rounds.has(round)) rounds.set(round,tickMs(tick));
  }
  for(const [number,ms] of rounds) events.push({ms,kind:"Round observed",number:number+1});
  const omitted=playing.length-selected.length;
  return {map:omitted?"Starters only · "+omitted+" late "+(omitted===1?"joiner":"joiners")+" omitted":"Local film",asset:data.header?.map_asset_id,version:data.header?.map_version_id,roster,lives,events,...filmCarries(data,ids)};
}

export function decode(input) {
  const data=input?.players ? filmData(input) : input;
  if (!Array.isArray(data?.roster)||!Array.isArray(data.lives)||data.lives.length>20000)
    throw Error("Choose decoded libfilmshell JSON or a replay with roster and lives.");
  const roster=[...data.roster].sort((a,b)=>a.team-b.team);
  if (roster.length!==8 || [0,1].some(t=>roster.filter(p=>p.team===t).length!==4) ||
      new Set(roster.map(p=>p.id)).size!==8 || roster.some(p=>!Number.isSafeInteger(p.id)||typeof p.name!=="string"||!p.name.trim()))
    throw Error("This experiment requires two stable teams of four named players.");
  const names=roster.map(p=>p.name.trim().slice(0,32));
  const lookup=id=>roster.findIndex(p=>p.id===id);
  const tracks=names.map(()=>[]);
  let start=Infinity,end=0,count=0;
  for (const [segment,life] of data.lives.entries()) {
    const track=tracks[lookup(life.playerId)];
    if (!track) continue;
    for (const [ms,x,y,yaw,speed] of life.points) {
      if (!validTime(ms)||![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<1e7)||++count>1500000)
        throw Error("Invalid or excessive position samples.");
      track.push({ms,x,y,segment,yaw:Number.isFinite(yaw)?yaw:null,speed:Number.isFinite(speed)?speed:null});
      start=Math.min(start,ms);end=Math.max(end,ms);
    }
  }
  for (const track of tracks) {
    if (track.length<2) throw Error("Missing movement for one or more players.");
    track.sort((a,b)=>a.ms-b.ms);
  }
  if (end-start<1000) throw Error("Too little recorded movement.");
  const events=[],carries=[];
  for (const c of Array.isArray(data.carries)?data.carries:[]) {
    if(!c) continue;
    const player=lookup(c.playerId);
    if (player<0||!validTime(c.start)||!validTime(c.end)||c.end<=c.start) continue;
    carries.push({player,start:c.start,end:c.end});
  }
  for (const e of data.events||[]) {
    const player=lookup(e.playerId),killer=lookup(e.killer);
    if (validTime(e.ms)&&["Kill","Goal","Round start","Round observed","Round end","Dash","Melee","Hammer swing","Respawn"].includes(e.kind) &&
        (player>=0||e.kind.startsWith("Round"))) events.push({ms:e.ms,kind:e.kind,player,killer,number:Number.isSafeInteger(e.number)?e.number:null});
  }
  if (events.length+2*carries.length>20000) throw Error("Too many events.");
  carries.sort((a,b)=>a.start-b.start);
  const stops=tracks.map(()=>[]);
  for(const e of events){
    if(e.kind==="Kill"){
      stops[e.player].push(e.ms);
      // A life typically ends one tick before the kill event. Never sample
      // across a respawn or label an unexplained track gap as a death.
      const track=tracks[e.player],p=track[before(track,e.ms)];
      if(p&&e.ms-p.ms<=100&&data.lives[p.segment].death===e.ms)
        e.site={x:p.x,y:p.y};
    }
    if(["Goal","Round start","Round end"].includes(e.kind)) for(const times of stops) times.push(e.ms);
  }
  for(const times of stops) times.sort((a,b)=>a-b);
  for(const [i,c] of carries.entries()){
    const times=stops[c.player];
    const stop=times.find(ms=>ms>c.start);
    c.end=Math.min(c.end,stop??Infinity,carries[i+1]?.start??Infinity);
    if(c.end<=c.start) throw Error("Conflicting ball pickups at the same timestamp.");
    events.push({ms:c.start,player:c.player,kind:"Carry begins"},{ms:c.end,player:c.player,kind:"Carry ends"});
  }
  const ordered=events.filter(e=>e.ms>=start&&e.ms<=end).sort((a,b)=>a.ms-b.ms);
  const kills=new Map(),swings=new Map();
  for(const e of ordered) {
    if(e.kind==="Kill"&&e.killer>=0&&e.player!==e.killer) {
      if(kills.has(e.player)) e.previousKill= e.ms-kills.get(e.player);
      kills.set(e.killer,e.ms);
    }
    if(e.kind==="Hammer swing") {
      if(swings.has(e.player)) e.interval=e.ms-swings.get(e.player);
      swings.set(e.player,e.ms);
    }
  }
  return {asset:uuid.test(data.asset)?data.asset:null,version:uuid.test(data.version)?data.version:null,id:uuid.test(data.id)?data.id:null,map:String(data.map||"Local replay").slice(0,64),names,tracks,start,end,count,
    playerIds:roster.map(p=>p.id),lifeBounds:data.lives.map(l=>({player:lookup(l.playerId),firstSample:l.points?.[0]?.[0],death:validTime(l.death)?l.death:null})),
    possessionKnown:!data.partialPossession&&carries.length>0&&carries.length===data.carries.length,
    events:ordered,carries};
}

// Last sample at or before the requested time. Never connect lives or bridge packet loss.
export function before(track,ms,key="ms") {
  let lo=0,hi=track.length;
  while (lo<hi) {
    const mid=(lo+hi)>>>1;
    if (track[mid][key]<=ms) lo=mid+1; else hi=mid;
  }
  return lo-1;
}
function connected(a,b) {
  return a&&b&&a.segment===b.segment&&b.ms-a.ms<=250&&Math.hypot(b.x-a.x,b.y-a.y)<300;
}
export function sample(track,ms) {
  const i=before(track,ms),a=track[i],b=track[i+1];
  if (!a) return null;
  if (a.ms===ms) return {...a,i,recorded:true};
  if (!connected(a,b)) return null;
  const f=(ms-a.ms)/(b.ms-a.ms);
  const yaw=a.yaw!=null&&b.yaw!=null ? a.yaw+Math.atan2(Math.sin(b.yaw-a.yaw),Math.cos(b.yaw-a.yaw))*f : a.yaw;
  return {...a,x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,yaw,i,recorded:false};
}
export function atTime(model,ms) {
  const {tracks,carries,events}=model;
  const players=tracks.map(track=>sample(track,ms));
  const carry=carries[before(carries,ms,"start")];
  const event=events[before(events,ms)];
  return {players,carrier:carry&&ms<carry.end?carry.player:-1,event,ms};
}
export function trail(track,p) {
  const path=[p];
  for (let i=p.i;i>=0&&track[i].ms>=p.ms-2000;i--) {
    if (!connected(track[i],path.at(-1))) break;
    path.push(track[i]);
  }
  return path;
}
export function describe(m,e) {
  if (!e) return "";
  const who=playerLabel(m,e.player);
  if(e.kind==="Round observed") return "Round "+e.number+" · first scoreboard update";
  if(e.kind==="Kill") return e.killer>=0?playerLabel(m,e.killer)+" → "+who:who+" died";
  return [who,e.kind].filter(Boolean).join(" · ");
}

// Only materialize keyframes for the editable copy. Visibility events reproduce coverage
// gaps without attributing a kill, score, or drop to a gap in the recording.
export function toStrategy(model,board,start,end,calibration) {
  const frames=Math.round((end-start)*FPS/1000);
  if (frames<FPS||frames>LIMIT) throw Error("Choose a clip between 1 and 60 seconds.");
  const s=makeStrategy(board,"Replay "+(start/1000).toFixed(2)+"s");
  s.board.fieldPoints=replayGoals(calibration,board.isVerticalCourt);
  s.frames=frames;
  s.description="Editable replay copy. Track gaps mean missing samples. They do not confirm kills.";
  const event=(frame,player,type,label)=>s.events.push({id:crypto.randomUUID(),frame,player,type,label,note:""});
  let prev;
  for (let frame=0;frame<=frames;frame++) {
    const state=atTime(model,start+(end-start)*frame/frames);
    state.players.forEach((p,i)=>{
      const marker=s.board.markers[i],track=s.tracks[i];
      if (!frame) marker.hidden=!p;
      else if (!!prev.players[i]!==!!p) event(frame,i,p?"Track return":"Track gap","");
      if (!p) {if(track.length) track.at(-1).ease="Hold";return;}
      const [x,y]=project(p.x,p.y,calibration,board.isVerticalCourt).map(n=>clip(n,0,100));
      if (!track.length) Object.assign(marker,{x,y});
      if (!prev?.players[i]||frame%3===0||frame===frames) {
        const key={frame,x,y,ease:"Linear"};
        if(p.yaw!=null){
          const [dx,dy]=aimVector(p.yaw,calibration,board.isVerticalCourt);
          key.aim=Math.atan2(dy,dx);
        }
        track.push(key);
      }
    });
    if (state.carrier!==prev?.carrier) {
      if (state.carrier>=0) event(frame,state.carrier,"Ball pickup","Carry begins");
      else if (prev?.carrier>=0) event(frame,prev.carrier,"Carry end","Carry ends");
    }
    prev=state;
  }
  for (const e of model.events) if (e.ms>=start&&e.ms<=end&&!e.kind.startsWith("Carry"))
    event(Math.round((e.ms-start)*frames/(end-start)),Math.max(0,e.player),
      e.kind==="Goal"?"Score":e.kind==="Hammer swing"?e.kind:"Custom event",describe(model,e));
  s.events.sort((a,b)=>a.frame-b.frame);
  return s;
}
