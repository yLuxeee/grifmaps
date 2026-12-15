  const base="https://login.microsoftonline.com/consumers/oauth2/v2.0/";
  async function post(request,stage,url,fields,form=false) {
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

export async function start(client,request=fetch){
  const device=await post(request,"Microsoft device authorization",base+"devicecode",
    {client_id:client,scope:"XboxLive.signin"},true);
  if(!device.device_code||!/^[-A-Z0-9]{6,16}$/.test(device.user_code)||!(device.expires_in>0))
    throw Error("Invalid Microsoft device response.");
  return device;
}
export async function poll(client,device,request=fetch,update=()=>{}){
    const grant=await post(request,"Microsoft sign-in",base+"token",{client_id:client,
      device_code:device.device_code,grant_type:"urn:ietf:params:oauth:grant-type:device_code"},true);
    if(grant.error) return grant;
    if(!grant.access_token) throw Error("Microsoft sign-in incomplete.");
    update("Microsoft approved. Connecting to Xbox…");
    const user=await post(request,"Xbox sign-in","https://user.auth.xboxlive.com/user/authenticate",{
      RelyingParty:"http://auth.xboxlive.com",TokenType:"JWT",
      Properties:{AuthMethod:"RPS",SiteName:"user.auth.xboxlive.com",RpsTicket:"d="+grant.access_token}});
    if(!user.Token) throw Error("Xbox profile authorization required.");
    const ticket=await post(request,"Xbox title authorization","https://xsts.auth.xboxlive.com/xsts/authorize",{
      RelyingParty:"https://prod.xsts.halowaypoint.com/",TokenType:"JWT",
      Properties:{SandboxId:"RETAIL",UserTokens:[user.Token]}});
    if(!ticket.Token) throw Error("Xbox did not authorize Halo.");
    update("Xbox approved. Connecting to Halo…");
    const result=await post(request,"Halo authorization","https://settings.svc.halowaypoint.com/spartan-token",{
      Audience:"urn:343:s3:services",MinVersion:"4",Proof:[{Token:ticket.Token,TokenType:"Xbox_XSTSv3"}]});
    if(!result.SpartanToken) throw Error("Halo access unavailable.");
    return {token:result.SpartanToken,expires:Date.parse(result.ExpiresUtc?.ISO8601Date)};
}
