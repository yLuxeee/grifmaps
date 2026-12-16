import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';

// Use an installed Chromium browser and its local debugging socket. No server or packages required.
const executable = process.env.CHROME_BIN || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const profile = await mkdtemp(path.join(tmpdir(), 'grifmaps-test-'));
const launchBrowser = () => spawn(executable, ['--headless=new', '--disable-gpu', '--disable-background-networking',
  '--disable-extensions', '--no-first-run', '--disable-sync', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
  '--user-data-dir=' + profile, 'about:blank'], { stdio: ['ignore','ignore','inherit'] });
let browser = launchBrowser();
let closed = once(browser, 'exit');
const pending = new Map();
let serial = 0, sessionId;
const errors = [];
let socket;
async function connect() {
  for (let attempt=0; attempt<120; attempt++) {
    let endpoint;
    try { endpoint = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8'); }
    catch { await new Promise(r=>setTimeout(r,100)); continue; }
    const [port, route] = endpoint.trim().split(/\r?\n/);
    socket = new WebSocket('ws://127.0.0.1:' + port + route);
    await once(socket, 'open');
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      pending.get(message.id)?.(message);
      pending.delete(message.id);
      if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description);
    });
    return;
  }
  throw new Error('Browser did not expose its local test endpoint');
}
async function send(method, params = {}, session = sessionId) {
  const id = ++serial;
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out: ' + method)), process.env.BINARY_FILM?120000:12000);
    pending.set(id, msg => {
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    });
  });
  socket.send(JSON.stringify({id, method, params, sessionId:session}));
  return result;
}
async function evaluate(expression) {
  const reply = await send('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true});
  assert.ok(!reply.exceptionDetails, reply.exceptionDetails?.exception?.description);
  return reply.result.value;
}
function mouse(type, x, y, button='none', buttons=0) {
  return send('Input.dispatchMouseEvent',{type,x,y,button,buttons,clickCount:type==='mouseMoved'?0:1});
}
async function center(i) {
  return evaluate('(()=>{const r=markers['+i+'].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()');
}
async function click(i, button='left') {
  const [x,y] = await center(i);
  await mouse('mousePressed',x,y,button,button==='middle'?4:1);
  await mouse('mouseReleased',x,y,button);
}
async function key(key, modifiers=0) {
  await send('Input.dispatchKeyEvent',{type:'keyDown',key,modifiers});
  await send('Input.dispatchKeyEvent',{type:'keyUp',key,modifiers});
}
async function openBoard() {
  sessionId = undefined;
  await connect();
  const {targetInfos} = await send('Target.getTargets');
  ({sessionId} = await send('Target.attachToTarget',{targetId:targetInfos.find(t=>t.type==='page').targetId,flatten:true}));
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1360,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:process.env.BOARD_TEST_URL || new URL('../index.html', import.meta.url).href});
  for (let i=0;i<100 && !(await evaluate('document.readyState==="complete" && !!document.querySelector("#themeGrid button")'));i++)
    await new Promise(r=>setTimeout(r,50));
}
  async function reload() {
    await evaluate('window.beforeReload=true');
    await send('Page.reload');
    for(let i=0;i<150;i++){
      if(await evaluate('!window.beforeReload && typeof sessionReady!=="undefined" && sessionReady')) return;
      await new Promise(r=>setTimeout(r,30));
    }
    throw new Error('Session did not finish restoring');
  }
try {
  await openBoard();
  if (process.env.CHECK_HALO_SESSION) {
    const {checkSession}=await import("./halo-session.mjs");
    await checkSession({send,evaluate});
  } else if (process.env.BINARY_FILM) {
    const {verifyFilm}=await import("./wasm.mjs");
    await verifyFilm({evaluate,send});
  } else if (process.env.REPLAY_OUTPUT) {
    const {replayCheck}=await import("./replay-browser.mjs");
    await replayCheck({evaluate,send,errors});
  } else {
  assert.equal(await evaluate('markers.length'),8);
  for (let i=0;i<8;i++) {
    const original = await evaluate('getMarkerState(markers['+i+'])');
    assert.equal(original.thrust,true);
    await click(i);
    await key('t');
    await click(i,'middle');
    const state = await evaluate('getMarkerState(markers['+i+'])');
    assert.deepEqual(state,{...original,thrust:false,highlight:true});
    assert.equal(await evaluate('getComputedStyle(markers['+i+'].querySelector(".bolt")).display'),'none');
    await click(i,'middle');
    await evaluate('thrustControl.click()');
    assert.deepEqual(await evaluate('getMarkerState(markers['+i+'])'),original);
    assert.equal(await evaluate('markers.filter(m=>m.dataset.thrust==="true").length'),8);
  }
  async function doubleClickPlayer(index) {
    const [x,y] = await center(index);
    for (const clickCount of [1,2]) {
      for (const type of ['mousePressed','mouseReleased']) {
        await send('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons:type==='mousePressed'?1:0,clickCount});
      }
    }
    assert.equal(await evaluate('renameDialog.open && document.activeElement === nameField'),true);
  }
  for (let i=0;i<8;i++) {
    for (const role of ['Tank','Runner']) {
      const state = await evaluate('getMarkerState(markers['+i+'])');
      const name = role+' '+(i+1);
      await doubleClickPlayer(i);
      await send('Input.insertText',{text:name});
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      assert.equal(await evaluate('renameDialog.open'),false);
      await doubleClickPlayer(i);
      await send('Input.insertText',{text:'Discard me'});
      await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      assert.equal(await evaluate('renameDialog.open'),false);
      assert.deepEqual(await evaluate('getMarkerState(markers['+i+'])'),{...state,label:name});
      await click(i,'middle');
    }
  }
  async function checkSigma() {
    const result = await evaluate(`(async () => {
      backgroundSelect.value = "infinite-sigma";
      backgroundSelect.dispatchEvent(new Event("change"));
      await sigmaArt.decode();
      const matrix = new DOMMatrix(getComputedStyle(sigmaArt).transform);
      const rect = field.getBoundingClientRect();
      if (!isVerticalCourt) {
        for (const y of [0,sigmaArt.naturalHeight]) {
          const edge = new DOMPoint(942,y).matrixTransform(matrix);
          if (edge.y < -1 || edge.y > field.clientHeight+1) throw new Error("Stadium edge clipped at "+innerWidth);
        }
      }
      const plates = [[299,494],[1584,492]];
      const offsets = plates.map(([x,y],i) => {
        const p = new DOMPoint(x,y).matrixTransform(matrix);
        const goal = goalTargets[i ? "blue" : "red"].getBoundingClientRect();
        return Math.hypot(rect.left + field.clientLeft + p.x - goal.left - goal.width/2,
                          rect.top + field.clientTop + p.y - goal.top - goal.height/2);
      });
      // Compare a clear patch of the exported stadium against the same source pixels,
      // independently mapping them from the two gameplay goal centers.
      const snapshot = await renderSnapshot();
      const encoded = snapshot.toDataURL("image/png");
      const png = new Image();
      png.src = encoded;
      await png.decode();
      const reference = document.createElement("canvas");
      reference.width = sigmaArt.naturalWidth;
      reference.height = sigmaArt.naturalHeight;
      const ctx = reference.getContext("2d");
      ctx.drawImage(sigmaArt,0,0);
      const srcX = 1171, srcY = 557;
      const source = ctx.getImageData(srcX,srcY,1,1).data;
      const [red,blue] = [goalTargets.red,goalTargets.blue].map(el => ({
        x:Number(el.dataset.x)*snapshot.width/100, y:Number(el.dataset.y)*snapshot.height/100
      }));
      const scale = Math.hypot(blue.x-red.x,blue.y-red.y)/Math.hypot(1285,-2);
      const theta = Math.atan2(blue.y-red.y,blue.x-red.x)-Math.atan2(-2,1285);
      const u=(srcX-299)*scale,v=(srcY-494)*scale;
      const x=Math.round(red.x+u*Math.cos(theta)-v*Math.sin(theta));
      const y=Math.round(red.y+u*Math.sin(theta)+v*Math.cos(theta));
      const output=snapshot.getContext("2d").getImageData(x,y,1,1).data;
      return {offsets, png:png.width===snapshot.width, error:Math.max(...[0,1,2].map(i=>Math.abs(output[i]-source[i])))};
    })()`);
    assert.ok(result.offsets.every(d=>d<1),JSON.stringify(result));
    assert.ok(result.png && result.error<12,JSON.stringify(result));
  }
  await checkSigma();
  await evaluate('backgroundSelect.value="grid";applyBackgroundPreset("grid")');
  await click(0,'middle');
  const themes = await evaluate('themeOptions.map(t=>t.value)');
  assert.equal(new Set(themes).size,44);
  assert.ok(themes.includes('christmas') && themes.includes('like-clockwork'));
  assert.equal(themes.length,44);
  for (const retired of ['iceberg','creamsicle','war','pink-lemonade']) assert.ok(!themes.includes(retired));
  for (const theme of themes) {
    await evaluate('themeGrid.querySelector(\'[data-theme="'+theme+'"]\').click()');
    assert.equal(await evaluate('document.body.dataset.theme'),theme);
    assert.ok(await evaluate('(()=>{const b=markers[0].querySelector(".bolt");return b.offsetWidth>=20 && getComputedStyle(b).backgroundColor==="rgb(255, 220, 71)" && b.querySelector("svg").getBoundingClientRect().width>=14})()'));
    assert.equal(await evaluate('getComputedStyle(markers[0].querySelector(".bolt")).display'),'flex');
    assert.equal(await evaluate('getComputedStyle(markers[0].querySelector(".piece")).transform !== "none"'),true);
  }
  const rosterPresets = [
    ['silent-theory', ['Ace','Viper','Chem','Fancy']],
    ['its-raw', ['Shrek','KD','Deek','Cos']],
    ['menz-fan-club', ['Angel','Reign','Scullen','Novice']],
  ];
  const boardPlayers = () => evaluate('markers.map(getMarkerState)');
  const loadPosition = index => evaluate('savedList.children['+index+'].firstElementChild.click()');
  const pressRoster = key => evaluate('document.querySelector("[data-red-roster="+'+JSON.stringify(key)+'+"]").click()');
  await evaluate('setTheme("light");selectPlayer(markers[1]);thrustControl.click();savePositionButton.click()');
  const originalPlayers = await boardPlayers();
  const coordinates = originalPlayers.map(({x,y}) => ({x,y}));
  assert.deepEqual(await evaluate('savedPositions[0].markers'),coordinates);

  await evaluate('positionMarker(markers[0],54,59)');
  const rosterStartingPlayers = await boardPlayers();
  const originalStorage = await evaluate('localStorage.getItem(formationKey)');
  for (const [key,names] of rosterPresets) {
    await pressRoster(key);
    const expected = rosterStartingPlayers.map((player,i) => i<4 ? {...player,label:names[i]} : player);
    assert.deepEqual(await boardPlayers(),expected);
    assert.equal(await evaluate('localStorage.getItem(formationKey)'),originalStorage);
  }
  for (const [index,name] of [[0,'Captain'],[4,'Blue Captain']]) {
    await doubleClickPlayer(index);
    await send('Input.insertText',{text:name});
    await send('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13,text:'\r'});
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  }
  const currentPlayers = await boardPlayers();
  assert.equal(currentPlayers[0].label,'Captain');
  assert.equal(currentPlayers[4].label,'Blue Captain');
  await loadPosition(0);
  assert.deepEqual(await boardPlayers(),currentPlayers.map((player,i) => ({...player,...coordinates[i]})));

  // Load a saved entry from the previous format after a reload.
  const legacy = {
    name:'Legacy', vertical:false,
    markers:originalPlayers.map((player,i) => ({...player,x:i===0 ? 33 : player.x,y:i===0 ? 40 : player.y,label:'Old '+i,thrust:true}))
  };
  await evaluate('localStorage.setItem(formationKey,JSON.stringify([...savedPositions,'+JSON.stringify(legacy)+']))');
  await reload();
  await loadPosition(1);
  assert.equal(await evaluate('markers[0].dataset.x'),'33.00');
  assert.deepEqual((await boardPlayers()).map(({x,y,...player})=>player),currentPlayers.map(({x,y,...player})=>player));
  await key('z',2);
  assert.equal(await evaluate('markers[0].dataset.x'),coordinates[0].x.toFixed(2));
  await key('z',10);
  assert.equal(await evaluate('markers[0].dataset.x'),'33.00');
  await key('z',2); await key('y',2);
  assert.equal(await evaluate('markers[0].dataset.x'),'33.00');
  await evaluate('saveNameInput.value="Delete me";savePositionButton.click();positionMarker(markers[0],40,40)');
  const beforeDelete = await boardPlayers();
  await send('Page.enable');
  for (const accept of [false,true]) {
    const dialog = new Promise(resolve => {
      const onDialog = event => {
        if (JSON.parse(event.data).method !== 'Page.javascriptDialogOpening') return;
        socket.removeEventListener('message',onDialog);
        resolve();
      };
      socket.addEventListener('message',onDialog);
    });
    const clickDelete = evaluate('savedList.children[2].querySelector(".delete-position").click()');
    await Promise.race([dialog,clickDelete.then(() => { throw new Error('Delete did not prompt for confirmation'); })]);
    await send('Page.handleJavaScriptDialog',{accept});
    await clickDelete;
    assert.deepEqual(await boardPlayers(),beforeDelete);
    assert.equal(await evaluate('savedList.children.length'),accept ? 2 : 3);
  }
  await evaluate('themeGrid.querySelector(".theme-grid button[data-theme=christmas]").click()');
  assert.equal(await evaluate('getComputedStyle(backgroundSelect).colorScheme'),'dark');
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".saved-panel")).backgroundColor'),'rgb(16, 44, 34)');
  assert.deepEqual((await boardPlayers()).map(player=>player.color),originalPlayers.map(player=>player.color));
  await reload();
  assert.equal(await evaluate('document.body.dataset.theme'),'christmas');
  assert.deepEqual(await evaluate('savedPositions.map(p=>p.name)'),['Position 1','Legacy']);
  assert.deepEqual(await boardPlayers(),beforeDelete);
  const [x,y]=await center(0);
  await mouse('mousePressed',x,y,'left',1); await mouse('mouseMoved',x+30,y+30,'left',1); await mouse('mouseReleased',x+30,y+30,'left');
  assert.notEqual(await evaluate('markers[0].dataset.x'),'33.00');
  const [a,b]=await center(0);
  await mouse('mousePressed',a+10,b,'right',2); await mouse('mouseMoved',a,b+12,'right',2); await mouse('mouseReleased',a,b+12,'right');
  assert.notEqual(await evaluate('markers[0].dataset.rotation'),'0');
  await key('d');
  const blank = await evaluate('canvas.toDataURL()');
  await mouse('mousePressed',a,b,'left',1);await mouse('mouseMoved',a+45,b+30,'left',1);await mouse('mouseReleased',a+45,b+30,'left');
  assert.notEqual(await evaluate('canvas.toDataURL()'),blank);
  const drawing = await evaluate('canvas.toDataURL()');
  await key('c'); assert.equal(await evaluate('canvas.toDataURL()'),blank);
  await key('z',2); assert.equal(await evaluate('canvas.toDataURL()'),drawing);
  await key('y',2); assert.equal(await evaluate('canvas.toDataURL()'),blank);
  await click(0,'middle'); assert.equal(await evaluate('canvas.toDataURL()'),blank);
  await key('a');
  await mouse('mousePressed',a,b,'left',1);await mouse('mouseMoved',a+60,b+45,'left',1);await mouse('mouseReleased',a+60,b+45,'left');
  assert.equal(await evaluate('markerPlayArrows.size'),1);
  await key('m'); assert.equal(await evaluate('mode'),'move');
  assert.equal(await evaluate('document.querySelectorAll("#togglePieceShape,#spawnToggle,#arrowSpeed,.spawn-point").length'),0);
  assert.ok(await evaluate('renderSnapshot().then(c=>c.toDataURL().length>1000)'));
  await evaluate('saveNameInput.focus()');await key('t');
  assert.equal(await evaluate('markers[0].dataset.thrust'),'true');
  await evaluate('saveNameInput.blur();document.querySelector("#shortcuts").open=true');
  assert.equal(await evaluate('reference.querySelectorAll("kbd").length'),13);
  await evaluate('document.querySelector("#shortcuts").open=false');
  if (process.env.BOARD_SCREENSHOT) {
    const {data} = await send('Page.captureScreenshot');
    await writeFile(process.env.BOARD_SCREENSHOT, Buffer.from(data,'base64'));
  }
  for (const width of [390,768,1024,1440]) {
    await send('Emulation.setDeviceMetricsOverride',{width,height:800,deviceScaleFactor:1,mobile:false});
    await checkSigma();
    await evaluate('toggleCourtOrientationButton.click()');
    await checkSigma();
    await evaluate('toggleCourtOrientationButton.click()');
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'),'overflow at '+width);
    assert.ok(await evaluate(`[...document.querySelectorAll(".roster-presets,.saved-position")].every(group=> {
      const bounds=group.getBoundingClientRect();
      return [...group.children].every(button=>{
        const rect=button.getBoundingClientRect();
        return rect.width>0 && rect.left>=bounds.left-1 && rect.right<=bounds.right+1;
      });
    })`),'roster or saved position controls overflow at '+width);
  }
  await evaluate('runPlayArrowsButton.click()');
  assert.equal(await evaluate('isRunningPlayArrows'),true);
  for (let i=0;i<150 && await evaluate('isRunningPlayArrows');i++) await new Promise(r=>setTimeout(r,50));
  assert.equal(await evaluate('isRunningPlayArrows'),false);
  await evaluate('toggleCourtOrientationButton.click()');
  assert.equal(await evaluate('field.classList.contains("vertical-court")'),true);
  await evaluate('toggleCourtOrientationButton.click()');
  await reload();
  assert.deepEqual(await evaluate('savedPositions[0].markers'),coordinates);
  const beforeReloadingPosition = await boardPlayers();
  await loadPosition(0);
  assert.deepEqual(await boardPlayers(),beforeReloadingPosition.map((player,i) => ({...player,...coordinates[i]})));
  assert.deepEqual((await boardPlayers()).map(player=>player.label),currentPlayers.map(player=>player.label));
  await evaluate('resetDotsButton.click()');
  assert.equal(await evaluate('markers.every(m=>m.dataset.thrust==="true")'),true);
  await key('z',2);
  assert.equal(await evaluate('markers[1].dataset.thrust'),'false');
  await evaluate('backgroundSelect.value="infinite-sigma";applyBackgroundPreset("infinite-sigma");setTheme("dark")');
  await checkSigma();
  if (process.env.SIGMA_PREVIEW) {
    const clip = await evaluate('(()=>{const {x,y,width,height}=field.getBoundingClientRect();return {x:x+scrollX,y:y+scrollY,width,height,scale:1}})()');
    const {data}=await send('Page.captureScreenshot',{clip});
    await writeFile(process.env.SIGMA_PREVIEW,Buffer.from(data,'base64'));
  }
  // Exercise the automatic session independently of the named formations.
  const named = await evaluate('localStorage.getItem(formationKey)');
  await evaluate('setTheme("vaporwave");handleDotSizeChange(dotSizeControl.value=60);colorPicker.value="#123456";brushSizeControl.value=13; selectPlayer(markers[1]);thrustControl.click();toggleCourtOrientationButton.click()');
  await key('m');
  await evaluate('markers[1].scrollIntoView({block:"center"})');
  const [dx,dy] = await center(1);
  await mouse('mousePressed',dx,dy,'left',1);await mouse('mouseMoved',dx-16,dy+24,'left',1);await mouse('mouseReleased',dx-16,dy+24,'left');
  await key('a');
  const [ax,ay]=await center(1);
  await mouse('mousePressed',ax,ay,'left',1);await mouse('mouseMoved',ax+30,ay+23,'left',1);await mouse('mouseReleased',ax+30,ay+23,'left');
  await key('d');
  await mouse('mousePressed',ax,ay,'left',1);await mouse('mouseMoved',ax+36,ay+18,'left',1);await mouse('mouseReleased',ax+36,ay+18,'left');
  const snapshot = () => evaluate(`(()=>{const {drawing,...board}=getCurrentState();return {board, drawing: drawing?.toDataURL(), theme:document.body.dataset.theme, arena:backgroundSelect.value, mode, selected:markers.indexOf(selectedPlayer),brush:colorPicker.value,size:dotSizeControl.value,weight:brushSizeControl.value}})()`);
  const expected = await snapshot();
  assert.ok(expected.drawing && expected.board.playArrows.length);
  await reload();
  assert.deepEqual(await snapshot(),expected);
  assert.equal(await evaluate('localStorage.getItem(formationKey)'),named);
  // Shut down the process, then open the same board with the same browser profile.
  await key('t');
  const lastEdit = await snapshot();
  assert.notEqual(lastEdit.board.markers[1].thrust,expected.board.markers[1].thrust);
  await send('Browser.close');
  await closed;
  await rm(path.join(profile,'DevToolsActivePort'),{force:true});
  browser = launchBrowser(); closed = once(browser,'exit');
  await openBoard();
  for(let i=0;i<150 && !await evaluate('sessionReady');i++) await new Promise(r=>setTimeout(r,30));
  assert.deepEqual(await snapshot(),lastEdit);
  assert.deepEqual(await evaluate('savedPositions.map(p=>p.name)'),['Position 1','Legacy']);
  await evaluate('resetDotsButton.click()');
  await reload();
  assert.equal(await evaluate('markers.every(m=>m.dataset.thrust==="true") && markerPlayArrows.size===0'),true);
  await evaluate('window.confirm=()=>true; document.getElementById("resetSession").click()');
  for(let i=0;i<150 && !await evaluate('typeof sessionReady!=="undefined" && sessionReady && mode==="move" && backgroundSelect.value==="grid"');i++) await new Promise(r=>setTimeout(r,30));
  assert.equal(await evaluate('localStorage.getItem(sessionKey)'),null);
  assert.equal(await evaluate('localStorage.getItem(formationKey)'),named);
  for(const invalid of ['{bad json',JSON.stringify({version:999,board:{}})]){
    await evaluate('localStorage.setItem(sessionKey,'+JSON.stringify(invalid)+')');
    await reload();
    assert.equal(await evaluate('markers.length===8 && mode==="move" && getCanvasSnapshot()===null'),true);
  }
  assert.equal(await evaluate(`(async()=> {
    for (const vertical of [false,true]) {
      applyCourtOrientation(vertical);
      for (const {value} of backgroundSelect.options) {
        backgroundSelect.value = value;
        applyBackgroundPreset(value);
        if (!courtImage.hidden) {
          await courtImage.decode();
          const matrix = new DOMMatrix(getComputedStyle(courtImage).transform);
          if (vertical ? Math.abs(matrix.a)>1e-6 || matrix.b>=0 : matrix.a<=0 || Math.abs(matrix.b)>1e-6) return false;
          const picture=courtImage.getBoundingClientRect(), board=field.getBoundingClientRect();
          if (picture.width>board.width || picture.height>board.height) return false;
        }
        if (!(await renderSnapshot()).width) return false;
      }
    }
    applyCourtOrientation(false);
    return true;
  })()`),true,"Every background should render and export in both orientations");
  if (process.env.CLOCKWORK_SCREENSHOT) {
    await evaluate('(async()=>{window.scrollTo(0,0);setTheme("like-clockwork");const art=new Image();art.src="/like-clockwork.webp";await art.decode();await new Promise(requestAnimationFrame)})()');
    const {data} = await send('Page.captureScreenshot');
    await writeFile(process.env.CLOCKWORK_SCREENSHOT,Buffer.from(data,"base64"));
  }
  if (process.env.BOARD_TEST_URL?.startsWith("http")) {
    const waitFor = async expression => {
      for (let attempt=0;attempt<160;attempt++) {
        if (await evaluate(expression)) return;
        await new Promise(resolve=>setTimeout(resolve,45));
      }
      throw new Error("Strategy editor condition timed out: "+expression);
    };
    const openEditor = async () => {
      await evaluate('document.getElementById("openStrategyEditor").click()');
      await waitFor('!!document.getElementById("strategyFrame")?.max');
    };
    const action = name => evaluate(`document.querySelector('#strategyEditor [data-action="${name}"]').click()`);
    const change = (id,value) => evaluate(`(()=>{const input=document.getElementById(${JSON.stringify("strategy"+id)});input.value=${JSON.stringify(value)};input.dispatchEvent(new Event("change"))})()`);
    const point = i => evaluate(`[...document.querySelector("#strategyEditor iframe").contentWindow.strategyBoard.markers].slice(${i},${i+1}).map(m=>[Number(m.dataset.x),Number(m.dataset.y)])[0]`);
    const parentBefore = await snapshot();
    await openEditor();
    await action("all");
    assert.equal(await evaluate(`document.querySelectorAll('#strategyEditor [data-key-frame="0"]').length`),8);
    const start = await point(4);
    await change("Frame",60);
    const centerInFrame = await evaluate(`(()=>{const f=document.querySelector("#strategyEditor iframe");
      const m=f.contentWindow.strategyBoard.markers[4];m.scrollIntoView({block:"nearest"});
      const a=f.getBoundingClientRect(),b=m.getBoundingClientRect();return [a.x+b.x+b.width/2,a.y+b.y+b.height/2]})()`);
    await mouse("mousePressed",...centerInFrame,"left",1);
    const moved = [centerInFrame[0]+50,centerInFrame[1]+20];
    await mouse("mouseMoved",...moved,"left",1);
    await mouse("mouseReleased",...moved,"left");
    const end = await point(4);
    assert.notDeepEqual(end,start);
    assert.equal(await evaluate(`document.querySelectorAll('#strategyEditor [data-key-frame="60"]').length`),1);
    await change("Frame",30);
    const half = await point(4);
    assert.ok(Math.abs(half[0]-(start[0]+end[0])/2)<.02);
    await change("Time",1);
    assert.deepEqual(await point(4),end);
    await change("Frame",120);
    await action("shiftKeys");
    assert.equal(await evaluate(`document.querySelectorAll('#strategyEditor [data-key-frame="120"]').length`),1);
    await action("deleteKeys");
    await action("undo");
    await waitFor(`!!document.querySelector('#strategyEditor [data-key-frame="120"]')`);
    await change("EventType","Death");
    await change("EventPlayer",4);
    await change("EventFrame",90);
    await action("addEvent");
    await change("Frame",90);
    assert.equal(await evaluate('document.querySelector("#strategyEditor iframe").contentWindow.strategyBoard.markers[4].classList.contains("is-hidden")'),true);
    await change("Frame",89);
    assert.equal(await evaluate('document.querySelector("#strategyEditor iframe").contentWindow.strategyBoard.markers[4].classList.contains("is-hidden")'),false);
    await action("orient");
    await change("Name","Verified play");
    await action("save");
    assert.equal(await evaluate('JSON.parse(localStorage.getItem("grifmaps.playbook.v1"))[0].board.isVerticalCourt'),true);
    await action("close");
    assert.deepEqual(await snapshot(),parentBefore);
    assert.equal(await evaluate('localStorage.getItem(formationKey)'),named);
    await send('Browser.close');await closed;
    await rm(path.join(profile,'DevToolsActivePort'),{force:true});
    browser=launchBrowser();closed=once(browser,'exit');
    await openBoard();
    await openEditor();
    await action("load");
    await waitFor('document.getElementById("strategyName")?.value==="Verified play"');
    await action("restart");
    await waitFor('Number(document.getElementById("strategyFrame").value)>4');
    await action("play");
    await change("Example","Bait & Refrag");
    await action("example");
    await waitFor('document.getElementById("strategyName")?.value==="Bait & Refrag"');
    if (process.env.STRATEGY_SCREENSHOT) {
      await send('Emulation.setDeviceMetricsOverride',{width:1360,height:1050,deviceScaleFactor:1,mobile:false});
      await evaluate('document.getElementById("strategyEditor").scrollTop=0');
      const {data} = await send('Page.captureScreenshot');
      await writeFile(process.env.STRATEGY_SCREENSHOT,Buffer.from(data,"base64"));
    }
    await send('Emulation.setDeviceMetricsOverride',{width:390,height:845,deviceScaleFactor:1,mobile:true});
    await waitFor('document.getElementById("strategyEditor").scrollWidth<=document.getElementById("strategyEditor").clientWidth+1');
    if (process.env.STRATEGY_MOBILE_SCREENSHOT) {
      await evaluate('document.getElementById("strategyEditor").scrollTop=0');
      const {data} = await send('Page.captureScreenshot');
      await writeFile(process.env.STRATEGY_MOBILE_SCREENSHOT,Buffer.from(data,"base64"));
    }
    if (process.env.STRATEGY_GIF_DIR) {
      await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
      const {checkStrategyGif} = await import("./strategy-gif.mjs");
      await checkStrategyGif({evaluate,waitFor,send,action,change,key,profile});
    }
    await action("close");
    console.log("Passed strategy court isolation, eight tracks, drag keyframing, precise interpolation, editing history, event timing, rotation, playbook restart, and mobile layout.");
  }
  assert.deepEqual(errors,[]);
  console.log('Passed: 8 players, '+themes.length+' themes, native input, history, formations, export, responsive layout, session reload, full browser restart and reset.');
  }
} finally {
  socket?.close(); browser.kill(); await closed;
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
