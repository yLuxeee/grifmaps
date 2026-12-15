import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {example,source,decode,gamesFromSeries,atTime,project,sigma,toStrategy,sample} from "../public/replay-model.mjs";
import {sampleFrame} from "../public/strategy-model.mjs";

const halo="00c8ea66-ab74-41fa-be58-e7d27bc7a268";
assert.deepEqual(source("https://haloquery.com/matches/"+halo+"?game=1"),{id:halo});
assert.deepEqual(source(halo),{id:halo});
assert.deepEqual(source(example),{series:"season10/pro/013"});
assert.throws(()=>source("https://haloquery.com.invalid/matches/"+halo));
assert.throws(()=>source(example+"/other"));
assert.throws(()=>decode({roster:[],lives:[]}));
assert.deepEqual(project(16361,17422,sigma).map(Math.round),[4,50]);
assert.deepEqual(project(16361,15398,sigma,true).map(Math.round),[50,4]);
assert.equal(sample([{ms:1},{ms:1000}],500),null);
assert.equal(sample([{ms:1,segment:0},{ms:100,segment:1}],50),null);

if(process.argv.length>3) {
  const game=gamesFromSeries(JSON.parse(readFileSync(process.argv[2]))).find(g=>g.number===13);
  const sourceData=JSON.parse(readFileSync(process.argv[3]));
  const t0=performance.now();
  const m=decode({...game,...sourceData});
  const t1=performance.now();
  assert.equal(m.count,71956);
  assert.equal(m.carries.length,67);
  assert.equal(m.names[atTime(m,34200).carrier],"Hells Angel cx");
  assert.equal(atTime(m,34567).carrier,-1);
  assert.equal(atTime(m,31000).players.filter(Boolean).length,8);
  assert(m.events.every(e=>e.kind.startsWith("Carry")));
  const first=sourceData.lives[0],p=atTime(m,first.points[0][0]).players[game.roster.findIndex(r=>r.id===first.playerId)];
  assert.equal(p.recorded,true);
  assert.equal(p.x,first.points[0][1]);
  let frames=0;
  const t2=performance.now();
  for(let time=m.start;time<m.end;time+=1000/60) {atTime(m,time);frames++;}
  console.log({indexMs:t1-t0,sampleMs:performance.now()-t2,frames});
  const board={markers:m.names.map(label=>({label,thrust:false})),isVerticalCourt:false};
  const s=toStrategy(m,board,m.start,m.start+5000,sigma);
  assert(s.events.some(e=>e.type==="Track gap"));
  assert(s.events.every(e=>!["Death","Respawn","Score","Thrust"].includes(e.type)));
  assert.equal(sampleFrame(s,240).ball,null);
  assert.equal(sampleFrame(s,210).ball!==null,true);
  assert.equal(atTime(m,34200).carrier,0);
  assert.throws(()=>toStrategy(m,board,m.start,m.end,sigma));
  // Structural adapter check using only positions recorded in the real game.
  const film=decode({players:game.roster.map(r=>({id:r.id,kind:{human:{gamertag:r.name}},team:r.team})),
    lives:sourceData.lives.map(l=>({player:l.playerId,samples:l.points.map(([ms,x,y])=>({tick:Math.round(ms*.06),raw:[x,y]}))}))});
  assert.equal(film.count,m.count);
  assert.deepEqual(film.names,m.names);
}
console.log("Passed replay source, calibration, continuity and input checks.");
