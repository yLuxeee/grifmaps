import {filmData,decode,hasGrifballLoadouts} from "./replay-model.mjs";

self.onmessage=async ({data:{id,parts,asset,version,checkRules}})=>{
  try{
    const t=performance.now();
    const {instance}=await WebAssembly.instantiate(await (await fetch("/film.wasm")).arrayBuffer());
    const wasm=instance.exports;
    const length=parts.reduce((n,p)=>n+12+p.bytes.byteLength,0);
    if(length>48000000)throw Error();
    let pos=wasm.allocate(length);
    const buf=new DataView(wasm.memory.buffer);
    for(const {index,kind,bytes} of parts){
      for(const n of [index,kind,bytes.byteLength]){buf.setUint32(pos,n,true);pos+=4}
      new Uint8Array(buf.buffer,pos,bytes.byteLength).set(new Uint8Array(bytes));
      pos+=bytes.byteLength;
    }
    parts.length=0;
    const size=wasm.decode();
    if(!size||size>128000000)throw Error();
    const decoded=performance.now();
    self.postMessage({stage:"Processing replay telemetry…"});
    const film=JSON.parse(new TextDecoder().decode(new Uint8Array(wasm.memory.buffer,wasm.output(),size)));
    if(film.header.map_asset_id!==asset||film.header.map_version_id!==version)
      return self.postMessage({error:"The film does not match the requested court version."});
    const compact={...filmData(film),id};
    if(checkRules&&!hasGrifballLoadouts(film,compact))
      return self.postMessage({error:"Film decoded, but this custom Sigma mode lacks confirmed Grifball loadouts and ball possession. Replay unavailable."});
    const model=decode(compact);
    const metrics={decodeMs:Math.round(decoded-t),convertMs:Math.round(performance.now()-decoded),wasmBytes:wasm.memory.buffer.byteLength};
    self.postMessage({model,metrics});
  }catch(e){
    self.postMessage({error:/^(This experiment|Missing movement|Team changes|Too little)/.test(e.message)?e.message:"Film decoding failed. This film may be incomplete, unsupported or too large for this browser."});
  }
};
