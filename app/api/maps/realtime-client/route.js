import { readFile } from "node:fs/promises";
import path from "node:path";

export async function GET() {
  const script = await readFile(path.join(process.cwd(),"node_modules/@supabase/supabase-js/dist/umd/supabase.js"));
  return new Response(script,{headers:{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"public, max-age=3600"}});
}
