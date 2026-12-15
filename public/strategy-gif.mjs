import {gifFrames} from "./strategy-gif-timing.mjs";

export const gifMenu = `
  <section class="strategy-card strategy-gif" id="strategyGif" aria-label="Animated GIF export" hidden>
    <div class="strategy-toolbar">
      <label>Resolution <select id="gifResolution"><option value="480">480p</option><option value="720" selected>720p</option><option value="1080">1080p</option></select></label>
      <label>Frame rate <select id="gifRate"><option value="10">10 FPS</option><option value="15" selected>15 FPS</option><option value="20">20 FPS</option><option value="30">30 FPS</option></select></label>
      <label>Range <select id="gifRange"><option value="all">Entire strategy</option><option value="custom">Custom</option></select></label>
      <label id="gifRangeStart" hidden>Start frame <input id="gifStart" type="number" min="0" step="1" value="0"></label>
      <label id="gifRangeEnd" hidden>End frame <input id="gifEnd" type="number" min="1" step="1" value="300"></label>
    </div>
    <div class="strategy-toolbar">
      <label><input id="gifLoop" type="checkbox" checked> Loop</label>
      <label><input id="gifNames" type="checkbox" checked> Player names</label>
      <label><input id="gifCallouts" type="checkbox" checked> Callouts</label>
      <label><input id="gifDrawings" type="checkbox" checked> Drawings</label>
      <label><input id="gifPaths" type="checkbox"> Paths</label>
      <label><input id="gifWatermark" type="checkbox"> grif.lol watermark</label>
    </div>
    <div class="strategy-toolbar">
      <button type="button" id="gifDownload">Download GIF</button>
      <button type="button" id="gifCancel" disabled>Cancel export</button>
      <progress id="gifProgress" max="100" value="0" aria-label="GIF export progress" hidden></progress>
      <output id="gifStatus" role="status"></output>
    </div>
    <small id="gifEstimate"></small>
  </section>`;

export function installGifExport(dialog,{getBoard,getStrategy,pause,range}) {
  const get = id => dialog.querySelector("#gif"+id);
  const panel=dialog.querySelector("#strategyGif");
  const toggle=dialog.querySelector('[data-action="gifSettings"]');
  const status=message => {get("Status").textContent=message;};
  const format = bytes => bytes<1024*1024 ? Math.round(bytes/1024)+" KB" : (bytes/(1024*1024)).toFixed(1)+" MB";
  let task;

  function settings() {
    const custom=get("Range").value==="custom", frames=getStrategy().frames;
    const start=custom ? Number(get("Start").value) : 0;
    const end=custom ? Number(get("End").value) : frames;
    return {start,end,...range?.(),resolution:Number(get("Resolution").value),fps:Number(get("Rate").value),
      ...Object.fromEntries(["Loop","Names","Callouts","Drawings","Paths","Watermark"].map(id=>[id.toLowerCase(),get(id).checked]))};
  }
  function estimate() {
    const custom=get("Range").value==="custom", frames=getStrategy().frames;
    get("RangeStart").hidden=get("RangeEnd").hidden=!custom;
    get("Start").max=frames-1;
    get("End").max=frames;
    const config=settings(), field=getBoard()?.field;
    if (!field || !Number.isFinite(config.start+config.end) || config.start<0 || config.start>=config.end || config.end>frames) {
      get("Estimate").textContent="Choose an end frame after the start and within the strategy.";
      return;
    }
    if (range && config.end-config.start>3600) {get('Estimate').textContent='Choose up to 60 seconds.';return;}
    const count=gifFrames(config.start,config.end,config.fps).length;
    const ratio=Math.max(field.clientWidth,field.clientHeight)/Math.min(field.clientWidth,field.clientHeight);
    const approx=config.resolution**2*ratio*(.04+count*.008);
    const warning=approx>10*1024*1024 || count>600 ? " This may be too large to share directly. Try a shorter range, lower resolution, or lower frame rate." : "";
    get("Estimate").textContent=count+" samples · rough estimate "+format(approx)+". Size depends on how much changes on the board."+warning;
  }
  function settle(message) {
    if (!task) return;
    task.worker.terminate();
    task = null;
    get("Download").disabled=false;
    get("Cancel").disabled=true;
    status(message);
  }
  function cancel() {
    if (!task) return;
    settle("Export canceled.");
    get("Progress").hidden=true;
  }
  async function start() {
    if (task || !getBoard()) return;
    const config=settings(), strategy=getStrategy();
    if (range && config.end-config.start>3600) {status('Choose up to 60 seconds.');return;}
    if (!Number.isInteger(config.start) || !Number.isInteger(config.end) ||
        config.start<0 || config.end<=config.start || config.end>strategy.frames) {
      status("Enter a valid start and end frame first.");
      return;
    }
    if (typeof OffscreenCanvas==="undefined" || typeof Worker==="undefined") {
      status("This browser does not support local GIF encoding.");
      return;
    }
    pause();
    const snapshot=structuredClone({...strategy,board:{...strategy.board,drawing:null}});
    const started=performance.now();
    let worker;
    try { worker=new Worker(new URL("./strategy-gif-worker.mjs",import.meta.url),{type:"module"}); }
    catch {status("The GIF encoder could not start.");return;}
    task={worker};
    const job=task;
    get("Cancel").disabled=false;
    get("Progress").hidden=false;
    get("Progress").value=0;
    get("Download").disabled=true;
    status("Preparing · 0%");
    worker.onerror=()=>settle("The GIF encoder could not finish. Try a shorter range or lower resolution.");
    worker.onmessage=({data})=>{
      if (task!==job) return;
      if (data.error) {settle(data.error);return;}
      if (!data.blob) {
        get("Progress").value=data.progress;
        status("Exporting · "+data.progress+"%");
        return;
      }
      const url=URL.createObjectURL(data.blob);
      const anchor=document.createElement("a");
      anchor.href=url;
      anchor.download=(snapshot.name.trim().replace(/[<>:"/\\|?*\x00-\x1f]/g,"-").slice(0,100) || "Grifmaps strategy")+".gif";
      anchor.click();
      // Chromium can start a download after the click task has completed.
      setTimeout(()=>URL.revokeObjectURL(url),2000);
      get("Progress").value=100;
      settle("100% · "+data.width+" × "+data.height+" · "+format(data.blob.size)+" · "+((performance.now()-started)/1000).toFixed(2)+" s");
    };
    try {
      const setup=await getBoard().prepareGif(config.resolution,config.drawings);
      if (task!==job) {setup.background.close();return;}
      worker.postMessage({setup,strategy:snapshot,settings:config},[setup.background]);
    } catch { if (task===job) settle("The board image could not be prepared for GIF export."); }
  }

  get("Download").onclick=start;
  get("Cancel").onclick=cancel;
  panel.addEventListener("input",estimate);
  return {
    cancel,
    toggle() {
      panel.hidden=!panel.hidden;
      toggle.setAttribute("aria-expanded",String(!panel.hidden));
      if (!panel.hidden) {
        if (get("Range").value==="all") get("End").value=getStrategy().frames;
        estimate();
      }
    },
    refresh() { if (!panel.hidden) estimate(); },
  };
}
