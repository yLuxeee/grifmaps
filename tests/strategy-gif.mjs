import assert from "node:assert/strict";
import { mkdir,readFile,rm,copyFile } from "node:fs/promises";
import path from "node:path";
import {gifFrames} from "../public/strategy-gif-timing.mjs";

function inspect(bytes) {
  assert.equal(bytes.toString("ascii",0,6),"GIF89a");
  const width=bytes.readUInt16LE(6),height=bytes.readUInt16LE(8);
  let offset=13,totalDelay=0,pages=0,partial=false,loop=false;
  const tableSize = flags => flags & 128 ? 3*(2<< (flags&7)) : 0;
  const skipBlocks = () => { while(bytes[offset]) offset+=bytes[offset]+1;offset++; };
  offset+=tableSize(bytes[10]);
  while (offset<bytes.length) {
    const tag=bytes[offset++];
    if (tag===0x3b) { assert.equal(offset,bytes.length);return {width,height,totalDelay,pages,partial,loop}; }
    if (tag===0x21) {
      const type=bytes[offset++];
      if (type===0xf9) totalDelay+=10*bytes.readUInt16LE(offset+2);
      if (type===0xff && bytes.toString("ascii",offset+1,offset+12)==="NETSCAPE2.0") loop=true;
      skipBlocks();
    } else if (tag===0x2c) {
      const x=bytes.readUInt16LE(offset),y=bytes.readUInt16LE(offset+2);
      const w=bytes.readUInt16LE(offset+4),h=bytes.readUInt16LE(offset+6);
      assert.ok(x+w<=width && y+h<=height);
      partial ||= w!==width || h!==height;
      pages++;
      offset+=10+tableSize(bytes[offset+8]);
      skipBlocks();
    } else throw new Error("Unexpected GIF tag "+tag);
  }
  throw new Error("Missing GIF trailer");
}

export async function checkStrategyGif({evaluate,waitFor,send,action,change,key,profile}) {
  for (const fps of [10,15,20,30]) {
    assert.equal(gifFrames(0,3600,fps).reduce((sum,frame)=>sum+frame.delay,0),6000);
    assert.equal(gifFrames(7,367,fps).at(-1).frame,367);
  }
  const downloads=path.join(profile,"gif-downloads");
  await mkdir(downloads);
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloads},undefined);
  const set = (id,value) => evaluate(`(()=>{const input=document.getElementById(${JSON.stringify("gif"+id)});if(input.type==="checkbox") input.checked=${JSON.stringify(value)};else input.value=${JSON.stringify(value)};input.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  const click = id => evaluate(`document.getElementById("gif${id}").click()`);
  const currentFrame=()=>evaluate('Number(document.getElementById("strategyFrame").value)');
  const pulse=()=>evaluate('document.querySelector("#strategyEditor iframe").contentWindow.strategyBoard.markers[0].dataset.strategyPulse');
  await change("Name","Grifmaps Bait and Refrag");
  await change("Frame",12);
  await evaluate(`document.querySelector('#strategyEditor [data-player="0"]').click()`);
  await key("t");
  assert.equal(await pulse(),"Thrust");
  await key("t");
  assert.equal(await pulse(),"");
  await action("undo");
  await waitFor('document.querySelector("#strategyEditor iframe").contentWindow.strategyBoard.markers[0].dataset.strategyPulse==="Thrust"');
  await evaluate(`[...document.querySelectorAll(".strategy-event-list button")].find(el=>el.textContent.includes("Thrust")).click()`);
  await key("Delete");
  assert.equal(await pulse(),"");
  await action("undo");
  await change("Frame",11);
  assert.equal(await pulse(),"");
  await change("Frame",12);
  assert.equal(await pulse(),"Thrust");
  await evaluate('document.getElementById("strategyName").focus()');
  await key("t");
  await evaluate('document.getElementById("strategyName").blur()');
  assert.equal(await pulse(),"Thrust");
  await change("Name","Grifmaps Bait and Refrag");
  await action("save");
  const storage = await evaluate('localStorage.getItem("grifmaps.playbook.v1")');
  await action("gifSettings");
  assert.equal(await evaluate('document.getElementById("gifResolution").value'),"720");
  assert.equal(await evaluate('document.getElementById("gifRate").value'),"15");

  async function exportFile(name,expected,artifact) {
    const file=path.join(downloads,name+".gif");
    await rm(file,{force:true});
    const before = await currentFrame();
    const start=performance.now();
    await click("Download");
    let bytes;
    const deadline=Date.now()+115000;
    while (Date.now()<deadline) {
      const message=await evaluate('document.getElementById("gifStatus").textContent');
      if (/could not|exceeds|invalid/i.test(message)) throw new Error(message);
      try {
        bytes=await readFile(file);
        if (bytes.at(-1)===0x3b) break;
      } catch {}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    assert.ok(bytes,"GIF download did not finish");
    const result=inspect(bytes);
    assert.equal(result.totalDelay,expected.ms);
    assert.equal(result.loop,expected.loop);
    assert.equal(Math.min(result.width,result.height),expected.res);
    assert.equal(await currentFrame(),before);
    if (expected.partial) assert.ok(result.partial);
    if (artifact) {
      console.log(JSON.stringify({name,...result,bytes:bytes.length,wallMs:Math.round(performance.now()-start)}));
      await copyFile(file,path.join(process.env.STRATEGY_GIF_DIR,name+".gif"));
    }
  }

  await exportFile("Grifmaps Bait and Refrag",{ms:5000,loop:true,res:720,partial:true},true);
  assert.equal(await evaluate('localStorage.getItem("grifmaps.playbook.v1")'),storage);
  await click("Download");
  await click("Cancel");
  assert.match(await evaluate('document.getElementById("gifStatus").textContent'),/canceled/);
  await set("Resolution","480");
  await set("Range","custom");
  await set("Start","0");
  await set("End","12");
  await set("Loop",false);
  for (let i=0;i<2;i++) {
    for (const arena of ["grid","football","basketball","chalk","soccer","ice","infinite-sigma","sigma-orthographic"]) {
      await change("Arena",arena);
      await set("Rate",String(i ? 30 : 10));
      await exportFile("Grifmaps Bait and Refrag",{ms:200,loop:false,res:480},false);
    }
    await action("orient");
  }
  await set("Resolution","1080");
  await exportFile("Grifmaps Bait and Refrag",{ms:200,loop:false,res:1080},false);
  await set("Resolution","480");
  await action("orient");
  await change("Name","Grifmaps Vertical Strategy");
  for (const [type,frame,player] of [["Ball pickup",15,0],["Ball drop",60,0],["Death",100,1],
    ["Respawn",130,1],["Score",190,1],["Custom event",250,1]]) {
    await change("EventType",type);
    await change("EventFrame",frame);
    await change("EventPlayer",player);
    await change("EventLabel",type==="Custom event" ? "Reset for the next push" : "");
    await action("addEvent");
  }
  await action("draw");
  await evaluate(`(()=>{
    const court=document.querySelector("#strategyEditor iframe").contentWindow;
    const rect=court.strategyBoard.field.getBoundingClientRect();
    const point=(x,y)=>({clientX:rect.left+rect.width*x,clientY:rect.top+rect.height*y,preventDefault(){}});
    court.colorPicker.value="#ff30ce";
    court.startDrawing(point(.15,.2));court.draw(point(.85,.2));court.stopDrawing();
  })()`);
  await action("move");
  await set("Range","all");
  await set("Rate","20");
  await set("Names",false);
  await set("Paths",true);
  await set("Watermark",true);
  await exportFile("Grifmaps Vertical Strategy",{ms:5000,loop:false,res:480,partial:true},true);

  await change("Name","Grifmaps 60 Second Strategy");
  await change("Duration",60);
  await evaluate(`document.querySelector('#strategyEditor [data-key-player="0"][data-key-frame="135"]').click()`);
  await change("Frame",3600);
  await action("shiftKeys");
  await waitFor(`!!document.querySelector('#strategyEditor [data-key-player="0"][data-key-frame="3600"]')`);
  await set("Rate","15");
  await set("Names",true);
  await set("Loop",true);
  await exportFile("Grifmaps 60 Second Strategy",{ms:60000,loop:true,res:480,partial:true},true);
  assert.equal(await evaluate('localStorage.getItem("grifmaps.playbook.v1")'),storage);
  await evaluate('window.confirm=()=>true');
  console.log("Passed keyboard thrust and Delete, cancellation, repeated downloads, range and duration, loop settings, all arenas and orientations, and unchanged storage.");
}
