import {start,poll} from "../lib/halo/auth.mjs";
import {setTimeout as wait} from "node:timers/promises";

// Single import only. Do not request offline access or persist any credentials.
export async function login(client, prompt, request=fetch, sleep=wait, update=()=>{}) {
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(client||""))
    throw Error("Set HALO_CLIENT_ID to your registered Microsoft public application ID.");
  const device=await start(client,request);
  const until=Date.now()+device.expires_in*1000;
  prompt(device.user_code,until,device.verification_uri);
  let delay=Math.max(5,Number(device.interval)||5);
  let confirmed=false;
  while(Date.now()+delay*1000<until){
    await sleep(delay*1000);
    const grant=await poll(client,device,request,update);
    if(grant.error==="slow_down") delay+=5;
    if(grant.error) {
      if(!confirmed) console.log("Microsoft polling active:",grant.error,Math.floor((until-Date.now())/1000),"seconds remaining");
      confirmed=true;
      continue;
    }
    return grant.token;
  }
  throw Error("Sign-in expired. Start again.");
}
