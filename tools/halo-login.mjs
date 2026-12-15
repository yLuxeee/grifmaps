import {setTimeout as wait} from "node:timers/promises";

// Single import only. Do not request offline access or persist any credentials.
export async function login(client, prompt, request=fetch, sleep=wait, update=()=>{}) {
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(client||""))
    throw Error("Set HALO_CLIENT_ID to your registered Microsoft public application ID.");
  const base="https://login.microsoftonline.com/consumers/oauth2/v2.0/";
  async function post(stage,url,fields,form=false) {
    const res=await request(url,{method:"POST",redirect:"manual",signal:AbortSignal.timeout(20000),
      headers:form?{}:{"Accept":"application/json","Content-Type":"application/json; charset=utf-8",...(url.includes(".xboxlive.com/")?{"x-xbl-contract-version":"1"}:{})},
      body:form?new URLSearchParams(fields):JSON.stringify(fields)}).catch(e=>{
        throw Error(stage+" connection failed: "+(e.cause?.code||e.name));
      });
    if(!res.ok){
      const body=await res.json().catch(()=>({}));
      const {error,error_codes,XErr}=body||{};
      if(url===base+"token"&&res.status===400&&["authorization_pending","slow_down"].includes(error)) return {error};
      const details=[/^[a-z_]{2,48}$/.test(error)?error:null,
        ...(Array.isArray(error_codes)?error_codes.filter(Number.isSafeInteger).map(n=>"AADSTS"+n):[]),
        Number.isSafeInteger(XErr)?"XErr "+XErr:null].filter(Boolean);
      throw Error(stage+" failed (HTTP "+res.status+") "+details.join(" "));
    }
    const bytes=new Uint8Array(await res.arrayBuffer());
    const encoding=bytes[0]===255&&bytes[1]===254?"utf-16le":bytes[0]===254&&bytes[1]===255?"utf-16be":"utf-8";
    try{return JSON.parse(new TextDecoder(encoding).decode(bytes))}
    catch{
      const type=res.headers.get("content-type")?.split(";")[0];
      const format=["application/json","application/octet-stream","text/plain","application/xml","text/xml","text/html","application/x-bond"].includes(type)?type:"unknown";
      throw Error(stage+" returned invalid JSON (HTTP "+res.status+", "+format+", "+bytes.length+" bytes).");
    }
  }
  const device=await post("Microsoft device authorization",base+"devicecode",
    {client_id:client,scope:"XboxLive.signin"},true);
  if(!device.device_code||!/^[-A-Z0-9]{6,16}$/.test(device.user_code)||!(device.expires_in>0))
    throw Error("Invalid Microsoft device response.");
  const until=Date.now()+device.expires_in*1000;
  prompt(device.user_code,until,device.verification_uri);
  let delay=Math.max(5,Number(device.interval)||5);
  let confirmed=false;
  while(Date.now()+delay*1000<until){
    await sleep(delay*1000);
    const grant=await post("Microsoft sign-in",base+"token",{client_id:client,
      device_code:device.device_code,grant_type:"urn:ietf:params:oauth:grant-type:device_code"},true);
    if(grant.error==="slow_down") delay+=5;
    if(grant.error) {
      if(!confirmed) console.log("Microsoft polling active:",grant.error,Math.floor((until-Date.now())/1000),"seconds remaining");
      confirmed=true;
      continue;
    }
    if(!grant.access_token) break;
    update("Microsoft approved. Connecting to Xbox…");
    const user=await post("Xbox sign-in","https://user.auth.xboxlive.com/user/authenticate",{
      RelyingParty:"http://auth.xboxlive.com",TokenType:"JWT",
      Properties:{AuthMethod:"RPS",SiteName:"user.auth.xboxlive.com",RpsTicket:"d="+grant.access_token}});
    if(!user.Token) throw Error("Xbox profile authorization required.");
    const ticket=await post("Xbox title authorization","https://xsts.auth.xboxlive.com/xsts/authorize",{
      RelyingParty:"https://prod.xsts.halowaypoint.com/",TokenType:"JWT",
      Properties:{SandboxId:"RETAIL",UserTokens:[user.Token]}});
    if(!ticket.Token) throw Error("Xbox did not authorize Halo.");
    update("Xbox approved. Connecting to Halo…");
    const result=await post("Halo authorization","https://settings.svc.halowaypoint.com/spartan-token",{
      Audience:"urn:343:s3:services",MinVersion:"4",Proof:[{Token:ticket.Token,TokenType:"Xbox_XSTSv3"}]});
    if(!result.SpartanToken) throw Error("Halo access unavailable.");
    return result.SpartanToken;
  }
  throw Error("Sign-in expired. Start again.");
}
