import assert from "node:assert/strict";
import {replayRounds} from "../public/replay-rounds.mjs";

const game=()=>({
  start:1000,end:40000,events:[],carries:[],
  tracks:Array.from({length:8},(_,i)=>{
    const x=[16304,16340,16382,16418][i%4],y=i<4?17420:15400;
    return [{x,y,ms:1000+i*50,segment:i},{x:16400,y:16400,ms:20000-i*200,segment:i},
      {x,y,ms:28000+i*60,segment:i+8}];
  })
});
const g=game();
assert.deepEqual(replayRounds(g).map(a=>a.ms),[1000,28000]);
for(const change of [
  m=>m.tracks[7].pop(),
  m=>m.tracks[0][2].segment=0,
  m=>m.tracks[1][2].x=16700,
  m=>m.tracks[2][1].ms=27900,
  m=>m.tracks[4][2].ms=35000,
  m=>m.carries.push({start:19000,end:29000}),
  m=>m.lifeBounds=Array(8).fill({death:20000}),
  m=>m.events.push({kind:"Round observed",number:3,ms:28000}),
  m=>m.events.push({kind:"Round end",ms:40000})
]){
  const m=game();change(m);assert.deepEqual(replayRounds(m),[]);
}
g.events=[{kind:"Round observed",ms:27980,number:2}];
assert.equal(replayRounds(g)[1].method,"Detected · scoreboard verified");
g.events.push({kind:"Round start",ms:28100},{kind:"Round start",ms:28101});
assert.deepEqual(replayRounds(g),[{method:"Recorded",ms:28100}]);
console.log("Passed wave, gap, wipe, incomplete roster, possession, objective and event priority checks.");
