export function gifFrames(start,end,fps) {
  const duration = (end-start)*100/60;
  const count = Math.max(1,Math.ceil((end-start)*fps/60));
  const frames = Array.from({length:count},(_,i) => ({
    frame:start+Math.floor(i*60/fps),
    // Quantize cumulative times, so 15 and 30 fps alternate delays without drift.
    delay:Math.max(1,Math.round(Math.min(duration,(i+1)*100/fps))-Math.round(i*100/fps)),
  }));
  if (frames.length>1) {
    const last=frames.at(-1);
    // End on the exact terminal pose without extending the requested duration.
    if (last.delay>=4) {
      last.delay-=2;
      frames.push({frame:end,delay:2});
    } else if (last.delay>=2) last.frame=end;
    else {
      frames.pop();
      frames.at(-1).delay+=last.delay;
      frames.at(-1).frame=end;
    }
  }
  return frames;
}
