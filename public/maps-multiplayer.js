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
  let cursorSendTimer, cursorReady = false;


  function show(message) { status.textContent = message; }
  function canEdit() { return !access || (!reconnecting && room && (!room.locked || room.host === room.you)); }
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
    auth = window.supabase.createClient(config.url,config.key,{auth:{
      storageKey:"grifmaps-lobby-auth",detectSessionInUrl:false,
    }});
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
        .on("broadcast",{event:"changed"},() => schedule(0))
        .subscribe(state => {
          if (generation !== realtimeGeneration) return;
          realtimeReady = state === "SUBSCRIBED";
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
    const couldEdit = canEdit();
    room = result;
    if (couldEdit && result.locked && result.host !== result.you) {
      board.cancelGesture();
      gesture = stroke = null;
      pending.clear();
    }
    if (result.full) authoritative = {};
    Object.assign(authoritative,result.changes);
    revision = result.revision;
    reconnecting = false;
    render();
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
        if (point !== null && (!Array.isArray(point) || point.length !== 2 ||
            !point.every(n => Number.isFinite(n) && n >= 0 && n <= 100))) return;
        cursorPackets.set(id,{point,until:Date.now()+3000});
        renderCursors();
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

  function render() {
    const merged = Object.fromEntries(Object.entries(authoritative).map(([key,entry]) => [key,entry.value]));
    for (const [key,edit] of sent) merged[key] = edit.value;
    for (const [key,edit] of pending) merged[key] = edit.value;
    updating = true;
    try { board.render(merged,displayed); } finally { updating = false; }
    displayed = merged;
  }

  function updateControls() {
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
    renderCursors();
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
        pointer.textContent = person.name;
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
    const changes = Object.entries(props).filter(([key,value]) => !same(displayed[key],value));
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
      sent.clear(); pending.clear(); gesture = stroke = null;
      history = []; redoHistory = [];
      board.cancelGesture();
      reconnecting = true;
      render();
      updateControls();
      if ([400,413,429].includes(error.status)) show(error.message + " Resyncing…");
    } finally {
      inFlight = false;
      if (access) schedule(reconnecting ? 1500 : pending.size || (!cursorReady && cursor !== undefined) ? delay : realtimeReady ? 8000 : 550);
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
    clearTimeout(timer);
    clearTimeout(captureTimer);
    captureTimer = null;
    immediate = Infinity;
    authoritative = {}; displayed = {}; pending.clear(); sent.clear();
    reconnecting = false; gesture = stroke = null; history = []; redoHistory = [];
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
    pending.clear(); sent.clear(); gesture = stroke = null;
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
    canEdit,scheduleCapture,
    undo:() => step(history,redoHistory),
    redo:() => step(redoHistory,history),
    beginGesture() { if (access && canEdit() && !gesture) gesture = newRecord(); },
    endGesture() { capture(); gesture = stroke = null; },
    paint(from,to,color,width) {
      if (!canEdit()) return;
      if (!stroke || stroke.points.length >= 384) stroke = {key:"ink:"+crypto.randomUUID(),color,width,points:[from]};
      stroke.points.push(to);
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
    repaint() { if (access && room) board.paint(displayed); },
    cursor(point) {
      if (!access || !room || reconnecting || same(lastCursor,point)) return;
      lastCursor = cursor = point;
      sendCursor();
    },
  };
}
