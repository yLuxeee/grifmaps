const same = (a,b) => {
  if (a?.points && b?.points) {
    return a.color === b.color && a.width === b.width && JSON.stringify(a.points) === JSON.stringify(b.points);
  }
  return JSON.stringify(a) === JSON.stringify(b);
};
const endpoint = "/api/maps/lobby";
const storageKey = "grifmaps.lobby.tab.v1";
const cursorColors = ["#fde047","#67e8f9","#f9a8d4","#c4b5fd"];
const delay = 125;
const appearanceKeys = new Set(["theme","playerSize","appearanceArena","arena"]);
const validPoint = p => Array.isArray(p) && p.length === 2 &&
  p.every(n => Number.isFinite(n) && n >= 0 && n <= 100);
const inkId = /^ink:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function installMultiplayer(board) {
  const find = id => document.getElementById(id);
  const panel = find("multiplayer"), form = find("lobbyForm"), status = find("lobbyStatus");
  const displayName = find("lobbyName"), inputCode = find("lobbyCode");
  const participants = find("lobbyParticipants"), cursors = find("lobbyCursors");
  const hideCursors = find("hideLobbyCursors"), hostControls = find("lobbyHost"), leaveControls = find("lobbyJoined");
  const label = find("boardScope");
  form.hidden = false;
  const invitation = new URL(location.href).searchParams.get("lobby");
  if (invitation && /^[A-HJ-NP-Z2-9]{6}$/i.test(invitation)) {
    inputCode.value = invitation.toUpperCase();
    panel.open = true;
  }

  let local, access, room, auth, channel, channelTopic, realtimeReady = false, realtimeGeneration = 0;
  let timer, captureTimer, immediate = Infinity, inFlight = false, reconnecting = false;
  let revision = -1, authoritative = {}, displayed = {}, pending = new Map(), sent = new Map();
  let gesture, stroke, history = [], redoHistory = [];
  let cursor = undefined, lastCursor, lastCursorAt = 0, cursorFrame;
  let updating = false;
  const remoteCursors = new Map();
  const cursorChannels = new Map(), cursorPackets = new Map();
  let cursorSendTimer, cursorPaintFrame, cursorReady = false, rosterSignature;
  let move, liveFrame, liveTimer, expireLive, lastLiveAt = -Infinity;
  let wantedRevision = -1, blockedRevision = -1;
  const remoteMoves = new Map(), nextMoves = new Map(), remoteInk = new Map(), liveSequence = new Map();
  let sequence = 0;


  function show(message) { status.textContent = message; }
  function canEdit() { return !access || (!reconnecting && blockedRevision <= revision && room && (!room.locked || room.host === room.you)); }
  function canChangeAppearance() { return !access || Boolean(canEdit() && room?.host === room?.you); }
  function safeStorage(set) {
    try { return set(); } catch { return null; }
  }

  async function request(action, data = {}, token) {
    const response = await fetch(endpoint,{
      method:"POST", headers:{"Content-Type":"application/json", ...(token ? {Authorization:"Bearer " + token} : {})},
      body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(8000),
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || "Lobby request failed."),{status:response.status});
    return result;
  }

  async function client() {
    if (auth) return auth;
    const response = await fetch(endpoint,{cache:"no-store"});
    const config = await response.json();
    if (!response.ok) throw new Error(config.error || "Multiplayer is unavailable.");
    if (!config.url || !config.key) return null;
    if (!window.supabase) {
      await new Promise((resolve,reject) => {
        const script = document.createElement("script");
        script.src = "/api/maps/realtime-client";
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error("Could not load multiplayer sign-in.")); };
        document.head.append(script);
      });
    }
    const legacy = room && !room.live && !safeStorage(() => sessionStorage.getItem("grifmaps-lobby-auth-tab"));
    auth = window.supabase.createClient(config.url,config.key,{auth:legacy ?
      {storageKey:"grifmaps-lobby-auth",detectSessionInUrl:false} :
      {storage:sessionStorage,storageKey:"grifmaps-lobby-auth-tab",detectSessionInUrl:false}});
    return auth;
  }

  async function signIn() {
    const sdk = await client();
    if (!sdk) return undefined;
    let {data,error} = await sdk.auth.getSession();
    if (!data.session) ({data,error} = await sdk.auth.signInAnonymously());
    if (error || !data.session) throw new Error("Could not sign in anonymously. Try again.");
    return data.session.access_token;
  }

  function subscribe(topic) {
    if (channelTopic === topic) return;
    closeChannel();
    channelTopic = topic;
    const generation = realtimeGeneration;
    client().then(async sdk => {
      if (!sdk || generation !== realtimeGeneration) return;
      await sdk.realtime.setAuth();
      if (generation !== realtimeGeneration) return;
      channel = sdk.channel("maps:" + topic,{config:{private:true}})
        .on("broadcast",{event:"changed"},({payload}) => {
          if (generation !== realtimeGeneration) return;
          if (Number.isSafeInteger(payload?.revision)) wantedRevision = Math.max(wantedRevision,payload.revision);
          schedule(0);
        })
        .on("broadcast",{event:"invalidate"},({payload}) => {
          if (generation !== realtimeGeneration || !Number.isSafeInteger(payload?.revision) || payload.revision <= revision) return;
          wantedRevision = blockedRevision = Math.max(wantedRevision,payload.revision);
          clearLive();
          schedule(0);
        })
        .subscribe(state => {
          if (generation !== realtimeGeneration) return;
          realtimeReady = state === "SUBSCRIBED";
          if (!realtimeReady) clearLive();
          updateCursorChannels();
          schedule(0);
        });
    }).catch(() => {});
  }

  function closeChannel() {
    realtimeGeneration++;
    realtimeReady = false;
    if (channel) void auth.removeChannel(channel).catch(() => {});
    for (const feed of cursorChannels.values()) void auth.removeChannel(feed).catch(() => {});
    cursorChannels.clear(); cursorPackets.clear();
    cursorReady = false;
    clearLive();
    liveSequence.clear();
    channel = channelTopic = null;
  }

  function schedule(ms) {
    if (!access || inFlight) return;
    const when = performance.now()+ms;
    if (when >= immediate) return;
    immediate = when;
    clearTimeout(timer);
    timer = setTimeout(sync,ms);
  }

  function attach(result, credentials) {
    board.flush();
    local = board.preserve();
    board.cancelGesture();
    access = credentials;
    safeStorage(() => sessionStorage.setItem(storageKey,JSON.stringify(access)));
    panel.open = true;
    receive(result);
    schedule(0);
  }

  function receive(result) {
    if (result.revision < revision) return;
    room = result;
    if (result.locked && result.host !== result.you && (gesture || pending.size)) {
      board.cancelGesture();
      gesture = stroke = move = null;
      pending.clear();
    }
    if (result.full) authoritative = {};
    Object.assign(authoritative,result.changes);
    revision = result.revision;
    reconnecting = false;
    if (Object.hasOwn(result.changes,"court") || Object.hasOwn(result.changes,"ink:baseVisible")) clearLive();
    for (const [index,preview] of remoteMoves) {
      if (preview.base !== authoritative[`m:${index}:pos`]?.rev || !mayPreview(preview.id)) removeMove(index);
    }
    for (const [index,next] of nextMoves) {
      if (next.base <= revision || next.until <= performance.now()) {
        nextMoves.delete(index);
        if (next.until > performance.now() && mayPreview(next.id)) showMove(index,next);
      }
    }
    let previewsChanged = false;
    for (const [key,preview] of remoteInk) {
      if (Object.hasOwn(authoritative,key) || !mayPreview(preview.id)) {
        remoteInk.delete(key);
        previewsChanged = true;
      }
    }
    render();
    if (previewsChanged || remoteInk.size || stroke?.live) paint();
    updateControls();
    subscribe(result.topic);
    updateCursorChannels();
  }

  function updateCursorChannels() {
    if (!auth || !room || !realtimeReady) return;
    const wanted = new Set(room.participants.map(person => person.id));
    for (const [id,feed] of cursorChannels) {
      if (!wanted.has(id)) {
        void auth.removeChannel(feed).catch(() => {});
        cursorChannels.delete(id);
        cursorPackets.delete(id);
      }
    }
    const generation = realtimeGeneration;
    for (const id of wanted) {
      if (cursorChannels.has(id)) continue;
      const feed = auth.channel("maps:" + room.topic + ":cursor:" + id,{config:{private:true}});
      feed.on("broadcast",{event:"cursor"},({payload}) => {
        if (generation !== realtimeGeneration || id === room?.you) return;
        const point = payload?.point;
        if (point !== null && !validPoint(point)) return;
        cursorPackets.set(id,{point,until:Date.now()+3000});
        scheduleCursorPaint();
      }).on("broadcast",{event:"live"},({payload}) => {
        if (generation === realtimeGeneration && id !== room?.you) receiveLive(id,payload);
      }).subscribe(state => {
        if (generation !== realtimeGeneration || id !== room?.you) return;
        cursorReady = state === "SUBSCRIBED";
        if (cursorReady) sendCursor();
      });
      cursorChannels.set(id,feed);
    }
  }

  function sendCursor() {
    if (!access || !room || reconnecting || cursor === undefined) return;
    if (!cursorReady) { schedule(delay); return; }
    if (room.live) { scheduleLive(); return; }
    if (cursorSendTimer) return;
    cursorSendTimer = setTimeout(() => {
      cursorSendTimer = null;
      if (!access || !room || reconnecting || !cursorReady || cursor === undefined) return;
      const point = cursor;
      cursor = undefined;
      void cursorChannels.get(room.you)?.send({type:"broadcast",event:"cursor",payload:{point}})
        .catch(() => {});
    },145);
  }

  function mayPreview(id) {
    return room?.live && realtimeReady && !reconnecting && blockedRevision <= revision &&
      room.participants.some(person => person.id === id) && (!room.locked || room.host === id);
  }

  function scheduleLive() {
    if (liveTimer || !cursorReady || blockedRevision > revision) return;
    const seats = room?.participants.length || 1;
    // Count both ingress and fan-out against the shared project budget.
    const hz = Math.min(16, Math.floor(76/(seats*seats)));
    liveTimer = setTimeout(() => {
      liveTimer = null;
      if (!access || !cursorReady || !realtimeReady || reconnecting || blockedRevision > revision) return;
      sequence = Math.max(sequence+1,Date.now()*1000);
      const packet = {seq:sequence};
      if (cursor !== undefined) { packet.cursor = cursor; cursor = undefined; }
      if (mayPreview(room.you)) {
        if (move?.dirty) {
          packet.move = [move.index,move.base,move.point];
          move.dirty = false;
        }
        if (stroke?.live && stroke.offset < stroke.points.length) {
          const points = stroke.points.slice(stroke.offset,stroke.offset+64);
          packet.ink = [stroke.key,stroke.offset,stroke.color,stroke.width,points];
          stroke.offset += points.length;
        }
        packet.court = authoritative.court?.rev;
      }
      if (!packet.move && !packet.ink && !Object.hasOwn(packet,"cursor")) return;
      lastLiveAt = performance.now();
      void cursorChannels.get(room.you)?.send({type:"broadcast",event:"live",payload:packet}).catch(() => {});
      if (stroke?.live && stroke.offset < stroke.points.length) scheduleLive();
    },Math.max(0,1000/hz - (performance.now()-lastLiveAt)));
  }

  function receiveLive(id,packet) {
    if (!room?.live || reconnecting || blockedRevision > revision ||
        !room.participants.some(person => person.id === id) ||
        !Number.isSafeInteger(packet?.seq) || packet.seq <= (liveSequence.get(id) || 0)) return;
    liveSequence.set(id,packet.seq);
    if (packet.cursor === null || validPoint(packet.cursor)) {
      cursorPackets.set(id,{point:packet.cursor,until:Date.now()+3000});
      scheduleCursorPaint();
    }
    if (!mayPreview(id) || packet.court !== authoritative.court?.rev) return;
    const now = performance.now();
    if (Array.isArray(packet.move) && packet.move.length === 3) {
      const [index,base,point] = packet.move;
      if (Number.isInteger(index) && index >= 0 && index < 8 && Number.isSafeInteger(base) && validPoint(point)) {
        const preview = {id,base,point,start:now,until:now+900};
        if (base > revision) nextMoves.set(index,preview);
        else showMove(index,preview);
      }
    }
    if (Array.isArray(packet.ink) && packet.ink.length === 5) {
      const [key,offset,color,width,points] = packet.ink, previous = remoteInk.get(key);
      if (typeof key === "string" && inkId.test(key) && !Object.hasOwn(authoritative,key) &&
          !Object.hasOwn(displayed,key) && (!previous || previous.id === id) &&
          offset === (previous?.points.length || 0) && Array.isArray(points) && points.length >= (offset ? 1 : 2) &&
          points.length <= 64 && offset + points.length <= 384 &&
          typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) &&
          Number.isFinite(width) && width >= .05 && width <= 15 && points.every(validPoint)) {
        if (!previous) {
          for (const [old,entry] of remoteInk) if (entry.id === id) remoteInk.delete(old);
        }
        remoteInk.set(key,{id,color,width,points:[...(previous?.points || []),...points],until:now+4500});
        paint();
        animateLive();
      }
    }
  }

  function showMove(index,preview) {
    const entry = authoritative[`m:${index}:pos`];
    if (index === move?.index || preview.base !== entry?.rev) return;
    const previous = remoteMoves.get(index);
    remoteMoves.set(index,{...preview,from:previous?.current || entry.value});
    animateLive();
  }

  function removeMove(index) {
    remoteMoves.delete(index);
    board.previewMarker(index,null);
  }

  function animateLive() {
    if (liveFrame) return;
    liveFrame = requestAnimationFrame(function frame(now) {
      liveFrame = null;
      let active = false, expiredInk = false, nextExpiry = Infinity;
      for (const [index,preview] of remoteMoves) {
        if (now >= preview.until) { removeMove(index); continue; }
        const fraction = Math.min(1,Math.max(0,(now-preview.start)/55));
        preview.current = preview.point.map((n,i) => preview.from[i] + (n-preview.from[i])*fraction);
        board.previewMarker(index,preview.current);
        active ||= fraction < 1;
        nextExpiry = Math.min(nextExpiry,preview.until);
      }
      for (const [key,entry] of remoteInk) {
        if (now >= entry.until) { remoteInk.delete(key); expiredInk = true; }
        else nextExpiry = Math.min(nextExpiry,entry.until);
      }
      if (expiredInk) paint();
      clearTimeout(expireLive);
      if (active) animateLive();
      else if (Number.isFinite(nextExpiry)) expireLive = setTimeout(animateLive,Math.max(1,nextExpiry-now));
    });
  }

  function clearLive() {
    clearTimeout(liveTimer); liveTimer = null;
    clearTimeout(expireLive);
    cancelAnimationFrame(liveFrame); liveFrame = null;
    nextMoves.clear();
    for (const index of remoteMoves.keys()) removeMove(index);
    if (remoteInk.size) { remoteInk.clear(); paint(); }
  }

  function paint() {
    const ink = {};
    for (const [key,entry] of remoteInk) ink[key] = entry;
    if (stroke?.live) ink[stroke.key] = stroke;
    board.paint(displayed,ink);
  }

  function render() {
    const merged = Object.fromEntries(Object.entries(authoritative).map(([key,entry]) => [key,entry.value]));
    for (const [key,edit] of sent) merged[key] = edit.value;
    for (const [key,edit] of pending) merged[key] = edit.value;
    if (move) merged[`m:${move.index}:pos`] = move.point;
    updating = true;
    try { board.render(merged,displayed); } finally { updating = false; }
    displayed = merged;
  }

  function updateControls() {
    board.appearanceControls(canChangeAppearance() === false);
    form.hidden = Boolean(access);
    leaveControls.hidden = !access;
    hostControls.hidden = !room || room.host !== room.you;
    if (!room) return;
    find("lobbyShareCode").textContent = room.code;
    find("lobbyCount").textContent = room.participants.length + "/4";
    find("lobbyLock").textContent = room.locked ? "Allow everyone to edit" : "Host-only editing";
    label.hidden = false;
    label.textContent = "Shared board" + (canEdit() ? "" : " · view only");
    show(reconnecting ? (navigator.onLine ? "Reconnecting…" : "Disconnected · reconnecting when online") : "Connected");
    const signature = JSON.stringify(room.participants.map(({id,name,online}) => [id,name,online]));
    if (signature !== rosterSignature) {
      rosterSignature = signature;
      participants.replaceChildren();
      for (const person of room.participants) {
        const row = document.createElement("li");
        row.append(document.createTextNode(person.name + (person.id === room.host ? " · Host" : "") +
          (person.id === room.you ? " · You" : "") + (person.online ? "" : " · Offline")));
        if (room.host === room.you && person.id !== room.you) {
          const remove = document.createElement("button");
          remove.type = "button";
          remove.textContent = "Remove";
          remove.onclick = () => management("kick",{target:person.id});
          row.append(remove);
        }
        participants.append(row);
      }
    }
    scheduleCursorPaint();
  }

  function scheduleCursorPaint() {
    if (!cursorPaintFrame) cursorPaintFrame = requestAnimationFrame(() => {
      cursorPaintFrame = null;
      renderCursors();
    });
  }

  function renderCursors() {
    clearTimeout(cursorFrame);
    const visible = new Set();
    let soonest = Infinity;
    if (room && !hideCursors.checked && !reconnecting) {
      room.participants.forEach((person,i) => {
        const packet = cursorPackets.get(person.id);
        const point = packet ? packet.point : person.cursor;
        const expires = packet ? packet.until : person.cursorUntil;
        if (person.id === room.you || !point || expires <= Date.now()) return;
        visible.add(person.id);
        soonest = Math.min(soonest,expires);
        if (!remoteCursors.has(person.id)) {
          const pointer = document.createElement("span");
          pointer.className = "lobby-cursor";
          cursors.append(pointer);
          remoteCursors.set(person.id,pointer);
        }
        const pointer = remoteCursors.get(person.id);
        if (pointer.textContent !== person.name) pointer.textContent = person.name;
        pointer.style.setProperty("--cursor-color",cursorColors[i]);
        pointer.style.left = point[0] + "%";
        pointer.style.top = point[1] + "%";
      });
    }
    for (const [id,pointer] of remoteCursors) {
      if (!visible.has(id)) { pointer.remove(); remoteCursors.delete(id); }
    }
    if (Number.isFinite(soonest)) cursorFrame = setTimeout(renderCursors,Math.max(10,soonest-Date.now()));
  }

  function scheduleCapture() {
    if (!access || updating || captureTimer) return;
    captureTimer = setTimeout(capture,0);
  }

  function capture() {
    clearTimeout(captureTimer);
    captureTimer = null;
    if (!access || !canEdit() || updating) return;
    const props = board.read();
    const localMove = move ? `m:${move.index}:pos` : null;
    const changes = Object.entries(props).filter(([key,value]) => key !== localMove &&
      (!appearanceKeys.has(key) || canChangeAppearance()) && !same(displayed[key],value));
    if (!changes.length) return;
    const record = gesture || newRecord();
    for (const [key,value] of changes) enqueue(key,value,record);
  }

  function newRecord(list = history, clearRedo = true) {
    const record = {changes:new Map(), list};
    if (clearRedo) redoHistory = [];
    list.push(record);
    if (list.length > 100) list.shift();
    return record;
  }

  function enqueue(key,value,record,expected) {
    displayed[key] = value;
    pending.set(key,{key,value,record,expected});
    schedule(delay);
  }

  function remember(edits, results) {
    for (const result of results || []) {
      const edit = edits.get(result.key);
      if (!edit?.record) continue;
      // A second drag can start while the first drag's final write is in flight.
      if (move && result.key === `m:${move.index}:pos`) {
        move.base = result.rev;
        move.dirty = true;
        scheduleLive();
      }
      const changes = edit.record.changes;
      const original = changes.get(result.key);
      changes.set(result.key,{before:original ? original.before : result.previous,after:edit.value,rev:result.rev});
    }
  }

  async function sync() {
    immediate = Infinity;
    capture();
    if (!access || inFlight) return;
    const credentials = access;
    inFlight = true;
    const edits = [...pending].slice(0,100);
    sent = new Map(edits);
    for (const [key] of edits) pending.delete(key);
    const nextCursor = !cursorReady && performance.now()-lastCursorAt >= 220 ? cursor : undefined;
    if (nextCursor !== undefined) { cursor = undefined; lastCursorAt = performance.now(); }
    try {
      const result = await request("sync",{
        ...credentials, since:revision, court:authoritative.court?.value,
        edits:edits.map(([, {key,value,expected}]) => ({key,value,expected})),
        ...(nextCursor !== undefined ? {cursor:nextCursor} : {}),
      });
      if (credentials !== access) return;
      capture();
      remember(sent,result.results);
      sent.clear();
      receive(result);
    } catch (error) {
      if (credentials !== access) return;
      if ([403,404].includes(error.status)) { detach(error.message); return; }
      sent.clear(); pending.clear(); gesture = stroke = move = null;
      clearLive();
      history = []; redoHistory = [];
      board.cancelGesture();
      reconnecting = true;
      render();
      updateControls();
      if ([400,413,429].includes(error.status)) show(error.message + " Resyncing…");
    } finally {
      inFlight = false;
      if (access) schedule(reconnecting ? 1500 : pending.size || wantedRevision > revision ? 0 :
        !cursorReady && cursor !== undefined ? delay : realtimeReady ? 8000 : 550);
    }
  }

  async function management(action,extra = {}) {
    if (!access) return;
    if (action === "leave" && reconnecting) { detach("Left on this device while offline."); return; }
    while (inFlight && access) await new Promise(resolve => setTimeout(resolve,50));
    if (!access) return;
    clearTimeout(timer);
    immediate = Infinity;
    inFlight = true;
    const credentials = access;
    try {
      const result = await request(action,{...credentials,...extra});
      if (credentials !== access) return;
      if (result.closed) detach(action === "end" ? "Lobby ended." : "You left the lobby.");
      else receive(result);
    } catch (error) {
      if ([403,404].includes(error.status) && action === "leave") detach(error.message);
      else show(error.message);
    } finally {
      inFlight = false;
      schedule(0);
    }
  }

  function detach(message) {
    const previous = local;
    board.flush();
    access = local = room = null;
    revision = -1;
    wantedRevision = blockedRevision = -1;
    rosterSignature = null;
    clearTimeout(timer);
    clearTimeout(captureTimer);
    captureTimer = null;
    immediate = Infinity;
    authoritative = {}; displayed = {}; pending.clear(); sent.clear();
    reconnecting = false; gesture = stroke = move = null; history = []; redoHistory = [];
    cursor = lastCursor = undefined;
    clearTimeout(cursorSendTimer); cursorSendTimer = null;
    closeChannel();
    safeStorage(() => sessionStorage.removeItem(storageKey));
    label.textContent = "Local board";
    board.cancelGesture();
    if (previous) board.restore(previous);
    renderCursors();
    updateControls();
    show(message);
  }

  function step(from,to) {
    capture();
    if (!canEdit() || gesture || pending.size || sent.size) {
      show("Wait for edits to sync before undoing or redoing.");
      return;
    }
    let record;
    while ((record = from.pop())) {
      const edited = [...record.changes].filter(([key,change]) =>
        authoritative[key]?.by === room.you && same(authoritative[key]?.value,change.after));
      if (!edited.length) continue;
      const inverse = newRecord(to,false);
      for (const [key,change] of edited) enqueue(key,change.before,inverse,authoritative[key].rev);
      render();
      return;
    }
  }

  async function copy(value) {
    try { await navigator.clipboard.writeText(value); show("Copied to clipboard."); }
    catch { show("Could not copy. Lobby code: " + room.code); }
  }

  const invitationLink = () => {
    const link = new URL("/",location.origin);
    link.searchParams.set("lobby",room.code);
    return link.href;
  };

  form.addEventListener("submit",async event => {
    event.preventDefault();
    if (access || inFlight) return;
    const action = event.submitter?.value === "create" ? "create" : "join";
    const name = displayName.value.trim();
    if (!name) { displayName.reportValidity(); return; }
    if (action === "join" && !/^[A-HJ-NP-Z2-9]{6}$/i.test(inputCode.value.trim())) {
      show("Enter a valid six-character lobby code.");
      return;
    }
    inFlight = true;
    show(action === "create" ? "Creating lobby…" : "Joining lobby…");
    try {
      const token = await signIn();
      const result = await request(action,{
        name,code:inputCode.value.trim().toUpperCase(),
        ...(action === "create" ? {board:board.seed()} : {}),
      },token);
      attach(result,{room:result.room,member:result.you,secret:result.secret});
    } catch (error) { show(error.message); }
    finally { inFlight = false; schedule(0); }
  });
  find("copyLobbyCode").onclick = () => copy(room.code);
  find("copyLobbyLink").onclick = () => copy(invitationLink());
  find("lobbyLock").onclick = () => management("lock",{locked:!room.locked});
  find("lobbyEnd").onclick = () => { if (confirm("End this shared lobby for everyone?")) management("end"); };
  find("lobbyLeave").onclick = () => {
    if (room?.host === room?.you && !confirm("Leaving as host will end the lobby. Leave?")) return;
    management("leave");
  };
  hideCursors.checked = safeStorage(() => localStorage.getItem("grifmaps.hideLobbyCursors")) === "true";
  hideCursors.onchange = () => {
    safeStorage(() => localStorage.setItem("grifmaps.hideLobbyCursors",String(hideCursors.checked)));
    renderCursors();
  };

  window.addEventListener("online",() => schedule(0));
  window.addEventListener("offline",() => {
    if (!access) return;
    reconnecting = true;
    pending.clear(); sent.clear(); gesture = stroke = move = null;
    clearLive();
    history = []; redoHistory = [];
    board.cancelGesture();
    render(); updateControls();
  });
  const stored = safeStorage(() => JSON.parse(sessionStorage.getItem(storageKey)));
  if (stored?.room && stored.member && stored.secret) {
    local = board.preserve(); access = stored; reconnecting = true;
    panel.open = true;
    label.hidden = false; label.textContent = "Shared board · reconnecting";
    show("Reconnecting…");
    updateControls(); schedule(0);
  }
  return {
    get active() { return Boolean(access); },
    canEdit,canChangeAppearance,scheduleCapture,
    get canonicalInk() { return typeof authoritative["ink:baseCourt"]?.value === "boolean"; },
    undo:() => step(history,redoHistory),
    redo:() => step(redoHistory,history),
    beginGesture() { if (access && canEdit() && !gesture) gesture = newRecord(); },
    moveMarker(index,point) {
      if (!gesture || !mayPreview(room?.you) || !cursorReady && !move) return false;
      if (!move) {
        removeMove(index);
        move = {index,base:authoritative[`m:${index}:pos`].rev};
      }
      move.point = point;
      move.dirty = true;
      scheduleLive();
      return true;
    },
    endGesture() {
      capture();
      if (move && canEdit()) enqueue(`m:${move.index}:pos`,move.point,gesture);
      if (stroke?.live && canEdit()) enqueue(stroke.key,{color:stroke.color,width:stroke.width,points:stroke.points},gesture);
      const finish = move || stroke?.live;
      gesture = stroke = move = null;
      if (finish) schedule(0);
    },
    paint(from,to,color,width) {
      if (!canEdit()) return;
      if (!stroke || stroke.points.length >= 384) {
        if (stroke?.live) enqueue(stroke.key,{color:stroke.color,width:stroke.width,points:stroke.points},gesture);
        stroke = {key:"ink:"+crypto.randomUUID(),color,width,points:[from],offset:0,live:mayPreview(room?.you) && cursorReady};
      }
      const last = stroke.points.at(-1);
      if (stroke.live && Math.hypot(last[0]-to[0],last[1]-to[1]) < .04) return;
      stroke.points.push(to);
      if (stroke.live) { scheduleLive(); paint(); return; }
      enqueue(stroke.key,{color:stroke.color,width:stroke.width,points:stroke.points.slice()},gesture || newRecord());
      board.paint(displayed);
    },
    clear() {
      if (!canEdit()) return;
      const record = newRecord();
      if (displayed["ink:baseVisible"]) enqueue("ink:baseVisible",false,record);
      for (const key of Object.keys(displayed)) {
        if (key.startsWith("ink:") && key !== "ink:base" && key !== "ink:baseVisible" && displayed[key]) enqueue(key,null,record);
      }
      board.paint(displayed);
    },
    repaint() { if (access && room) paint(); },
    cursor(point) {
      if (!access || !room || reconnecting || same(lastCursor,point)) return;
      lastCursor = cursor = point;
      sendCursor();
    },
  };
}
