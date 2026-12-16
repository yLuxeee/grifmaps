// Treat round changes as navigation hints only. Never rewrite recorded events,
// lives or carries. Run on open so cached and uploaded games use the same rules.
export function replayRounds(m){
  const explicit=m.events.filter(e=>e.kind==="Round start"&&e.ms<=m.end);
  const observed=m.events.filter(e=>e.kind==="Round observed");
  const anchors=[];
  for(const e of explicit){
    const ms=Math.max(m.start,e.ms);
    if(ms-(anchors.at(-1)?.ms??-Infinity)<1000)continue;
    anchors.push({ms,method:"Recorded"});
  }
  if(anchors.length)return anchors;
  const ends=m.events.filter(e=>e.kind==="Round end");
  const goals=m.events.filter(e=>e.kind==="Goal");

  // Sigma's starting rows are about 1,010 raw units from midfield. Require
  // four distinct slots per team and a stable 4v4 roster, regardless of flips.
  if(m.tracks.length!==8)return [];
  const waves=[];
  for(const [i,track] of m.tracks.entries()){
    for(let j=0;j<track.length;j++){
      const p=track[j],prev=track[j-1];
      if(prev&&(prev.segment===p.segment||p.ms-prev.ms<6000))continue;
      if(Math.abs(Math.abs(p.y-16410)-1010)>100||Math.abs(p.x-16361)>850)continue;
      waves.push({i,p,prev});
    }
  }
  waves.sort((a,b)=>a.p.ms-b.p.ms);
  for(let n=0;n+7<waves.length;n++){
    const wave=waves.slice(n,n+8),ms=wave[0].p.ms;
    if(wave[7].p.ms-ms>900||new Set(wave.map(w=>w.i)).size!==8)continue;
    const side=wave.map(w=>Math.sign(w.p.y-16410)*(w.i<4?1:-1));
    if(new Set(side).size!==1)continue;
    const slots=[0,4].map(i=>wave.filter(w=>w.i>=i&&w.i<i+4).map(w=>w.p.x));
    if(slots.some(row=>row.sort((a,b)=>a-b).some((x,j)=>Math.abs(x-[16304,16340,16382,16418][j])>26)))continue;
    if(!anchors.length){
      if(wave.some(w=>w.prev)||ms!==m.start)continue;
    }else{
      const stops=wave.map(w=>w.prev?.ms);
      if(stops.some(t=>t==null))continue;
      const last=Math.max(...stops);
      if(ms-last<6000||ms-last>12000||last-Math.min(...stops)>5500)continue;
      // If objective timestamps exist, require corroboration. A wipe
      // alone, even one followed by a full spawn, isn't a scored reset.
      const near=e=>e.ms>=last-1500&&e.ms<=ms;
      if(ends.length&&!ends.some(near))continue;
      if(!ends.length&&goals.length&&!goals.some(near))continue;
      if(!observed.length&&!ends.length&&!goals.length&&
         wave.every(w=>m.lifeBounds?.[w.prev.segment]?.death!=null))continue;
      if(m.carries.some(c=>c.start<ms&&c.end>last+500))continue;
      if(ms-anchors.at(-1).ms<10000)continue;
    }
    anchors.push({ms,method:"Detected"});
    n+=7;
  }
  // A scoreboard change confirms a round number, not its start timestamp.
  // Do not silently renumber partial recordings or contradictory evidence.
  for(const e of observed){
    const a=anchors[e.number-1];
    if(!a||e.ms<a.ms-1000||e.ms>=(anchors[e.number]?.ms??Infinity))return [];
    a.method="Detected · scoreboard verified";
  }
  return anchors.length>1?anchors:[];
}
