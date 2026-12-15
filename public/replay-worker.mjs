import {decode} from "./replay-model.mjs";

self.onmessage=async ({data:file})=>{
  try {
    const model=decode(JSON.parse(await file.text()));
    self.postMessage({model});
  } catch(err) {
    self.postMessage({error:err instanceof SyntaxError||err instanceof TypeError?
      "Unreadable JSON. Choose decoded libfilmshell data or a complete replay with roster and lives.":err.message});
  }
};
