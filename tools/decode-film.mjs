import {spawn} from "node:child_process";
import {open,unlink} from "node:fs/promises";
import path from "node:path";
// Run an independently obtained MIT libfilmshell checkout. No tokens or server calls.
const [checkout,chunks,output]=process.argv.slice(2);
if(!checkout||!chunks||!output) {
  console.error("Usage: node tools/decode-film.mjs LIBFILMSHELL_CHECKOUT FILM_FOLDER NEW_JSON_FILE");
  process.exitCode=1;
} else {
  const file=await open(output,"wx",0o600);
  const done=await new Promise(resolve=>{
    const env={...process.env};
    delete env.HALO_SPARTAN_TOKEN;
    const child=spawn("cargo",["run","--locked","--release","--features","serde","--example","json","--",path.resolve(chunks)],
      {cwd:path.resolve(checkout),env,stdio:["ignore",file.fd,"inherit"],shell:false});
    child.on("error",err=>{console.error(err.code==="ENOENT"?"Install Rust to run the local film decoder.":"Unable to start the local decoder.");resolve(false);});
    child.on("exit",code=>resolve(code===0));
  });
  await file.close();
  if(!done) {await unlink(output);process.exitCode=1;}
  else console.log("Decoder output saved. Verify compatibility and court fit.");
}
