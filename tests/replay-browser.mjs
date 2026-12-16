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
  await wait('document.querySelector("#rpLink") && !document.querySelector("#rpExample")');
  const started=Date.now();
  async function checkControls(){
    assert.deepEqual(await evaluate('[...rpRoster.children].map(b=>Number(b.textContent[0]))'),[1,2,3,4,5,6,7,8]);
    assert.deepEqual(await evaluate('[...rpCompare.options].map(o=>Number(o.value))'),[4,5,6,7,0,1,2,3]);
    assert.ok(await evaluate('!document.querySelector("#rpHeat")&&!rpDebug.closest("details").open'));
    await evaluate('rpDebug.closest("details").open=true;rpDebug.click();rpDebug.click();rpDebug.closest("details").open=false;rpRoster.children[0].click()');
    assert.ok(await evaluate('rpFocus.textContent.startsWith("1 · ")'));
    await evaluate('rpRoster.children[4].click()');
  }
  if(process.env.REPLAY_FILE){
    const {root}=await send("DOM.getDocument");
    const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector:"#rpFile"});
    await send("DOM.setFileInputFiles",{nodeId,files:[path.resolve(process.env.REPLAY_FILE)]});
    await wait('document.querySelectorAll("#rpRoster button").length===8 && rpClock.value');
    if(process.env.REPLAY_FILE.endsWith("lcw-6.json")){
      await evaluate('rpTime.value=1628.977;rpTime.onchange({target:rpTime})');
      await shot("Before.png");
      await evaluate("rpFlipV.click()");
      await shot("Corrected.png");
      await send("DOM.setFileInputFiles",{nodeId,files:[path.resolve(process.env.REPLAY_FILE)]});
      await wait('rpTime.valueAsNumber<100 && rpFlipV.checked');
      await evaluate("rpOrientationReset.click()");
    }
    await evaluate('rpFlipV.click();rpRotate.click()');
    assert.ok(await evaluate('rpFlipH.checked&&!rpFlipV.checked'));
    await evaluate('rpHalf.click()');
    assert.ok(await evaluate('!rpFlipH.checked&&rpFlipV.checked'));
    await evaluate('rpRotate.click();rpOrientationReset.click()');
    assert.ok(await evaluate('!rpFlipH.checked&&!rpFlipV.checked'));
    console.log("Local film load",Date.now()-started,await evaluate("rpStatus.value"));
    await checkControls();
    if(process.env.REPLAY_FILE.includes("film-00c8ea66")){
      assert.ok(await evaluate('rpRound.length===8 && !rpLocations.closest("label").hidden'));
      await evaluate('rpLocations.click();rpTime.value=35.7;rpTime.onchange({target:rpTime});rpRound.scrollIntoView({block:"nearest"})');
      await shot("DeathSites.png");
    }
    await evaluate("rpPlay.click()");
    const initial=await evaluate("rpClock.value");
    await wait("rpClock.value!=="+JSON.stringify(initial));
    await evaluate("rpPlay.click();rpTime.value=32;rpTime.onchange({target:rpTime})");
    await new Promise(r=>setTimeout(r,500));
    await shot("Film.png");
    await evaluate('document.querySelector("[data-action=gifSettings]").click();gifDownload.click()');
    await wait('gifStatus.value.includes("100%")');
    console.log("Film GIF",await evaluate("gifStatus.value"));
    await new Promise(r=>setTimeout(r,500));
    assert.equal(await evaluate("JSON.stringify(localStorage)"),original);
    assert.deepEqual(errors,[]);
    return;
  }
  await evaluate('rpLink.value="invalid";rpForm.requestSubmit()');
  await wait('rpStatus.value.includes("Enter a Halo")');
  await evaluate('rpLink.value="https://lateleague.org/agla/match/season10/pro/013";rpForm.requestSubmit()');
  await wait('document.querySelectorAll("#rpRoster button").length===8 && rpClock.value');
  console.log("load",Date.now()-started,await evaluate('[rpStatus.value,rpClock.value,rpEvent.options.length]'));
  await checkControls();
  assert.ok(await evaluate('rpRound.length===7 && rpTicks.children.length===7 && rpLocations.closest("label").hidden'));
  await evaluate("rpNextRound.click()");
  assert.ok(await evaluate("rpRound.selectedIndex===1 && rpTime.valueAsNumber===283.567"));
  await evaluate('rpRound.scrollIntoView({block:"nearest"})');
  await shot("Rounds.png");
  await evaluate("rpBackRound.click()");
  assert.equal(await evaluate("rpRound.selectedIndex"),0);
  await evaluate("rpRound.selectedIndex=4;rpRound.dispatchEvent(new Event('change'))");
  assert.equal(await evaluate("rpTime.valueAsNumber"),560.917);
  assert.match(await evaluate("rpSource.textContent"),/47f5557a/);
  await evaluate('rpTime.value=34.2;rpTime.onchange({target:rpTime})');
  assert.match(await evaluate('rpFeed.value'),/Hells Angel cx/);
  await shot("Replay.png");
  const pos=await evaluate('(()=>{const f=strategyEditor.querySelector("iframe"),r=f.getBoundingClientRect(),b=f.contentWindow.strategyBoard.field.getBoundingClientRect();return [r.left+b.left+100,r.top+b.top+150]})()');
  await evaluate('rpFlipV.click()');
  assert.ok(await evaluate('rpFlipV.checked && Object.keys(localStorage).some(k=>k.startsWith("grifmaps.replay.orientation.")&&localStorage[k]==="2")'));
  await evaluate('rpDraw.click()');
  for(const [type,offset] of [["mousePressed",0],["mouseMoved",30],["mouseReleased",30]]) {
    await send("Input.dispatchMouseEvent",{type,x:pos[0]+offset,y:pos[1],button:"left",buttons:type==="mouseReleased"?0:1,clickCount:1});
  }
  assert.ok(await evaluate('!!strategyEditor.querySelector("iframe").contentWindow.strategyBoard.snapshot().drawing'));
  await evaluate('rpDraw.click();rpClear.click()');
  assert.ok(await evaluate('rpPNG.click();rpRotate.click();rpRotate.disabled && rpRotate.textContent==="Vertical court"'));
  await wait('!rpPNG.disabled && !rpRotate.disabled');
  await evaluate('rpPlay.click()');
  await wait('rpTime.valueAsNumber>34.5');
  await evaluate('rpPlay.click();rpPrev.click();rpNext.click();rpJumps.children[1].click()');
  assert.equal(await evaluate("rpTime.valueAsNumber"),40.35);
  await evaluate('rpDistance.click();rpRotate.click()');
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await new Promise(r=>setTimeout(r,400));
  await shot("Replay-mobile.png");
  assert.ok(await evaluate('(()=>{const f=strategyEditor.querySelector("iframe").contentWindow.strategyBoard.field;return Math.abs(f.clientHeight/f.clientWidth-30.172096/22.652999)<.02})()'));
  assert.ok(await evaluate('strategyEditor.scrollWidth<=strategyEditor.clientWidth+1'));
  await send("Emulation.setDeviceMetricsOverride",{width:1360,height:900,deviceScaleFactor:1,mobile:false});
  await evaluate('rpRotate.click();rpDistance.click();document.querySelector("[data-action=gifSettings]").click();gifDownload.click()');
  await wait('gifStatus.value.includes("100%")');
  console.log("GIF",await evaluate("gifStatus.value"));
  await evaluate('rpOrientationReset.click();rpConvert.click()');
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
