export const FPS = 60;
export const LIMIT = 60 * FPS;
export const EASES = ["Linear", "Smooth", "Hold"];
export const EVENTS = ["Hammer swing", "Thrust", "Death", "Respawn", "Ball pickup", "Ball drop", "Score", "Custom event", "Callout", "Carry end", "Track gap", "Track return"];
export const clip = (n, min, max) => Math.min(max, Math.max(min, n));

export function makeStrategy(board, name = "Untitled strategy") {
  return {
    version: 1, id: crypto.randomUUID(), name, callout: "", description: "", category: "Neutral",
    frames: 5 * FPS, board: structuredClone(board), tracks: Array.from({length: 8}, () => []),
    events: [], instructions: Array(8).fill(""),
  };
}

export function setKey(track, key) {
  const index = track.findIndex(entry => entry.frame === key.frame);
  if (index < 0) track.push(key);
  else track[index] = key;
  track.sort((a,b) => a.frame-b.frame);
}

export function positionAt(initial, track, frame, aims, index) {
  let previous = {frame:0,x:initial.x,y:initial.y,ease:"Linear"};
  for (const next of track) {
    if (next.frame <= frame) { previous = next; continue; }
    if(aims && Number.isFinite(previous.aim)) aims[index]=previous.aim;
    const t = (frame-previous.frame)/(next.frame-previous.frame);
    const progress = previous.ease === "Hold" ? 0 : previous.ease === "Smooth" ? t*t*(3-2*t) : t;
    return [previous.x+(next.x-previous.x)*progress,previous.y+(next.y-previous.y)*progress];
  }
  if(aims && Number.isFinite(previous.aim)) aims[index]=previous.aim;
  return [previous.x,previous.y];
}

// Playback and GIF export can sample any frame without changing editor state.
export function sampleFrame(strategy, frame) {
  const aims=[];
  const points = strategy.tracks.map((track,i) => positionAt(strategy.board.markers[i],track,frame,aims,i));
  const hidden = strategy.board.markers.map(marker => Boolean(marker.hidden));
  const pulses = Array(8).fill("");
  let carrier = null, looseBall = null, caption = null;
  for (const event of strategy.events) {
    if (event.frame > frame) break;
    const active = frame-event.frame < FPS;
    const index = event.player;
    if (event.type === "Track gap" || event.type === "Track return") hidden[index] = event.type === "Track gap";
    if (event.type === "Death" || event.type === "Respawn") hidden[index] = event.type === "Death";
    if (event.type === "Ball pickup") { carrier = index; looseBall = null; }
    if (event.type === "Ball drop") {
      carrier = null;
      looseBall = positionAt(strategy.board.markers[index],strategy.tracks[index],event.frame);
    }
    if (event.type === "Score" || event.type === "Carry end") { carrier = null; looseBall = null; }
    if (active && ["Hammer swing","Thrust","Respawn"].includes(event.type)) pulses[index] = event.type;
    if (frame-event.frame < FPS*2 && ["Custom event","Callout","Score"].includes(event.type)) caption = event;
  }
  return {aims,points,hidden,pulses,ball:carrier === null ? looseBall : points[carrier],caption};
}

export function captionFor(strategy, state, show) {
  if (!show) return "";
  if (!state.caption) return strategy.callout;
  return [state.caption.label || state.caption.type,state.caption.note].filter(Boolean).join(" · ");
}

export function sameThrust(a,b) {
  return a.type === "Thrust" && b.type === "Thrust" && a.player === b.player && a.frame === b.frame;
}

export function routeKeys(points, start, end) {
  const lengths = points.map((point,i) => i ? Math.hypot(point.x-points[i-1].x,point.y-points[i-1].y) : 0);
  const total = lengths.reduce((sum,n) => sum+n,0);
  if (!total) return [];
  const keys = [];
  let distance = 0;
  points.forEach(({x,y},i) => {
    distance += lengths[i];
    setKey(keys,{frame:Math.round(start+(end-start)*distance/total),x,y,ease:"Linear"});
  });
  return keys;
}

const examples = {
  "Stagger": ["STAGGER","Offensive","The two red tanks swing half a second apart to show staggered pressure.",
    [[0,30,68,34],[0,110,51,40],[1,60,70,60],[1,140,54,56]],[[60,0,"Hammer swing"],[90,1,"Hammer swing"]]],
  "Bait & Refrag": ["REFRAG","Offensive","The first red tank draws a swing. The second tank steps in after it.",
    [[0,60,55,33],[0,135,69,33],[1,130,50,39],[5,75,54,35]],[[70,5,"Hammer swing"],[110,1,"Hammer swing"]]],
  "Screen": ["SCREEN","Offensive","A red tank occupies the defender while the runner takes the outside lane.",
    [[0,70,54,46],[2,70,65,20],[2,210,23,20],[5,110,48,49]],[[80,0,"Hammer swing"],[100,2,"Thrust"]]],
  "Peel": ["PEEL","Defensive","The red tank disengages and moves back toward the runner.",
    [[0,45,48,45],[0,135,66,68],[2,135,75,69],[6,120,62,67]],[[140,0,"Hammer swing"]]],
  "Funnel": ["FUNNEL","Defensive","Two blue defenders close the middle and guide the runner into one lane.",
    [[4,110,34,36],[7,110,34,66],[2,70,62,46],[2,200,42,81]],[[160,7,"Thrust"]]],
};
export const exampleNames = Object.keys(examples);

export function exampleStrategy(board,name) {
  const [callout,category,description,moves,actions] = examples[name];
  const strategy = makeStrategy(board,name);
  Object.assign(strategy,{callout,category,description});
  strategy.board.drawing = null;
  strategy.board.playArrows = [];
  strategy.board.markers.forEach((marker,i) => {
    const point = {x:i < 4 ? 81 : 19,y:22+(i%4)*18};
    Object.assign(marker, strategy.board.isVerticalCourt ? {x:point.y,y:100-point.x} : point,
      {hidden:false,rotation:0,label:i < 4 ? "R"+(i+1) : "B"+(i-3)});
  });
  for (const [player,frame,x,y] of moves) {
    const point = strategy.board.isVerticalCourt ? {x:y,y:100-x} : {x,y};
    setKey(strategy.tracks[player],{frame,...point,ease:"Linear"});
  }
  for (const [frame,player,type] of actions) strategy.events.push({id:crypto.randomUUID(),frame,player,type,label:"",note:""});
  strategy.events.unshift({id:crypto.randomUUID(),frame:0,player:0,type:"Callout",label:callout,note:description});
  return strategy;
}
