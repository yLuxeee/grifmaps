import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codePattern = /^[A-HJ-NP-Z2-9]{6}$/;
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const uuidPattern = new RegExp("^" + uuid + "$");
const inkKey = new RegExp("^ink:" + uuid + "$");
const markerKey = /^m:[0-7]:(pos|rotation|label|color|thrust|hidden|highlight)$/;
const routeKey = /^a:[0-7]$/;
const arenas = ["grid", "football", "basketball", "infinite-sigma", "sigma-orthographic", "chalk", "soccer", "ice"];
const themes = new Set([
  "like-clockwork", "rgb", "cafe", "light", "bingsu", "iv-clover", "macroblank",
  "fruit-chew", "peaches", "hanok", "retro", "pastel", "frozen-llama", "mizu",
  "tiramisu", "bubblegum", "cheesecake", "strawberry", "lavender", "grape", "snes",
  "vaporwave", "fleuriste", "retrocast", "honey", "mexican", "menthol", "trance",
  "earthsong", "nexus", "drowning", "night-runner", "shadow", "phantom", "glitch",
  "antimatter", "godspeed", "red-samurai", "for-rage", "spiderman", "grifballhub", "rainbow-trail",
  "dark", "christmas",
]);
const appearanceKeys = new Set(["theme","playerSize","appearanceArena","arena"]);
const heartbeatMs = 15_000;
const hash = value => createHash("sha256").update(value).digest("hex");
const code = () => Array.from({length: 6}, () => alphabet[randomInt(alphabet.length)]).join("");
const percent = n => Number.isFinite(n) && n >= 0 && n <= 100;
const point = p => Array.isArray(p) && p.length === 2 && p.every(percent);
const color = c => typeof c === "string" && /^#[a-f0-9]{6}$/i.test(c);
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

class LobbyError extends Error {
  constructor(status,message) { super(message); this.status = status; }
}
const requireValue = (value, status = 400, message = "Invalid lobby request.") => {
  if (!value) throw new LobbyError(status,message);
};

function validEntry(key,value) {
  const attr = key.match(markerKey)?.[1];
  if (attr === "pos") return point(value);
  if (attr === "rotation") return Number.isFinite(value) && Math.abs(value) <= 360;
  if (attr === "label") return typeof value === "string" && value.length <= 80;
  if (attr === "color") return color(value);
  if (attr) return typeof value === "boolean";
  if (["court","shape","spawns","ink:baseVisible","ink:baseCourt"].includes(key)) return typeof value === "boolean";
  if (key === "arena" || key === "appearanceArena") return arenas.includes(value);
  if (key === "theme") return themes.has(value);
  if (key === "playerSize") return Number.isInteger(value) && value >= 28 && value <= 90;
  if (routeKey.test(key)) return value === null || Array.isArray(value) && value.length <= 512 && value.every(point);
  if (key === "ink:base") return value === null || typeof value === "string" && value.length <= 950000 &&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(value);
  if (inkKey.test(key)) return value === null || value && color(value.color) &&
    Number.isFinite(value.width) && value.width >= 0.05 && value.width <= 15 &&
    Array.isArray(value.points) && value.points.length >= 2 && value.points.length <= 384 && value.points.every(point);
  return false;
}

function normalizedEntry(key, value) {
  if (inkKey.test(key) && value) return {color:value.color,width:value.width,points:value.points};
  return value;
}

function createMember(name,user,now) {
  const secret = randomBytes(32).toString("base64url");
  return {id:randomUUID(),secret,record:{name,user,proof:hash(secret),seen:now,cursor:null}};
}

function response(room,id,since,now) {
  const isCurrent = Number.isInteger(since) && since >= (room.state.floor || 0) && since <= room.revision;
  const changes = Object.fromEntries(Object.entries(room.state.board).filter(([, entry]) =>
    !isCurrent || entry.rev > since));
  return {
    room:room.id, code:room.code, topic:room.topic, revision:room.revision, full:!isCurrent,
    live:room.state.live === true,
    changes, you:id, host:room.state.host, locked:room.state.locked,
    participants:Object.entries(room.state.members).map(([id,m]) => ({
      id,name:m.name,online:now-m.seen < 35_000,cursor:now-m.seen < 35_000 ? m.cursor : null,
      cursorUntil:m.cursorUntil,
    })),
  };
}

export function lobbyHandler({store,identify,configuration,live = false,signal = async () => {},clientAddress = () => "local",clock = Date.now}) {
  return async (request) => {
    const started = performance.now(), timings = new Map();
    const measure = async (name, operation) => {
      const start = performance.now();
      try { return await operation(); }
      finally {
        const metric = timings.get(name) || {duration:0,count:0};
        metric.duration += performance.now() - start;
        metric.count++;
        timings.set(name,metric);
      }
    };
    const reply = value => {
      const start = performance.now();
      const json = JSON.stringify(value);
      const metrics = [...timings].map(([name,{duration,count}]) => `${name};dur=${duration.toFixed(1)};desc="${count}"`);
      return new Response(json,{headers:{"Cache-Control":"no-store","Content-Type":"application/json",
        "Server-Timing":[...metrics,`serialize;dur=${(performance.now()-start).toFixed(1)}`,
          `app;dur=${(performance.now()-started).toFixed(1)}`].join(", ")}});
    };

    try {
      if (request.method === "GET") return Response.json(configuration, {headers:{"Cache-Control":"no-store"}});
      requireValue(request.method === "POST",405);
      const origin = request.headers.get("origin");
      requireValue(!origin || origin === new URL(request.url).origin,403);
      requireValue(request.headers.get("content-type")?.startsWith("application/json"),415);
      const reader = request.body?.getReader();
      requireValue(reader);
      const chunks = [];
      let size = 0;
      for (;;) {
        const {done,value} = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1_100_000) { await reader.cancel(); throw new LobbyError(413,"Lobby update is too large."); }
        chunks.push(value);
      }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
      catch { throw new LobbyError(400,"Invalid lobby request."); }
      requireValue(body && typeof body === "object");
      const action = body.action;
      const now = clock();
      let room, member;
      if (action === "create" || action === "join") {
        const ip = hash(clientAddress(request) || "unknown");
        requireValue(await measure("rate",() => store.allow(action + ":" + ip, 60, action === "create" ? 5 : 12)),
          429,"Too many lobby attempts. Try again in a minute.");
        const name = typeof body.name === "string" && body.name.trim();
        requireValue(name && name.length <= 24 && !/[\x00-\x1f\x7f]/.test(name),400,"Enter a display name of 1–24 characters.");
        const user = await measure("auth",() => identify(request));
        requireValue(uuidPattern.test(user || ""),401,"Lobby sign-in failed. Try again.");
        member = createMember(name,user,now);
        if (action === "create") {
          const initial = body.board;
          requireValue(initial && typeof initial === "object" && !Array.isArray(initial));
          const entries = Object.entries(initial);
          requireValue(entries.length <= 80 && entries.every(([k,v]) => !inkKey.test(k) && validEntry(k,v)));
          requireValue(Array.from({length:8},(_,i) => initial["m:"+i+":pos"]).every(point));
          const id = randomUUID(), topic = randomUUID();
          const state = {
            host:member.id, locked:false, live, members:{[member.id]:member.record}, removed:[],
            board:Object.fromEntries(entries.map(([k,v]) => [k,{value:v,rev:0,by:member.id}])),
          };
          for (let i=0; i<12; i++) {
            const invite = code();
            if (await measure("create",() => store.create(id,invite,topic,state))) {
              return reply({...response({id,code:invite,topic,revision:0,state},member.id,-1,now),secret:member.secret});
            }
          }
          throw new LobbyError(503,"Could not reserve a lobby code. Try again.");
        }
        requireValue(typeof body.code === "string" && codePattern.test(body.code),400,"Enter a valid six-character lobby code.");
      } else {
        requireValue(["sync","kick","lock","leave","end"].includes(action));
        requireValue(uuidPattern.test(body.room || "") && uuidPattern.test(body.member || "") &&
          typeof body.secret === "string" && /^[\w-]{43}$/.test(body.secret),403,"Lobby access denied.");
        if (action === "sync" && body.edits !== undefined) {
          requireValue(Array.isArray(body.edits) && body.edits.length <= 100 &&
            body.edits.every(e => e && typeof e.key === "string" && e.key.length <= 40 &&
              e.key !== "ink:base" && e.key !== "ink:baseCourt" && validEntry(e.key,e.value) &&
              (e.expected === undefined || Number.isInteger(e.expected) && e.expected >= 0) &&
              (e.key !== "court" || typeof e.value === "boolean")) &&
            new Set(body.edits.map(e=>e.key)).size === body.edits.length,400,"Invalid board update.");
        }
        if (Object.hasOwn(body,"cursor")) requireValue(body.cursor === null || point(body.cursor));
        if (action === "lock") requireValue(typeof body.locked === "boolean");
        if (action === "kick") requireValue(uuidPattern.test(body.target || ""));
      }

      for (let retry=0; retry<10; retry++) {
        room = await measure("read",() => store.read(action === "join" ? null : body.room, action === "join" ? body.code : null));
        requireValue(room,404,"Lobby is invalid, closed, or expired.");
        const state = room.state;
        const previousTopic = room.topic;
        let id = member?.id || body.member;
        let changed = false, notify = false, activity = false, closing = false;
        const results = [];
        if (action === "join") {
          requireValue(!state.removed.includes(member.record.user),403,"You were removed from this lobby.");
          // Every tab gets its own seat. Explicitly closed tabs free a seat immediately.
          for (const [key, m] of Object.entries(state.members)) {
            if (key !== state.host && now-m.seen >= 120_000) {
              delete state.members[key];
              room.topic = randomUUID();
            }
          }
          requireValue(Object.keys(state.members).length < 4,409,"This lobby is full (4/4).");
          requireValue(!state.live || !Object.values(state.members).some(current => current.user === member.record.user),
            409,"This browser session already has a seat. Open a new tab to join again.");
          state.members[id] = member.record;
          changed = notify = activity = true;
        } else {
          const current = state.members[id];
          requireValue(current && current.proof === hash(body.secret),403,"Your lobby access has ended.");
          const isHost = id === state.host;
          if (action === "sync") {
            const edits = body.edits || [];
            const hasCursor = Object.hasOwn(body,"cursor") && !equal(current.cursor,body.cursor);
            if ((edits.length || hasCursor) && retry === 0) {
              requireValue(await measure("rate",() => store.allow("update:" + id, 5, 80)),429,"Board updates are arriving too quickly.");
            }
            const mayEdit = isHost || !state.locked;
            const courtMatches = body.court === state.board.court?.value;
            const touchesCourt = edits.some(edit => edit.key === "court");
            const courtEdit = edits.find(edit => edit.key === "court");
            const canTurn = !touchesCourt || courtMatches &&
              (courtEdit.expected === undefined || state.board.court?.rev === courtEdit.expected);
            const nextRevision = room.revision + 1;
            for (const edit of edits) {
              const old = state.board[edit.key];
              if (!mayEdit || (!isHost && appearanceKeys.has(edit.key)) ||
                  ((!courtMatches || !canTurn) && /^(court$|a:|m:[0-7]:pos$)/.test(edit.key)) ||
                  edit.expected !== undefined && old?.rev !== edit.expected) continue;
              const value = normalizedEntry(edit.key,edit.value);
              if ((!old && value === null) || equal(old?.value,value)) continue;
              state.board[edit.key] = {value,rev:nextRevision,by:id};
              results.push({key:edit.key,rev:nextRevision,previous:old?.value ?? null});
              changed = notify = activity = true;
            }
            if (results.length) {
              const tombstones = Object.keys(state.board).filter(key => inkKey.test(key) && state.board[key].value === null);
              if (tombstones.length > 400) {
                for (const key of tombstones) if (state.board[key].rev < nextRevision) delete state.board[key];
                state.floor = nextRevision;
              }
              requireValue(Object.keys(state.board).length <= 2500 && JSON.stringify(state.board).length <= 1_650_000,
                413,"This lobby reached its drawing storage limit. Clear drawings or start a new lobby.");
            }
            if (hasCursor) {
              current.cursor = body.cursor;
              current.cursorUntil = now+3000;
              changed = notify = true;
            }
            if (changed || now-current.seen >= heartbeatMs) { current.seen = now; changed = true; }
          } else {
            requireValue(action === "leave" || isHost,403,"Only the host can do that.");
            if (action === "kick") {
              requireValue(body.target !== state.host && state.members[body.target],400,"Participant is no longer in this lobby.");
              if (state.removed.length < 256) state.removed.push(state.members[body.target].user);
              delete state.members[body.target];
              room.code = code();
              room.topic = randomUUID();
            }
            if (action === "lock" && state.locked !== body.locked) {
              state.locked = body.locked;
              if (state.live) room.topic = randomUUID();
            }
            if (action === "leave" && !isHost) {
              delete state.members[id];
              room.topic = randomUUID();
            }
            closing = action === "end" || (action === "leave" && isHost);
            changed = notify = activity = true;
          }
        }
        if (changed) {
          if (!await measure("write",() => store.write(room,{activity,notify,closing}))) continue;
          room.revision++;
          if (state.live && (previousTopic !== room.topic || closing)) {
            await measure("signal",() => signal(previousTopic,room.revision));
          }
        }
        if (closing || action === "leave") return reply({closed:true});
        return reply({...response(room,id,action === "sync" ? body.since : -1,now),
          results, ...(member ? {secret:member.secret} : {})});
      }
      throw new LobbyError(503,"The board is busy. Reconnecting.");
    } catch (error) {
      if (!(error instanceof LobbyError)) console.error("Maps lobby request failed",error?.code || error?.name);
      return Response.json({error:error instanceof LobbyError ? error.message : "Multiplayer is temporarily unavailable."},
        {status:error instanceof LobbyError ? error.status : 503,headers:{"Cache-Control":"no-store"}});
    }
  };
}
