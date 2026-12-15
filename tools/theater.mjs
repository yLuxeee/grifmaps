// Optional local-only downloader. Never put a token in the browser, URL or command line.
import {mkdir,writeFile} from "node:fs/promises";
import path from "node:path";
import {source} from "../public/replay-model.mjs";

async function main() {
  const [link,directory]=process.argv.slice(2);
  const {id}=source(link||"");
  if(!id||!directory) throw Error("Usage: node tools/theater.mjs <match ID or HaloQuery URL> <new directory>");
  const token=process.env.HALO_SPARTAN_TOKEN;
  if(!token) throw Error("No local Halo credential. Use your own authorized client or open an existing decoded film.");
  const get=async url=>{
    const res=await fetch(url,{headers:{"x-343-authorization-spartan":token},redirect:"error",signal:AbortSignal.timeout(45000)});
    if(!res.ok) throw Error(({401:"Sign-in required or expired.",403:"Film access denied.",404:"Film missing or expired.",
      410:"Film unavailable.",429:"Rate limited. Try later."})[res.status]||"Halo service returned "+res.status);
    return res;
  };
  const manifest=await (await get("https://discovery-infiniteugc.svc.halowaypoint.com/hi/films/matches/"+id+"/spectate")).json();
  const prefix=new URL(manifest.BlobStoragePathPrefix);
  if(prefix.origin!=="https://blobs-infiniteugc.svc.halowaypoint.com"||prefix.username||prefix.password||
     !/^\/ugcstorage\/film\/[a-f\d-]+\/[a-f\d-]+\/?$/i.test(prefix.pathname)||prefix.search||prefix.hash)
    throw Error("Unsupported film storage location.");
  const chunks=manifest.CustomData?.Chunks;
  if(!Array.isArray(chunks)||!chunks.length||chunks.length>1024||chunks.some(c=>
    !Number.isSafeInteger(c.Index)||c.Index<0||!Number.isSafeInteger(c.ChunkSize)||c.ChunkSize<1||
    c.ChunkSize>32000000||!["filmChunk"+c.Index,"/filmChunk"+c.Index].includes(c.FileRelativePath))||
    chunks.reduce((total,c)=>total+c.ChunkSize,0)>256000000) throw Error("Invalid or oversized manifest.");
  await mkdir(directory,{mode:0o700});
  for(const [i,c] of chunks.entries()) {
    const name="filmChunk"+c.Index;
    const url=prefix.origin+prefix.pathname.replace(/\/$/,"")+"/"+name;
    const bytes=new Uint8Array(await (await get(url)).arrayBuffer());
    if(bytes.length!==c.ChunkSize) throw Error("Incomplete chunk. Discard this partial recording.");
    await writeFile(path.join(directory,name),bytes,{flag:"wx",mode:0o600});
    console.log("Saved "+(i+1)+" of "+chunks.length);
  }
  console.log("Complete. Use libfilmshell's json example on the new folder.");
}
main().catch(e=>{
  console.error(e instanceof TypeError||e instanceof SyntaxError?"Could not retrieve a supported Halo film.":e.message);
  process.exitCode=1;
});
