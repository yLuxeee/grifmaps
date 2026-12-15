import assert from "node:assert/strict";
import {login} from "../tools/halo-login.mjs";

const id="11111111-1111-1111-1111-111111111111";
const delays=[], hosts=[];
const responses=[
  [200,{device_code:"fixture",user_code:"EXAMPLE",expires_in:90,interval:5}],
  [400,{error:"authorization_pending"}],[400,{error:"slow_down"}],
  [200,{access_token:"fixture"}],[200,{Token:"user"}],
  [200,{Token:"ticket"}],[200,{SpartanToken:"result"}]
];
const result=await login(id,code=>assert.equal(code,"EXAMPLE"),async(url,options)=>{
  assert.equal(options.redirect,"manual");
  hosts.push(new URL(url).hostname);
  const [status,body]=responses.shift();
  if(url.endsWith("/spartan-token")){
    assert.equal(options.headers.Accept,"application/json");
    return new Response(Buffer.from("\uFEFF"+JSON.stringify(body),"utf16le"),{status:201});
  }
  return Response.json(body,{status});
},async delay=>delays.push(delay));
assert.equal(result,"result");
assert.deepEqual(delays,[5000,5000,10000]);
assert.deepEqual(hosts.slice(4),["user.auth.xboxlive.com","xsts.auth.xboxlive.com","settings.svc.halowaypoint.com"]);
await assert.rejects(login(id,()=>{},async()=>Response.json({error:"private payload"},{status:403})),
  e=>e.message.includes("403")&&!e.message.includes("private payload"));
console.log("Passed simulated sign-in sequencing, backoff and error redaction.");
