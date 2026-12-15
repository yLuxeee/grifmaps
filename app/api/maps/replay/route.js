import {gamesFromSeries} from "../../../../public/replay-model.mjs";

export const dynamic="force-dynamic";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

// Only retrieve a game listed in the requested public AGLA series. Never relay cookies,
// credentials, arbitrary URLs, redirects or upstream error bodies.
async function read(path,signal) {
  const res=await fetch("https://api.lateleague.org/api/agla/public/"+path,
    {signal,cache:"no-store",redirect:"error"});
  if (!res.ok) throw Object.assign(Error(),{status:res.status});
  const chunks=[];
  let size=0;
  for await (const chunk of res.body) {
    if ((size+=chunk.length)>4000000) throw Object.assign(Error(),{status:413});
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}
export async function GET(request) {
  const params=new URL(request.url).searchParams,series=params.get("series"),id=params.get("id");
  if (!/^season\d{1,3}\/(?:pro\/|am\/)?\d{1,5}$/.test(series) || request.headers.get("sec-fetch-site")==="cross-site")
    return reply({error:"Choose a public AGLA match."},400);
  try {
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(18000)]);
    const games=gamesFromSeries(await read("series/"+series,signal));
    const candidates=games.filter(g=>id?g.id===id:g.number===Number(series.split("/").at(-1)));
    if (candidates.length!==1) return reply({error:"No unique game. Enter its Halo match ID with the series URL."},404);
    const game=candidates[0];
    if (!/sigma/i.test(game.map)) return reply({error:"Only Sigma Stadium is calibrated for this experiment."},422);
    const {lives,carries,partCount}=await read("replays/"+game.game+"?part=1",signal);
    if (partCount>1) return reply({error:"This replay is split into multiple parts. Import a complete local film instead."},422);
    const output=JSON.stringify({...game,lives,carries});
    if (Buffer.byteLength(output)>4000000) return reply({error:"Replay too large. Import locally."},413);
    return new Response(output,{headers:{"Content-Type":"application/json","Cache-Control":"private, no-store"}});
  } catch(err) {
    const status=err.status;
    const error=({404:"No saved replay found for this game.",422:"Not enough readable movement.",
      413:"Replay too large. Import locally.",429:"Replay service rate limit reached. Try again later."})[status];
    return reply({error:error||"LateLeague replay service unavailable. Try later or open a local file."},error?status:502);
  }
}
