import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {project,aimVector,sigma,decode,replayGoals,atTime,toStrategy,orientationKey} from "../public/replay-model.mjs";
import {sampleFrame} from "../public/strategy-model.mjs";

const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-7,x+" vs "+y);
const modes=[false,true];
for(const flip of modes) for(const flipX of modes) for(const vertical of modes){
  const c={...sigma,flip,flipX};
  const x=flipX?60:40,y=flip?30:70;
  const expected=vertical?[y,100-x]:[x,y];
  project(c.cx+320,c.cy+220,c,vertical).forEach((n,i)=>close(n,expected[i]));
  const goals=replayGoals(c,vertical);
  assert.equal(goals[0][vertical?"y":"x"]>50,flipX!==vertical);
  for(const yaw of [0,1,Math.PI/2,Math.PI]){
    const vector=aimVector(yaw,c,vertical);
    const p=project(c.cx+Math.sin(yaw)*c.width,c.cy-Math.cos(yaw)*c.length,c,vertical);
    vector.forEach((n,i)=>close(n,(p[i]-50)/100));
  }
}
const keys=new Set();
for(const file of process.argv.slice(2)){
  const m=decode(JSON.parse(readFileSync(file)));
  const key=orientationKey(m);
  assert.ok(!keys.has(key));keys.add(key);
  const t=file.endsWith("lcw-6.json")?1628977:m.start+32000;
  const state=atTime(m,t),c={...sigma,flip:true};
  if(t===1628977){
    assert.equal(m.names[state.carrier],"yLuxe");
    const p=state.players[state.carrier];
    const [x,y]=project(p.x,p.y,c);
    assert.ok(Math.abs(x-5)<1&&Math.abs(y-34)<1);
  }
  for(const isVerticalCourt of modes){
    const board={isVerticalCourt,markers:m.names.map(label=>({label}))};
    const s=toStrategy(m,board,t,t+1000,c);
    const frame=sampleFrame(s,0);
    assert.deepEqual(s.board.fieldPoints,replayGoals(c,isVerticalCourt));
    state.players.forEach((p,i)=>{
      if(!p)return;
      assert.deepEqual(frame.points[i],project(p.x,p.y,c,isVerticalCourt).map(n=>Math.max(0,Math.min(100,n))));
      if(i===state.carrier)assert.deepEqual(frame.ball,frame.points[i]);
      if(p.yaw!=null)close(Math.cos(frame.aims[i]),aimVector(p.yaw,c,isVerticalCourt)[0]);
    });
    assert.deepEqual(atTime(m,t),state);
  }
  console.log(file,m.count,"total samples, conversion checked at",t);
}
console.log("Orientation checks passed");
