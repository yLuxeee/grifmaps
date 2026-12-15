import assert from "node:assert/strict";
import {writeFile, mkdir} from "node:fs/promises";
import path from "node:path";

// Explicit opt-in. This test makes a live read of a saved public LateLeague game.
export async function replayCheck({evaluate,send,errors}) {
  const out=path.resolve(process.env.REPLAY_OUTPUT);
  await mkdir(out,{recursive:true});
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:out},undefined);
  const wait=async expression=>{
    for(let i=0;i<240;i++) {
      if(await evaluate(expression))return;
      await new Promise(r=>setTimeout(r,100));
    }
    throw Error(expression+" "+await evaluate('document.querySelector("#rpStatus")?.textContent+" "+document.querySelector("#gifStatus")?.textContent')+" "+errors);
  };
  const shot=async file=>writeFile(path.join(out,file),Buffer.from((await send("Page.captureScreenshot")).data,"base64"));
  await wait('typeof sessionReady!=="undefined" && sessionReady');
  const original=await evaluate('JSON.stringify(localStorage)');
  await evaluate('openReplay.click()');
  await wait('document.querySelector("#rpExample")');
  const started=Date.now();
  await evaluate('rpLink.value="https://haloquery.com/matches/00c8ea66-ab74-41fa-be58-e7d27bc7a268";rpForm.requestSubmit()');
  await wait('rpStatus.value.includes("ID recognized")');
  await evaluate('rpExample.click()');
  await wait('document.querySelectorAll("#rpRoster button").length===8 && rpClock.value');
  console.log("load",Date.now()-started,await evaluate('[rpStatus.value,rpClock.value,rpEvent.options.length]'));
  assert.match(await evaluate("rpStatus.value"),/47f5557a/);
  await evaluate('rpTime.value=34.2;rpTime.onchange({target:rpTime})');
  assert.match(await evaluate('rpFeed.value'),/Hells Angel cx/);
  await shot("Replay.png");
  const pos=await evaluate('(()=>{const f=strategyEditor.querySelector("iframe"),r=f.getBoundingClientRect(),b=f.contentWindow.strategyBoard.field.getBoundingClientRect();return [r.left+b.left+100,r.top+b.top+150]})()');
  await evaluate('rpDraw.click()');
  for(const [type,offset] of [["mousePressed",0],["mouseMoved",30],["mouseReleased",30]]) {
    await send("Input.dispatchMouseEvent",{type,x:pos[0]+offset,y:pos[1],button:"left",buttons:type==="mouseReleased"?0:1,clickCount:1});
  }
  assert.ok(await evaluate('!!strategyEditor.querySelector("iframe").contentWindow.strategyBoard.snapshot().drawing'));
  await evaluate('rpDraw.click();rpClear.click()');
  await evaluate('rpPNG.click();rpPlay.click()');
  await wait('rpTime.valueAsNumber>34.5');
  await evaluate('rpPlay.click();rpPrev.click();rpNext.click();rpJumps.children[1].click()');
  assert.equal(await evaluate("rpTime.valueAsNumber"),40.35);
  await evaluate('rpHeat.click();rpDistance.click();rpRotate.click()');
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await new Promise(r=>setTimeout(r,400));
  await shot("Replay-mobile.png");
  assert.ok(await evaluate('(()=>{const f=strategyEditor.querySelector("iframe").contentWindow.strategyBoard.field;return Math.abs(f.clientHeight/f.clientWidth-30.172096/22.652999)<.02})()'));
  assert.ok(await evaluate('strategyEditor.scrollWidth<=strategyEditor.clientWidth+1'));
  await send("Emulation.setDeviceMetricsOverride",{width:1360,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate('rpRotate.click();rpHeat.click();rpDistance.click();document.querySelector("[data-action=gifSettings]").click();gifDownload.click()');
  await wait('gifStatus.value.includes("100%")');
  console.log("GIF",await evaluate("gifStatus.value"));
  await evaluate('rpConvert.click()');
  await wait('document.querySelectorAll(".strategy-key").length>50');
  assert.equal(await evaluate('strategyTime.valueAsNumber'),0);
  assert.equal(await evaluate('strategyArena.value'),"sigma-orthographic");
  assert.equal(await evaluate('[...strategyArena.options].some(o=>o.value==="sigma-rectified")'),false);

  assert.equal(await evaluate('JSON.stringify(localStorage)=== '+JSON.stringify(original)),true);
  await evaluate('window.legacyCourt=strategyEditor.querySelector("iframe").contentWindow.strategyBoard.snapshot();window.legacyCourt.arena="sigma-rectified";window.confirm=()=>true;strategyEditor.close()');
  await wait('strategyEditor.children.length===0');
  await evaluate('(async()=>{const {openStrategyEditor}=await import("/strategy-editor.mjs");const {makeStrategy}=await import("/strategy-model.mjs");openStrategyEditor(strategyEditor,legacyCourt,document.body.dataset.theme,makeStrategy(legacyCourt));})()');
  await wait('document.querySelector("#strategyArena")?.value==="sigma-orthographic" && strategyEditor.querySelector("iframe")?.contentWindow.strategyBoard?.snapshot().arena==="sigma-orthographic"');
  assert.equal(await evaluate('JSON.stringify(localStorage)=== '+JSON.stringify(original)),true);
  assert.deepEqual(errors,[]);
  console.log("Verified live AGLA game, carry, playback, jump, orientation, mobile width, exports and conversion without changing storage.");
}
