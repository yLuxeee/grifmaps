import {randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {NextResponse} from "next/server";
import {start,poll} from "../../../../lib/halo/auth.mjs";
import {uuid,plan,validateMatch,fail} from "../../../../lib/halo/film.mjs";

export const runtime="nodejs";
const client="f581ed6c-edeb-4efb-a3f8-08c9fcb5981c";
const headers={"Cache-Control":"private, no-store","Cross-Origin-Resource-Policy":"same-origin","X-Content-Type-Options":"nosniff"};
const json=(body,status=200)=>NextResponse.json(body,{status,headers});
const limits=new Map();
function rate(req,op){
  const ip=req.headers.get("x-vercel-forwarded-for")||"local";
  const key=ip+":"+op;
  const now=Date.now();
  const bucket=limits.get(key);
  if(!bucket||now>=bucket.until){
    if(limits.size>=5000)limits.delete(limits.keys().next().value);
    limits.set(key,{until:now+60000,n:1});
  }else if(++bucket.n>({begin:6,poll:16,match:12,manifest:12,chunk:400}[op]||20))
    fail("Too many requests. Wait a minute and try again.",429);
}

function cookies(req){
  const key=process.env.HALO_SESSION_KEY;
  if(!/^[a-f0-9]{64}$/i.test(key||""))fail("Halo sign-in is not configured on this deployment.",503);
  const secret=Buffer.from(key,"hex");
  const secure=process.env.VERCEL==="1"||req.nextUrl.protocol==="https:";
  const name=(type,i)=>(secure?"__Host-":"")+"gm-"+type+i;
  const aad=type=>Buffer.from(req.headers.get("host")+"|"+type);
  function put(response,type,value,seconds=0){
    let encoded="";
    if(value){
      const iv=randomBytes(12),c=createCipheriv("aes-256-gcm",secret,iv);
      c.setAAD(aad(type));
      const bytes=Buffer.concat([c.update(JSON.stringify({...value,until:Date.now()+seconds*1000})),c.final()]);
      encoded=Buffer.concat([iv,c.getAuthTag(),bytes]).toString("base64url");
      if(encoded.length>7000)fail("Session exceeds browser limits.");
    }
    for(let i=0;i<2;i++){
      const part=encoded.slice(i*3500,(i+1)*3500);
      response.cookies.set(name(type,i),part,{path:"/",secure,httpOnly:true,sameSite:"strict",maxAge:part?seconds:0});
    }
    return response;
  }
  function read(type){
    try{
      const b=Buffer.from([0,1].map(i=>req.cookies.get(name(type,i))?.value||"").join(""),"base64url");
      const c=createDecipheriv("aes-256-gcm",secret,b.subarray(0,12));
      c.setAAD(aad(type));c.setAuthTag(b.subarray(12,28));
      const value=JSON.parse(Buffer.concat([c.update(b.subarray(28)),c.final()]).toString());
      if(value.until>Date.now())return value;
    }catch{}
  }
  return {put,read};
}

async function halo(url,token,signal,size){
  const res=await fetch(url,{headers:{Accept:size?"*/*":"application/json","x-343-authorization-spartan":token},
    signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),cache:"no-store",redirect:"manual"});
  if(res.status===401)fail("Session expired. Import again to sign in.",401);
  if(res.status===403)fail("Halo denied access to this match.",403);
  if([204,404,410].includes(res.status))fail("Match or Theater film unavailable. It may have expired.",404);
  if(res.status===429)fail("Halo rate limit reached. Try again later.",429);
  if(!res.ok)fail("Halo service unavailable. Try again later.",502);
  const chunks=[];let length=0;
  for await(const bytes of res.body){
    if((length+=bytes.length)>(size||4000000))fail("Oversized Theater response.");
    chunks.push(bytes);
  }
  if(size&&length!==size)fail("Incomplete film download. Retry the import.");
  return size?Buffer.concat(chunks):JSON.parse(Buffer.concat(chunks).toString());
}

export async function POST(req){
  try{
    const host=req.headers.get("host");
    if(req.headers.get("origin")!==((process.env.VERCEL==="1"?"https:":req.nextUrl.protocol)+"//"+host)||
       req.headers.get("sec-fetch-site")!=="same-origin"||req.headers.get("content-type")!=="application/json")
      fail("Same-origin requests only.",403);
    if(!req.headers.get("content-length")||Number(req.headers.get("content-length"))>512)fail("Invalid request.",400);
    const {op,id,index}=await req.json();
    if(!["begin","poll","match","manifest","chunk","logout","cancel"].includes(op))fail("Invalid operation.",400);
    rate(req,op);
    const {put,read}=cookies(req);
    if(op==="logout"||op==="cancel"){
      const r=put(put(json({ok:true}),"device"),"film");
      return op==="logout"?put(r,"session"):r;
    }
    const session=read("session");
    if(op==="begin"){
      if(session)return json({ready:true});
      const d=await start(client);
      if(d.verification_uri!=="https://www.microsoft.com/link")fail("Unexpected Microsoft verification page.");
      const delay=Math.max(5,d.interval||5);
      return put(json({code:d.user_code,delay,expires:d.expires_in}),"device",
        {device_code:d.device_code,delay,next:Date.now()+delay*1000},d.expires_in);
    }
    if(op==="poll"){
      const d=read("device");
      if(!d)fail("Sign-in expired. Import again.",401);
      if(d.next>Date.now())return json({delay:d.delay});
      const g=await poll(client,d);
      if(g.error){
        const delay=d.delay+(g.error==="slow_down"?5:0);
        return put(json({delay}),"device",{...d,delay,next:Date.now()+delay*1000},Math.max(1,Math.floor((d.until-Date.now())/1000)));
      }
      const ttl=Math.min(1800,Math.floor(((g.expires||Date.now()+1800000)-Date.now())/1000));
      if(ttl<1)fail("Halo credentials expired.",401);
      return put(put(json({ready:true}),"device"),"session",{token:g.token,sessionId:randomBytes(12).toString("hex")},ttl);
    }
    if(!session)fail("Sign in again to import.",401);
    if(typeof id!=="string"||!uuid.test(id))fail("Invalid match ID.",400);
    const get=(url,size)=>halo(url,session.token,req.signal,size);
    if(op==="match"){
      const m=validateMatch(await get("https://halostats.svc.halowaypoint.com/hi/matches/"+id+"/stats"),id);
      return put(json(m),"film",{id,sid:session.sessionId},180);
    }
    const film=read("film");
    if(!film||film.id!==id||film.sid!==session.sessionId)fail("Import expired or replaced. Try again.",409);
    if(op==="manifest"){
      const {prefix,parts,total}=plan(await get("https://discovery-infiniteugc.svc.halowaypoint.com/hi/films/matches/"+id+"/spectate"),id);
      return put(json({parts,total}),"film",{id,sid:session.sessionId,prefix,sizes:parts.map(p=>p.size)},600);
    }
    if(!Number.isInteger(index)||!film.sizes?.[index])fail("Unknown chunk.",400);
    const bytes=await get(film.prefix+"/filmChunk"+index,film.sizes[index]);
    return new Response(bytes,{headers:{...headers,"Content-Type":"application/octet-stream"}});
  }catch(e){
    if(e.publicStatus){
      const r=json({error:e.message},e.publicStatus);
      if(e.publicStatus===401)cookies(req).put(r,"session");
      return r;
    }
    const auth=/^(Microsoft|Xbox|Halo authorization) [\w .():,-]+$/.test(e.message);
    return json({error:auth?e.message:"Connection interrupted. Please retry the import."},502);
  }
}
