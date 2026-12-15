// Optional local-only downloader. Never put a token in the browser, URL or command line.
import {mkdir,writeFile,readFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {login} from "./halo-login.mjs";
import path from "node:path";
import {source,decode,filmData} from "../public/replay-model.mjs";

import {localLogin} from "./local-login.mjs";
let page;
async function main() {
  const [link,directory,checkout,...alternates]=process.argv.slice(2);
  const {id}=source(link||"");
  if(!id||!directory) throw Error("Usage: node tools/theater.mjs <match ID or HaloQuery URL> <new directory>");
  if(!process.env.HALO_SPARTAN_TOKEN) page=await localLogin();
  const token=process.env.HALO_SPARTAN_TOKEN||await login(process.env.HALO_CLIENT_ID,page.prompt,fetch,undefined,page.update);
  page?.update("Halo signed in. Requesting Theater film…");
  delete process.env.HALO_SPARTAN_TOKEN;
  console.log("Microsoft, Xbox and Halo authorization complete.");
  for(const candidate of [id,...alternates.map(a=>source(a).id)]){
    if(!candidate) throw Error("Expected Halo ID.");
    try {
      return await download(candidate, candidate===id?directory:directory+"-"+candidate,checkout,token);
    } catch(e){
      if(!e.unavailable) throw e;
      console.log(candidate,e.message);
    }
  }
  throw Error("Film unavailable for the requested matches.");
}

async function download(id,directory,checkout,token){
  page?.update("Halo authorized. Checking "+id);
  const started=performance.now();
  const get=async (url,stage="Film chunk")=>{
    const res=await fetch(url,{headers:{"x-343-authorization-spartan":token,Accept:stage==="Film chunk"?"*/*":"application/json"},redirect:"manual",signal:AbortSignal.timeout(45000)})
      .catch(e=>{throw Error(stage+" connection failed: "+(e.cause?.code||e.name))});
    if(stage!=="Film chunk") console.log(stage,id,res.status,res.headers.get("content-type"));
    if(stage==="Film manifest"&&[204,404,410].includes(res.status))
      throw Object.assign(Error("No film (HTTP "+res.status+")"),{unavailable:true});
    if(!res.ok) throw Error(({401:"Sign-in required or expired.",403:"Film access denied.",404:"Film missing or expired.",
      410:"Film unavailable.",429:"Rate limited. Try later."})[res.status]||"Halo service returned "+res.status);
    return res;
  };
  const response=await get("https://discovery-infiniteugc.svc.halowaypoint.com/hi/films/matches/"+id+"/spectate","Film manifest");
  const raw=await response.text();
  if(!raw.trim()||raw.trim()==="null") throw Object.assign(Error("Empty manifest"),{unavailable:true});
  let manifest;
  try{manifest=JSON.parse(raw)}catch{throw Error("Film manifest invalid JSON, HTTP "+response.status)}
  if(!manifest?.CustomData?.Chunks?.length) throw Object.assign(Error("Manifest lacks replay chunks"),{unavailable:true});
  if(!URL.canParse(manifest.BlobStoragePathPrefix)) throw Error("Film manifest lacks a valid storage URL.");
  const prefix=new URL(manifest.BlobStoragePathPrefix);
  console.log("Film version",Number(manifest.CustomData.FilmMajorVersion),"chunks",manifest.CustomData.Chunks.length,"storage path segments",prefix.pathname.split("/").filter(Boolean).length);
  if(prefix.origin!=="https://blobs-infiniteugc.svc.halowaypoint.com"||prefix.username||prefix.password||
     !/^\/ugcstorage\/film\/[a-f\d-]+\/[a-f\d-]+\/?$/i.test(prefix.pathname)||prefix.search||prefix.hash)
    throw Error("Unsupported film storage location.");
  const chunks=manifest.CustomData?.Chunks;
  if(!Array.isArray(chunks)||!chunks.length||chunks.length>1024||chunks.some(c=>
    !Number.isSafeInteger(c.Index)||c.Index<0||!Number.isSafeInteger(c.ChunkSize)||c.ChunkSize<1||
    c.ChunkSize>32000000||!["filmChunk"+c.Index,"/filmChunk"+c.Index].includes(c.FileRelativePath))||
    chunks.reduce((total,c)=>total+c.ChunkSize,0)>256000000) throw Error("Invalid or oversized manifest.");
  if(new Set(chunks.map(c=>c.Index)).size!==chunks.length) throw Error("Duplicate film chunks.");
  const stats=await (await get("https://halostats.svc.halowaypoint.com/hi/matches/"+id+"/stats","Match metadata")).json().catch(()=>{throw Error("Match metadata invalid JSON.")});
  if(stats.MatchId?.toLowerCase()!==id) throw Error("Match metadata mismatch.");
  await mkdir(directory,{mode:0o700});
  await writeFile(path.join(directory,"match-metadata.json"),JSON.stringify(stats),{flag:"wx",mode:0o600});
  for(const [i,c] of chunks.entries()) {
    const name="filmChunk"+c.Index;
    const url=prefix.origin+prefix.pathname.replace(/\/$/,"")+"/"+name;
    const bytes=new Uint8Array(await (await get(url)).arrayBuffer());
    if(bytes.length!==c.ChunkSize) throw Error("Incomplete chunk. Discard this partial recording.");
    await writeFile(path.join(directory,name),bytes,{flag:"wx",mode:0o600});
    page?.update("Signed in. Downloaded "+(i+1)+" of "+chunks.length+" chunks.");
    console.log("Saved "+(i+1)+" of "+chunks.length);
  }
  console.log("Download complete in",Math.round(performance.now()-started),"ms");
  if(!checkout) return;
  const output=path.resolve(directory,"replay.json");
  page?.update("Film downloaded. Decoding locally…");
  const begin=performance.now();
  try {
    execFileSync(process.execPath,[fileURLToPath(new URL("./decode-film.mjs",import.meta.url)),checkout,directory,output],{stdio:"inherit"});
  } catch { throw Error("Decode failed. Raw film retained for retry."); }
  const loaded=performance.now();
  const compact={...filmData(JSON.parse(await readFile(output,"utf8"))),id};
  const model=decode(compact);
  await writeFile(path.join(directory,"grifmaps.json"),JSON.stringify(compact),{flag:"wx",mode:0o600});
  console.log("Decode (including Cargo startup)",Math.round(loaded-begin),"ms. Index",Math.round(performance.now()-loaded),"ms.",model.count,"samples. Open replay.json in Match Replay.");
}
main().then(()=>page?.finish("Import complete.")).catch(e=>{
  page?.finish(/^(Microsoft|Xbox|Halo|Film|Sign-in|Rate limited|Unsupported film|Decode failed|Invalid or oversized)/.test(e.message)?e.message:"Import stopped. Check local diagnostics.");
  console.error(e instanceof TypeError||e instanceof SyntaxError?
    [e.name,e.code,e.stack?.split("\n").slice(1).find(line=>line.includes("tools/"))?.match(/[\w-]+\.mjs:\d+:\d+/)?.[0]]:e.message);
  process.exitCode=1;
});
