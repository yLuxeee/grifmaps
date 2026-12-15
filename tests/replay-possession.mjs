import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {atTime,decode,filmData,gamesFromSeries,numberFor,hasGrifballLoadouts} from "../public/replay-model.mjs";

// Opt-in integration test. Pass series.json, three source games, a decoded
// Theater film, then any additional complete AGLA recordings with rosters.
const read=file=>JSON.parse(readFileSync(file,"utf8"));
const [series,...files]=process.argv.slice(2);
const games=gamesFromSeries(read(series));
for(const [i,file] of files.entries()){
  const raw=read(file);
  const data=raw.players?filmData(raw):i<3?{...games.find(g=>g.number===13+i),...raw}:raw;
  const m=decode(data);
  assert.ok(m.possessionKnown);
  assert.equal(m.carries.length,data.carries.length);
  for(const c of data.carries){
    const who=data.roster.find(p=>p.id===c.playerId);
    const player=atTime(m,c.start).carrier;
    assert.equal(m.names[player],who.name);
    assert.equal(numberFor(player)<=4,who.team===1);
    assert.equal(atTime(m,c.end-1).carrier,player);
    const next=data.carries.find(n=>n.start===c.end);
    assert.equal(atTime(m,c.end).carrier,next?m.names.indexOf(data.roster.find(p=>p.id===next.playerId).name):-1);
  }
  assert.equal(decode({...data,carries:undefined}).possessionKnown,false);
  if(raw.players){
    assert.equal(hasGrifballLoadouts(raw,data),true);
    assert.equal(hasGrifballLoadouts(raw,{...data,carries:[]}),false);
    assert.equal(hasGrifballLoadouts({...raw,player_states:{}},data),false);
    assert.equal(m.carries.length,53);
    assert.equal(m.names[atTime(m,32000).carrier],"Hells Angel cx");
    assert.equal(m.carries.filter(c=>m.events.some(e=>e.kind==="Kill"&&e.ms===c.end&&e.player===c.player)).length,15);
  }
  console.log(file,m.carries.length,"verified intervals");
}
