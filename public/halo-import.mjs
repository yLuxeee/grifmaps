export async function action(op,signal,id,index){
  let res;
  try{
    res=await fetch("/api/maps/theater",{method:"POST",cache:"no-store",redirect:"error",signal,
      headers:{"Content-Type":"application/json"},body:JSON.stringify({op,id,index})});
  }catch{throw Error("Connection interrupted. Retry the import.")}
  if(res.ok&&op==="chunk")return res.arrayBuffer();
  const body=await res.json().catch(()=>null);
  if(!res.ok||!body)throw Error(body?.error||"Theater service unavailable. Try again later.");
  return body;
}

function delay(ms,signal){
  return new Promise((resolve,reject)=>{
    const abort=()=>{clearTimeout(timer);reject(signal.reason)};
    const timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve()},ms);
    signal.addEventListener("abort",abort,{once:true});
  });
}

export async function importHalo(id,signal,status,get){
  const started=performance.now();
  status("Authenticating with Microsoft…");
  let auth=await action("begin",signal);
  if(!auth.ready){
    const until=Date.now()+auth.expires*1000;
    get("Code").textContent=auth.code;
    get("Expiry").textContent=new Date(until).toLocaleTimeString();
    get("Auth").hidden=false;
    status("Waiting for Microsoft approval…");
    while(!auth.ready){
      await delay(auth.delay*1000,signal);
      if(Date.now()>=until)throw Error("Sign-in expired. Import again.");
      auth=await action("poll",signal);
    }
    get("Code").textContent="";
    get("Auth").hidden=true;
  }
  const signed=performance.now();
  status("Retrieving match information…");
  const meta=await action("match",signal,id);
  status("Checking Theater film availability…");
  const {parts,total}=await action("manifest",signal,id);
  const startDownload=performance.now();
  let next=0,done=0;
  async function run(){
    while(next<parts.length){
      const p=parts[next++];
      p.bytes=await action("chunk",signal,id,p.index);
      if(p.bytes.byteLength!==p.size)throw Error("Incomplete film download. Retry the import.");
      done+=p.size;
      status("Downloading Theater film · "+Math.floor(100*done/total)+"%");
    }
  }
  await Promise.all([run(),run(),run()]);
  status("Decoding Theater film on this device…");
  const metrics={authMs:Math.round(signed-started),downloadMs:Math.round(performance.now()-startDownload),bytes:total};
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL("./film-worker.mjs",import.meta.url),{type:"module"});
    function finish(error,result){
      worker.terminate();clearTimeout(timer);
      signal.removeEventListener("abort",abort);
      if(error)reject(error);else resolve(result);
    }
    const abort=()=>finish(signal.reason);
    const timer=setTimeout(()=>finish(Error("Decoding timed out. Try a desktop browser.")),180000);
    signal.addEventListener("abort",abort,{once:true});
    worker.onmessage=({data})=>{
      if(data.stage)return status(data.stage);
      if(data.error)return finish(Error(data.error));
      finish(null,{model:data.model,metrics:{...metrics,...data.metrics}});
    };
    worker.onerror=()=>finish(Error("Browser decoder stopped. Check available memory and WebAssembly support."));
    worker.postMessage({id,...meta,parts},parts.map(p=>p.bytes));
  });
}
