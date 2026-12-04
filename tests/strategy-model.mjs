import assert from "node:assert/strict";
import {makeStrategy,positionAt,setKey,sampleFrame,routeKeys,exampleNames,exampleStrategy} from "../public/strategy-model.mjs";
const board = {markers:Array.from({length:8},(_,i)=>({x:i*10,y:0}))};
const strategy = makeStrategy(board);
for (const [i,track] of strategy.tracks.entries()) {
  setKey(track,{frame:0,x:i*10,y:0,ease:"Linear"});
  setKey(track,{frame:60,x:i*10+10,y:30,ease:"Linear"});
  assert.deepEqual(positionAt(board.markers[i],track,30),[i*10+5,15]);
  track[0].ease="Smooth";
  assert.deepEqual(positionAt(board.markers[i],track,15),[i*10+1.5625,4.6875]);
  track[0].ease="Hold";
  assert.deepEqual(positionAt(board.markers[i],track,59),[i*10,0]);
  assert.deepEqual(positionAt(board.markers[i],track,60),[i*10+10,30]);
}
strategy.events=[{frame:30,player:2,type:"Death"},{frame:60,player:2,type:"Respawn"}];
assert.equal(sampleFrame(strategy,30).hidden[2],true);
assert.equal(sampleFrame(strategy,60).hidden[2],false);
strategy.events=[{frame:30,player:2,type:"Ball pickup"},{frame:60,player:2,type:"Ball drop"},{frame:90,player:2,type:"Score"}];
assert.deepEqual(sampleFrame(strategy,45).ball,[20,0]);
assert.deepEqual(sampleFrame(strategy,75).ball,[30,30]);
assert.equal(sampleFrame(strategy,90).ball,null);
assert.equal(routeKeys([{x:0,y:0},{x:10,y:0},{x:10,y:30}],60,120)[1].frame,75);
assert.equal(exampleNames.length,5);
for (const name of exampleNames) assert.equal(exampleStrategy(board,name).name,name);
console.log("Passed deterministic eight-player sampling, interpolation, event state, route conversion, and examples.");
