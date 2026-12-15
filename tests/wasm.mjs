import {readFileSync,readdirSync} from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {decode} from "../public/replay-model.mjs";

export async function verifyFilm({evaluate,send}){
  const dir=path.resolve(process.env.BINARY_FILM);
  const {MatchId:id,MatchInfo:{MapVariant:{AssetId:asset,VersionId:version}}}=JSON.parse(readFileSync(path.join(dir,"match-metadata.json")));
  const files=readdirSync(dir).filter(n=>/^filmChunk\d+$/.test(n)).sort((a,b)=>Number(a.slice(9))-Number(b.slice(9))).map(n=>path.join(dir,n));
  await evaluate('document.body.insertAdjacentHTML("beforeend","<input id=chunks type=file multiple>")');
  const {root}=await send("DOM.getDocument");
  const {nodeId}=await send("DOM.querySelector",{nodeId:root.nodeId,selector:"#chunks"});
  await send("DOM.setFileInputFiles",{nodeId,files});
  const result=await evaluate(`(async()=>{
    const worker=new Worker('/film-worker.mjs',{type:'module'});
    const parts=await Promise.all([...chunks.files].map(async(f,index)=>({index,kind:index===0?1:index===chunks.files.length-1?3:2,bytes:await f.arrayBuffer()})));
    let ticks=0;const timer=setInterval(()=>ticks++,50);
    const value=await new Promise(resolve=>{
      worker.onmessage=({data})=>{if(!data.stage)resolve(data)};
      worker.onerror=()=>resolve({error:"Worker failed"});
      worker.postMessage({... ${JSON.stringify({id,asset,version})},checkRules:true,parts},parts.map(p=>p.bytes));
    });
    clearInterval(timer);worker.terminate();
    if(value.error)return value;
    const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value.model,(k,v)=>(k==="speed"||k==="yaw")&&v!=null?Number(v.toFixed(8)):v)));
    return {hash:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''),ticks,...value.metrics};
  })()`);
  console.log(result);
  assert.ok(!result.error);
  const native=decode(JSON.parse(readFileSync(path.join(dir,"replay.json"))));
  native.id=id;
  assert.equal(result.hash,createHash("sha256").update(JSON.stringify(native,(k,v)=>(k==="speed"||k==="yaw")&&v!=null?Number(v.toFixed(8)):v)).digest("hex"));
}
