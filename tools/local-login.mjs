import {createServer} from "node:http";
import {once} from "node:events";

export async function localLogin(){
  let state={status:"Contacting Microsoft…"},host;
  const server=createServer((req,res)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    if(req.headers.host!==host || req.method!=="GET" ||
      (req.url!=="/"&&!["none","same-origin"].includes(req.headers["sec-fetch-site"]||"none"))){
      res.writeHead(403);return res.end();
    }
    if(req.url==="/status"){
      res.writeHead(200,{"Content-Type":"application/json"});
      return res.end(JSON.stringify(state.until<=Date.now()?{status:"Code expired."}:state));
    }
    if(req.url==="/page.js"){
      res.writeHead(200,{"Content-Type":"text/javascript"});
      return res.end(`
        const el=id=>document.getElementById(id);
        let expiry;
        async function refresh(){
          try{
            const s=await (await fetch('/status',{cache:'no-store'})).json();
            el('status').textContent=s.status;
            el('details').hidden=!s.code;
            el('code').textContent=s.code||'';
            if(s.code){
              el('url').href=el('url').textContent=s.uri;
              el('time').textContent=new Date(s.until).toLocaleTimeString();
              clearTimeout(expiry);
              expiry=setTimeout(()=>{el('details').hidden=true;el('code').textContent=''},Math.max(0,s.until-Date.now()));
            }
            if(!s.done)setTimeout(refresh,2000);
          }catch{el('details').hidden=true;el('status').textContent='Local importer disconnected.'}
        }
        refresh();
      `);
    }
    if(req.url!=="/"){res.writeHead(404);return res.end()}
    res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});
    res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Grifmaps | Match Replay</title>
      <style>body{background:#0c1425;color:#eef4ff;font:17px/1.6 system-ui;margin:10vh auto;padding:20px;max-width:510px}main{background:#172337;border:1px solid #344664;border-radius:18px;padding:28px}a,small{color:#99caff}h1{margin:8px 0}strong{display:block;font: bold 32px monospace;letter-spacing:3px;color:#ffdb68;user-select:all;margin:18px 0}#status{border-top:1px solid #44536a;padding-top:16px}</style>
      <main><small>GRIFMAPS &nbsp; / &nbsp; MATCH REPLAY</small><h1>Microsoft sign-in</h1>
      <section id="details" hidden>Open <a id="url" target="_blank" rel="noopener noreferrer"></a> and enter this code privately.
      <strong id="code"></strong>Expires at <span id="time"></span> local time.
      <p>Verify the app before approving. Use your Xbox-linked account.</p></section>
      <div id="status" role="status">Connecting…</div></main><script src="/page.js"></script>`);
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  host="127.0.0.1:"+server.address().port;
  console.log("Local sign-in http://"+host+"/");
  return {
    prompt(code,until,uri){
      if(!["https://www.microsoft.com/link","https://microsoft.com/devicelogin","https://www.microsoft.com/devicelogin"].includes(uri)) throw Error("Unexpected verification URL.");
      state={code,until,uri,status:"Waiting for Microsoft approval…"};
    },
    update(status){state={status}},
    finish(status){state={status,done:true};setTimeout(()=>server.close(),120000)}
  };
}
