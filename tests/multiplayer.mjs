import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { lobbyHandler } from "../lib/maps/lobby.mjs";

const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
async function until(check, message) {
  for (let i=0;i<100;i++) {
    if (await check()) return;
    await pause(70);
  }
  throw new Error(message);
}
const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema realtime;
  create function auth.uid() returns uuid language sql as
    $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  create table realtime.messages (extension text);
  alter table realtime.messages enable row level security;
  grant usage on schema auth,realtime to authenticated;
  grant select on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql as
    $$ select current_setting('realtime.topic',true) $$;
  create function realtime.send(jsonb,text,text,boolean) returns void language sql as $$ select $$;
`);
await db.exec(await readFile(new URL("../supabase/maps.sql",import.meta.url),"utf8"));
const scalar = async (sql, params) => (await db.query(sql,params)).rows[0]?.result;
const store = {
  allow: (k,s,n) => scalar("select public.maps_allow($1,$2,$3) result",[k,s,n]),
  create: (id,code,topic,state) => scalar("select public.maps_create($1,$2,$3,$4) result",[id,code,topic,JSON.stringify(state)]),
  read: (id,code) => scalar("select public.maps_read($1,$2) result",[id,code]),
  write: (room,{activity,notify,closing}) => scalar("select public.maps_write($1,$2,$3,$4,$5,$6,$7,$8) result",[
    room.id,room.revision,room.code,room.topic,JSON.stringify(room.state),activity,notify,closing,
  ]),
};
// The test seam only substitutes Supabase Auth and its websocket. SQL and the
// HTTP authorization/merge handler are the exact implementation used by Maps.
const testUsers = new Map();
const app = lobbyHandler({
  store, configuration:{},
  identify: async req => testUsers.get(req.headers.get("cookie")),
  clientAddress: req => req.headers.get("cookie") || "unknown",
});
const resources = {
  "/": ["../index.html","text/html; charset=utf-8"],
  "/maps-multiplayer.js":["../public/maps-multiplayer.js","text/javascript"],
  "/like-clockwork.webp":["../public/like-clockwork.webp","image/webp"],
  "/panda.png":["../public/panda.png","image/png"],
  "/GrifballHub.png":["../public/GrifballHub.png","image/png"],
};
const server = createServer(async (req,res) => {
  try {
    if (req.url.startsWith("/api/maps/lobby")) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const response = await app(new Request("http://"+req.headers.host+req.url,{
        method:req.method,headers:req.headers,body:req.method==="POST" ? Buffer.concat(chunks) : undefined,
      }));
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const resource = resources[new URL(req.url,"http://localhost").pathname];
    if (!resource) {res.writeHead(204);res.end();return;}
    res.setHeader("Content-Type",resource[1]);
    if (!req.headers.cookie) {
      const id = randomUUID(), cookie = "test_actor="+id;
      testUsers.set(cookie,id);
      res.setHeader("Set-Cookie",cookie+"; Path=/; HttpOnly");
    }
    res.end(await readFile(new URL(resource[0],import.meta.url)));
  } catch(error) {
    console.error(error);res.writeHead(500);res.end();
  }
});
server.listen(0,"127.0.0.1");
await once(server,"listening");
const site = "http://127.0.0.1:"+server.address().port;
const profile = await mkdtemp(path.join(tmpdir(),"grifmaps-multiplayer-"));
const browser = spawn(process.env.CHROME_BIN || "C:/Program Files/Google/Chrome/Application/chrome.exe",[
  "--headless=new","--disable-extensions","--disable-gpu","--disable-background-networking","--no-first-run","--no-default-browser-check",
  "--remote-debugging-port=0","--user-data-dir="+profile,"about:blank",
],{stdio:["ignore","ignore","inherit"]});
const closed = once(browser,"exit");
let socket, serial = 0;
const waiting = new Map(), errors = [];

async function connect() {
  let port;
  await until(async () => {
    try { port = await readFile(path.join(profile,"DevToolsActivePort"),"utf8");return true; }
    catch { return false; }
  },"Chromium did not start");
  const [number,suffix] = port.trim().split(/\r?\n/);
  socket = new WebSocket("ws://127.0.0.1:"+number+suffix);
  await once(socket,"open");
  socket.addEventListener("message",event=>{
    const message = JSON.parse(event.data);
    waiting.get(message.id)?.(message);
    waiting.delete(message.id);
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  });
}

async function send(method,params={},sessionId) {
  return new Promise((resolve,reject)=>{
    const id = ++serial;
    const timer = setTimeout(()=>reject(new Error("Timed out: "+method)),12000);
    waiting.set(id,msg=>{
      clearTimeout(timer);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    });
    socket.send(JSON.stringify({id,method,params,sessionId}));
  });
}

async function person(url,width=1280) {
  const {browserContextId} = await send("Target.createBrowserContext");
  const {targetId} = await send("Target.createTarget",{url:"about:blank",browserContextId});
  const {sessionId} = await send("Target.attachToTarget",{targetId,flatten:true});
  const call = (method,params) => send(method,params,sessionId);
  await call("Runtime.enable");
  await call("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:false});
  const evaluate = async expression => {
    const {result,exceptionDetails} = await call("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!exceptionDetails,exceptionDetails?.exception?.description);
    return result.value;
  };
  const check = (expression,msg) => until(()=>evaluate(expression),msg || expression);
  const load = async method => {
    if (method === "Page.reload") await evaluate("window.beforeReload=true");
    await call(method,method==="Page.navigate" ? {url} : {});
    await check('!window.beforeReload && typeof getMarkerState === "function" && typeof multiplayer?.canEdit === "function"',"Maps did not initialize");
  };
  await load("Page.navigate");
  const mouse = (type,x,y,buttons=0) => call("Input.dispatchMouseEvent",{type,x,y,buttons,button:type==="mouseMoved" && !buttons?"none":"left",clickCount:1});
  const submit = async (action,name,code) => evaluate(`
    document.getElementById("multiplayer").open=true;
    lobbyName.value=${JSON.stringify(name)};
    if (${Boolean(code)}) lobbyCode.value=${JSON.stringify(code || "")};
    document.querySelector('#lobbyForm button[value=${action}]').click();
  `);
  return {evaluate,check,submit,mouse,call,load};
}

async function dragStart(user,index) {
  const [x,y] = await user.evaluate(`(()=>{const r=markers[${index}].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await user.mouse("mousePressed",x,y,1);
  return [x,y];
}
const value = (user,expression) => user.evaluate(expression);
const credential = user => value(user,'JSON.parse(sessionStorage.getItem("grifmaps.lobby.tab.v1"))');
const raw = async body => fetch(site+"/api/maps/lobby",{
  method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),
});

try {
  await connect();
  const host = await person(site);
  await host.evaluate('markers[0].dataset.label="Personal";positionMarker(markers[0],79,25);saveNameInput.value="Host only";savePositionButton.click();setTheme("christmas")');
  const hostPersonal = await value(host,"localStorage.getItem(formationKey)");
  await host.submit("create","Host");
  await host.check('lobbyStatus.textContent==="Connected"');
  const code = await value(host,"lobbyShareCode.textContent");
  assert.match(code,/^[A-HJ-NP-Z2-9]{6}$/);
  const guest = await person(site);
  await guest.evaluate('saveNameInput.value="Private to guest";savePositionButton.click();setTheme("dark")');
  const guestPersonal = await value(guest,"localStorage.getItem(formationKey)");
  await guest.submit("join","Guest",code);
  await host.evaluate('Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{window.copied=value}}});copyLobbyCode.click()');
  assert.equal(await value(host,"window.copied"),code);
  await host.evaluate("copyLobbyLink.click()");
  const invite = await person(await value(host,"window.copied"),390);
  assert.equal(await value(invite,"lobbyCode.value"),code);
  await invite.submit("join","Mobile");
  const fourth = await person(site);
  await fourth.submit("join","Fourth",code);
  await Promise.all([guest,invite,fourth].map(user=>user.check('lobbyStatus.textContent==="Connected" && markers[0].dataset.label==="Personal"')));
  await host.check('lobbyCount.textContent==="4/4"');
  assert.equal(await value(invite,"document.documentElement.scrollWidth<=innerWidth"),true);
  assert.equal(await value(guest,"document.body.dataset.theme"),"christmas");
  await host.evaluate('setTheme("like-clockwork");dotSizeControl.value=62;dotSizeControl.dispatchEvent(new Event("input",{bubbles:true}));backgroundSelect.value="football";backgroundSelect.dispatchEvent(new Event("change",{bubbles:true}))');
  await Promise.all([host,guest,invite,fourth].map(user=>user.check('document.body.dataset.theme==="like-clockwork" && dotSizeControl.value==="62" && backgroundSelect.value==="football"')));
  assert.equal(await value(guest,'dotSizeControl.disabled && backgroundSelect.disabled && themeToggle.disabled'),true);
  const fifth = await person(site);
  await fifth.submit("join","Fifth",code);
  await fifth.check('lobbyStatus.textContent.includes("full")');
  const hostCredentials = await credential(host), guestCredentials = await credential(guest);
  assert.equal((await raw({action:"sync",...hostCredentials,secret:"A".repeat(43)})).status,403);
  assert.equal((await raw({action:"lock",...guestCredentials,locked:true})).status,403);
  assert.equal((await raw({action:"sync",...guestCredentials,edits:[{key:"m:0:pos",value:[-1,94]}]})).status,400);

  const guestAppearance = await raw({action:"sync",...guestCredentials,court:false,edits:[
    {key:"theme",value:"dark"},{key:"playerSize",value:30},{key:"appearanceArena",value:"ice"},{key:"arena",value:"ice"}]});
  assert.deepEqual((await guestAppearance.json()).results,[]);

  // Put both pointers down, then verify movement reaches other browsers while
  // both drags are still in progress.
  const [hx,hy] = await dragStart(host,0);
  const [gx,gy] = await dragStart(guest,4);
  await Promise.all([host.mouse("mouseMoved",hx-40,hy+20,1),guest.mouse("mouseMoved",gx+35,gy+20,1)]);
  await fourth.check('markers[0].dataset.x!=="79.00" && markers[4].dataset.x!=="18.00"',"Concurrent drags did not reach peer while in progress");
  await Promise.all([host.mouse("mouseReleased",hx-40,hy+20),guest.mouse("mouseReleased",gx+35,gy+20)]);
  await invite.check('lobbyCursors.textContent.includes("Host") && lobbyCursors.textContent.includes("Guest")',"Cursors were not displayed");
  const initialSameMarker = (await store.read(hostCredentials.room,null)).state.board["m:6:pos"];
  const moveSameMarker = (actor,x) => raw({action:"sync",...actor,court:false,edits:[{key:"m:6:pos",value:[x,60]}]});
  const competing = await Promise.all([moveSameMarker(hostCredentials,20),moveSameMarker(guestCredentials,26)]);
  assert.ok(competing.every(response=>response.ok));
  const finalSameMarker = (await store.read(hostCredentials.room,null)).state.board["m:6:pos"];
  assert.ok([20,26].includes(finalSameMarker.value[0]));
  const stale = await raw({action:"sync",...hostCredentials,court:false,
    edits:[{key:"m:6:pos",value:initialSameMarker.value,expected:initialSameMarker.rev}]});
  assert.deepEqual((await stale.json()).results,[]);
  await Promise.all([host,guest,fourth].map(user=>user.check('Number(markers[6].dataset.x)==='+finalSameMarker.value[0])));

  await invite.evaluate('hideLobbyCursors.click()');
  assert.equal(await value(invite,"lobbyCursors.children.length"),0);

  await Promise.all([host.evaluate('setMode("draw");colorPicker.value="#cc2222"'),guest.evaluate('setMode("draw");colorPicker.value="#22cccc"')]);
  function startInk(user,point) {return user.mouse("mousePressed",...point,1);}
  const drawingStart = (user,offset) => value(user,`(()=>{const r=field.getBoundingClientRect();return [r.left+r.width*.4,r.top+r.height*${offset}]})()`);
  const hInk = await drawingStart(host,.35), gInk = await drawingStart(guest,.65);
  await Promise.all([startInk(host,hInk),startInk(guest,gInk)]);
  await Promise.all([host.mouse("mouseMoved",hInk[0]+50,hInk[1]+22,1),guest.mouse("mouseMoved",gInk[0]+50,gInk[1]+22,1)]);
  await fourth.check('Object.values(multiplayerInk || {}).some(s=>s?.color==="#cc2222") && Object.values(multiplayerInk || {}).some(s=>s?.color==="#22cccc")',"Concurrent ink did not reach peer while drawing");
  await Promise.all([host.mouse("mouseReleased",hInk[0]+50,hInk[1]+22),guest.mouse("mouseReleased",gInk[0]+50,gInk[1]+22)]);
  await pause(450);
  await host.evaluate("undo()");
  await fourth.check('!Object.values(multiplayerInk).some(s=>s?.color==="#cc2222") && Object.values(multiplayerInk).some(s=>s?.color==="#22cccc")',"Undo changed another participant's ink");
  await pause(350);
  await host.evaluate("redo()");
  await fourth.check('Object.values(multiplayerInk).some(s=>s?.color==="#cc2222")');
  await guest.evaluate("clearCanvasButton=undefined").catch(()=>{});
  await guest.check('Object.values(multiplayerInk).some(s=>s?.color==="#cc2222") && Object.values(multiplayerInk).some(s=>s?.color==="#22cccc")');
  await guest.evaluate('document.getElementById("clearCanvas").click()');
  await fourth.check('!Object.values(multiplayerInk).some(s=>s?.points)',"Clear did not sync");

  await guest.evaluate('setMode("arrows")');
  const [routeX,routeY] = await dragStart(guest,2);
  await guest.mouse("mouseMoved",routeX-60,routeY-16,1);
  await fourth.check('markerPlayArrows.get(markers[2])?.points.length>=2',"Movement route did not sync live");
  await guest.mouse("mouseReleased",routeX-60,routeY-16);
  await host.evaluate('runPlayArrowsButton.click()');
  await fourth.check('!markerPlayArrows.get(markers[2]) && markers[2].dataset.x!=="82.00"',"Shared route playback did not update the board");

  await guest.evaluate('promptMarkerLabel(markers[0]);nameField.value="Shared name";renameDialog.querySelector("form").requestSubmit()');
  await host.check('markers[0].dataset.label==="Shared name"');
  await host.evaluate('document.querySelector("[data-red-roster=silent-theory]").click()');
  await guest.check('markers[0].dataset.label==="Ace"');
  await guest.evaluate('savedList.querySelector(".saved-position button").click()');
  await host.check('markers[0].dataset.x==="82.00" && markers[0].dataset.label==="Ace"');
  await host.evaluate('toggleCourtOrientationButton.click();backgroundSelect.value="sigma-orthographic";backgroundSelect.dispatchEvent(new Event("change",{bubbles:true}))');
  await guest.check('isVerticalCourt && backgroundSelect.value==="sigma-orthographic"');
  assert.equal(await value(guest,"localStorage.getItem(formationKey)"),guestPersonal);
  assert.equal(await value(host,"localStorage.getItem(formationKey)"),hostPersonal);

  await host.evaluate("lobbyLock.click()");
  await guest.check('boardScope.textContent.includes("view only")');
  const denied = await raw({action:"sync",...guestCredentials,court:true,edits:[{key:"m:0:label",value:"Forbidden"}]});
  assert.deepEqual((await denied.json()).results,[]);
  await host.evaluate("lobbyLock.click()");
  await guest.check('!boardScope.textContent.includes("view only")');

  // Simulate network loss without replacing the browser context or its token.
  await guest.call("Network.enable");
  await guest.call("Network.emulateNetworkConditions",{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await guest.check('lobbyStatus.textContent.includes("Disconnected") || lobbyStatus.textContent.includes("Reconnecting")');
  await host.evaluate('document.querySelector("[data-red-roster=its-raw]").click()');
  await fourth.check('markers[0].dataset.label==="Shrek"');
  await guest.call("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  await guest.check('lobbyStatus.textContent==="Connected" && markers[0].dataset.label==="Shrek"');
  await host.load("Page.reload");
  await host.check('lobbyStatus.textContent==="Connected" && lobbyParticipants.textContent.includes("Host · Host · You") && markers[0].dataset.label==="Shrek"');
  await host.evaluate('[...lobbyParticipants.children].find(li=>li.textContent.startsWith("Fourth")).querySelector("button").click()');
  await fourth.check('!multiplayer.active && lobbyStatus.textContent.includes("access")');
  await host.check('lobbyCount.textContent==="3/4" && lobbyShareCode.textContent!=='+JSON.stringify(code));
  const freshCode = await value(host,"lobbyShareCode.textContent");
  await fifth.submit("join","Late",freshCode);
  await fifth.check('lobbyStatus.textContent==="Connected" && markers[0].dataset.label==="Shrek" && isVerticalCourt && document.body.dataset.theme==="like-clockwork" && dotSizeControl.value==="62" && backgroundSelect.value==="sigma-orthographic"');
  await guest.evaluate(`(() => {
    const saved=JSON.parse(localStorage.getItem(sessionKey));
    saved.board.markers[0].label="From another personal tab";
    localStorage.setItem(sessionKey,JSON.stringify(saved));
    setTheme("nexus");
  })()`);
  await guest.evaluate("lobbyLeave.click()");
  await guest.check('!multiplayer.active && markers[0].dataset.label==="R1"');
  assert.equal(await value(guest,"document.body.dataset.theme"),"dark");
  assert.equal(await value(guest,"localStorage.getItem(formationKey)"),guestPersonal);
  assert.equal(await value(guest,'JSON.parse(localStorage.getItem(sessionKey)).board.markers[0].label'),"From another personal tab");

  const row = await store.read(hostCredentials.room,null);
  const hostUid = row.state.members[hostCredentials.member].user;
  await db.exec("set role authenticated");
  await assert.rejects(()=>db.query("select * from maps_private.rooms"),/permission denied/);
  await assert.rejects(()=>db.query("select public.maps_read(null,null)"),/permission denied/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[hostUid]);
  assert.equal(await scalar("select maps_private.can_listen($1) result",["maps:"+row.topic]),true);
  assert.equal(await scalar("select maps_private.can_listen($1) result",["maps:"+randomUUID()]),false);
  const hostCursor = "maps:"+row.topic+":cursor:"+hostCredentials.member;
  const otherCursor = "maps:"+row.topic+":cursor:"+Object.keys(row.state.members).find(id=>id!==hostCredentials.member);
  assert.equal(await scalar("select maps_private.can_listen($1,true) result",[hostCursor]),true);
  assert.equal(await scalar("select maps_private.can_listen($1,true) result",[otherCursor]),false);
  assert.equal(await scalar("select maps_private.can_listen($1,true) result",["maps:"+row.topic]),false);
  assert.equal(await scalar("select maps_private.can_listen($1) result",[otherCursor]),true);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)",[randomUUID()]);
  assert.equal(await scalar("select maps_private.can_listen($1) result",["maps:"+row.topic]),false);
  await db.exec("reset role");
  for (let attempt=0;attempt<2;attempt++) assert.equal(await store.allow("test-window",60,2),true);
  assert.equal(await store.allow("test-window",60,2),false);

  await db.query("update maps_private.rooms set expires_at=now()-interval '1 second' where id=$1",[row.id]);
  await Promise.all([host,fifth].map(user=>user.check('!multiplayer.active && lobbyStatus.textContent.includes("expired")')));
  assert.equal(await value(host,"markers[0].dataset.label"),"Personal");
  assert.equal(await value(host,"localStorage.getItem(formationKey)"),hostPersonal);
  await guest.submit("join","Guest",freshCode);
  await guest.check('lobbyStatus.textContent.includes("expired")');

  // A new lobby can be ended explicitly by its host.
  await host.submit("create","Host");
  await host.check('lobbyStatus.textContent==="Connected"');
  await host.evaluate('window.confirm=()=>true;lobbyEnd.click()');
  await host.check('!multiplayer.active && lobbyStatus.textContent.includes("ended")');
  assert.deepEqual(errors,[]);
  console.log("Passed multiple isolated browser contexts, four seats, private access, concurrent movement/ink, undo/redo, cursors, management, refresh/reconnect, expiry, local data, and PostgreSQL grants.");
} finally {
  socket?.close();
  browser.kill();
  await closed;
  server.close();
  await db.close();
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
