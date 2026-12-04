import { createClient } from "@supabase/supabase-js";
import { lobbyHandler } from "../../../../lib/maps/lobby.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const preferredRegion = "pdx1";

function createHandler() {
  const url = process.env.MAPS_SUPABASE_URL?.replace(/\/+$/,"");
  const leagueUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/,"");
  const key = process.env.MAPS_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.MAPS_SUPABASE_SECRET_KEY;
  if (!url || !secret?.startsWith("sb_secret_") || !key?.startsWith("sb_publishable_") || url === leagueUrl) {
    return () => Response.json({error:"Private lobbies are not configured on this site."},
      {status:503,headers:{"Cache-Control":"no-store"}});
  }
  const database = createClient(url, secret, {auth:{persistSession:false,autoRefreshToken:false}});
  const auth = createClient(url, key, {auth:{persistSession:false,autoRefreshToken:false}});
  async function rpc(name, args) {
    const {data,error} = await database.rpc(name,args);
    if (error) throw error;
    return data;
  }
  return lobbyHandler({
    configuration:{url,key},
    live:true,
    signal: async (topic,revision) => {
      const channel = database.channel("maps:" + topic,{config:{private:true}});
      try { await channel.httpSend("invalidate",{revision},{timeout:1200}); }
      catch { console.warn("Maps topic invalidation could not be delivered"); }
      finally { await database.removeChannel(channel).catch(() => {}); }
    },
    clientAddress: req => req.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() || "unknown",
    identify: async req => {
      const token = req.headers.get("authorization")?.match(/^Bearer (\S{1,8000})$/)?.[1];
      if (!token) return null;
      const {data,error} = await auth.auth.getUser(token);
      return error || data.user?.is_anonymous !== true ? null : data.user.id;
    },
    store:{
      allow: (bucket,seconds,limit) => rpc("maps_allow",{p_bucket:bucket,p_seconds:seconds,p_limit:limit}),
      create: (id,code,topic,state) => rpc("maps_create",{p_id:id,p_code:code,p_topic:topic,p_state:state}),
      read: (id,code) => rpc("maps_read",{p_id:id,p_code:code}),
      write: (room,{activity,notify,closing}) => rpc("maps_write",{
        p_id:room.id,p_revision:room.revision,p_code:room.code,p_topic:room.topic,p_state:room.state,
        p_activity:activity,p_notify:notify,p_close:closing,
      }),
    },
  });
}

const handle = createHandler();
export { handle as GET, handle as POST };
