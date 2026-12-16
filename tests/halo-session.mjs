import assert from "node:assert/strict";
import {createCipheriv,randomBytes} from "node:crypto";

// An isolated local Next server uses an ephemeral test key. No Microsoft
// account or working Halo token is used, and no test hook ships in the API.
export async function checkSession({send,evaluate}){
  const url=new URL(process.env.BOARD_TEST_URL);
  const post=op=>evaluate(`(async()=>{
    const r=await fetch("/api/maps/theater",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({op:"${op}",id:"00000000-0000-4000-8000-000000000000"})});
    return [r.status,r.headers.get("cache-control"),Object.keys(await r.json())];
  })()`);
  const denied=async()=>assert.deepEqual(await post("match"),[401,"private, no-store",["error"]]);
  await denied();
  if(process.env.CHECK_HALO_SESSION==="anonymous"){
    console.log("Clean profile denied an authenticated import.");
    return;
  }
  assert.equal(url.hostname,"127.0.0.1");
  const secret=Buffer.from(process.env.GRIF_TEST_KEY,"hex");
  async function fixture(ttl,host=url.host){
    const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",secret,iv);
    c.setAAD(Buffer.from(host+"|session"));
    const bytes=Buffer.concat([c.update(JSON.stringify({token:"fixture",sessionId:"local",until:Date.now()+ttl})),c.final()]);
    const value=Buffer.concat([iv,c.getAuthTag(),bytes]).toString("base64url");
    await send("Network.setCookie",{name:"gm-session0",value,url:url.href,path:"/",httpOnly:true,sameSite:"Strict"});
  }
  await fixture(-1000);await denied();
  await fixture(60000,"other.invalid");await denied();
  await fixture(60000);
  assert.deepEqual(await post("begin"),[200,"private, no-store",["ready"]]);
  assert.equal(await evaluate('document.cookie.includes("gm-session")'),false);
  await evaluate("openReplay.click()");
  for(let i=0;i<80&&!await evaluate('!!document.querySelector("#rpLogout")');i++)await new Promise(r=>setTimeout(r,50));
  await evaluate("rpLogout.click()");
  for(let i=0;i<80&&!await evaluate('rpStatus.value.includes("disconnected")');i++)await new Promise(r=>setTimeout(r,50));
  assert.ok(await evaluate('rpStatus.value.includes("disconnected")'));
  await denied();
  console.log("Ephemeral session accepted, expired and wrong-host cookies denied, HttpOnly and UI disconnect verified.");
}
