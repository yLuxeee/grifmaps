import {sampleFrame,captionFor} from "./strategy-model.mjs";
import {gifFrames} from "./strategy-gif-timing.mjs";
import {GIFEncoder,quantize,nearestColorIndex} from "./vendor/gifenc-1.0.3.mjs";

import {paintReplay} from "./replay-paint.mjs";

const BOLT = new Path2D("M12 0 3 12h6l-2 8 11-13h-7z");
const CREAM = "#ffe077", AQUA = "#64e8fa";
const hex = value => {
  const digits = value.match(/^#([0-9a-f]{6})$/i)?.[1];
  return digits && [0,2,4].map(i=>parseInt(digits.slice(i,i+2),16));
};

function circle(ctx,x,y,radius,color,border,width = 2) {
  ctx.beginPath();
  ctx.arc(x,y,radius,0,Math.PI*2);
  ctx.fillStyle = color;
  ctx.fill();
  if (border) {ctx.strokeStyle=border;ctx.lineWidth=width;ctx.stroke();}
}

function path(ctx,points,color,width,height,dashed) {
  if (points.length<2) return;
  ctx.beginPath();
  points.forEach(({x,y},i)=>ctx[i ? "lineTo" : "moveTo"](x*width/100,y*height/100));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.setLineDash(dashed ? [4,3] : []);
  ctx.stroke();
  ctx.setLineDash([]);
  if (dashed) return;
  const end=points.at(-1),last=points.at(-2);
  const x=end.x*width/100,y=end.y*height/100;
  const angle=Math.atan2((end.y-last.y)*height,(end.x-last.x)*width);
  ctx.beginPath();
  ctx.moveTo(x,y);
  for (const side of [-.5,.5]) ctx.lineTo(x-14*Math.cos(angle+side),y-14*Math.sin(angle+side));
  ctx.closePath();
  ctx.fillStyle=color;
  ctx.fill();
}

function drawFrame(ctx,setup,strategy,state,settings,caption) {
  const {background,width,height,dotSize,palette,routes,fieldPoints} = setup;
  ctx.drawImage(background,0,0,width,height);
  const radius = dotSize/2;
  const point = index => ({x:state.points[index][0],y:state.points[index][1]});
  for (const [i,actor] of palette.entries()) {
    if (!actor.runner || state.hidden[i]) continue;
    const goal = fieldPoints[i<4 ? 1 : 0];
    if (!goal) continue;
    ctx.beginPath();
    ctx.moveTo(...state.points[i].map((n,j)=>n*[width,height][j]/100));
    ctx.lineTo(goal.x*width/100,goal.y*height/100);
    ctx.strokeStyle=actor.color;
    ctx.lineWidth=2;
    ctx.stroke();
  }
  if (settings.paths) {
    for (const [i,track] of strategy.tracks.entries()) {
      path(ctx,[strategy.board.markers[i],...track],i<4 ? "#ef4444" : "#3b82f6",width,height,true);
    }
    for (const route of routes) {
      if (!state.hidden[route.index]) path(ctx,[point(route.index),...route.points.slice(1)],palette[route.index].color,width,height,false);
    }
  }
  for (const [i,actor] of palette.entries()) {
    if (state.hidden[i]) continue;
    const [x,y] = [state.points[i][0]*width/100,state.points[i][1]*height/100];
    const a=state.aims[i];
    if(Number.isFinite(a)){
      ctx.beginPath();ctx.moveTo(x,y);
      ctx.lineTo(x+2*radius*Math.cos(a),y+2*radius*Math.sin(a));
      ctx.strokeStyle="white";ctx.lineWidth=3;ctx.stroke();
    }
    const pulse = state.pulses[i] && (state.pulses[i]==="Thrust" ? AQUA : CREAM);
    if (pulse) circle(ctx,x,y,radius+7,"transparent",pulse,5);
    if (actor.runner) {
      const size=radius*.76;
      ctx.save();
      ctx.translate(x,y);
      ctx.rotate((actor.rotation+45)*Math.PI/180);
      ctx.beginPath();
      ctx.roundRect(-size,-size,2*size,2*size,4);
      ctx.fillStyle=actor.color;
      ctx.fill();
      ctx.strokeStyle="#ffffff";
      ctx.lineWidth=2;
      ctx.stroke();
      ctx.restore();
    } else circle(ctx,x,y,radius-2,actor.color,"#ffffff");
    if (settings.names) {
      ctx.font="700 "+Math.max(11,dotSize*.29)+"px system-ui";
      ctx.fillStyle=actor.ink;
      ctx.textAlign="center";
      ctx.textBaseline="middle";
      let label = actor.label;
      while (label.length>1 && ctx.measureText(label).width>dotSize*.9) label=label.slice(0,-2)+"…";
      ctx.fillText(label,x,y);
    }
    if (strategy.board.markers[i].thrust !== false) {
      const size=Math.max(17,Math.min(30,dotSize*.43));
      const cx=x+radius*.72,cy=y-radius*.72;
      circle(ctx,cx,cy,size/2,"#ffdc47","#152028");
      ctx.save();
      ctx.translate(cx,cy);
      ctx.scale(size*.036,size*.036);
      ctx.translate(-10,-10);
      ctx.fillStyle="#152028";
      ctx.fill(BOLT);
      ctx.restore();
    }
  }
  if (state.ball) circle(ctx,state.ball[0]*width/100+14,state.ball[1]*height/100-9,6.5,"#f2a51e","#fff");
  if (caption) banner(ctx,caption,width,height,false);
  if (settings.watermark) banner(ctx,"grif.lol",width,height,true);
}

function banner(ctx,text,width,height,bottom) {
  const size = Math.max(11,Math.min(17,width*.025));
  ctx.font="700 "+size+"px system-ui";
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  const maxWidth=width-28;
  const lines=[""];
  for (const word of text.split(/\s+/)) {
    const last=lines.at(-1);
    const combined=last ? last+" "+word : word;
    if (last && ctx.measureText(combined).width>maxWidth-14) {
      if (lines.length===3) {lines[2]+="…";break;}
      lines.push(word);
    } else lines[lines.length-1]=combined;
  }
  const w=Math.min(maxWidth,Math.max(...lines.map(line=>ctx.measureText(line).width))+18);
  const h=lines.length*(size+4)+8;
  const x=bottom ? width-w-8 : (width-w)/2,y=bottom ? height-h-8 : 7;
  ctx.fillStyle="#132234e8";
  ctx.beginPath();ctx.roundRect(x,y,w,h,5);ctx.fill();
  ctx.fillStyle="#fff";
  lines.forEach((line,i)=>ctx.fillText(line,x+w/2,y+5+(i+.5)*(size+4),w-10));
}

function framePalette(pixels, actors) {
  const accents = [CREAM,AQUA,"#f2a51e","#ffdc47","#152028","#ffffff","#000000","#132234","#ef4444","#3b82f6",
    ...actors.flatMap(({color,ink})=>[color,ink])].map(hex).filter(Boolean);
  const unique = [...new Map(accents.map(color=>[color.join(","),color])).values()];
  const stride=Math.max(1,Math.ceil(pixels.length/4/48000));
  const sample=new Uint8Array(Math.ceil(pixels.length/4/stride)*4);
  for (let from=0,to=0;from<pixels.length;from+=stride*4,to+=4) {
    sample[to]=pixels[from];sample[to+1]=pixels[from+1];sample[to+2]=pixels[from+2];sample[to+3]=255;
  }
  return [...unique,...quantize(sample,256-unique.length,{format:"rgb565"})];
}

function bounds(previous,next,width,height) {
  if (!previous) return {x:0,y:0,w:width,h:height};
  const old=new Uint32Array(previous.buffer),now=new Uint32Array(next.buffer);
  let x=width,y=height,right=-1,bottom=-1;
  for (let r=0;r<height;r++) {
    for (let c=0,offset=r*width;c<width;c++,offset++) {
      if (old[offset]===now[offset]) continue;
      if (c<x) x=c;
      if (c>right) right=c;
      if (r<y) y=r;
      bottom=r;
    }
  }
  return right<0 ? null : {x,y,w:right-x+1,h:bottom-y+1};
}

self.onmessage = ({data:{setup,strategy,settings}}) => {
  try {
    const width=setup.background.width,height=setup.background.height;
    const canvas=new OffscreenCanvas(width,height);
    const ctx=canvas.getContext("2d",{alpha:false,willReadFrequently:true});
    ctx.scale(width/setup.width,height/setup.height);
    const chunks=[];
    const encoder=GIFEncoder({auto:false});
    const lookup=new Int16Array(65536).fill(-1);
    let colors, previous, signature, pending, bytes=0;
    function pushFrame() {
      if (!pending) return;
      const {pixels,area,delay}=pending;
      const {x,y,w,h}=area;
      const indexed=new Uint8Array(w*h);
      for (let row=y,i=0;row<y+h;row++) {
        for (let column=x,p=(row*width+x)*4;column<x+w;column++,p+=4,i++) {
          const r=pixels[p],g=pixels[p+1],b=pixels[p+2];
          const key=(r>>3)*2048+(g>>2)*32+(b>>3);
          let entry=lookup[key];
          if (entry<0) lookup[key]=entry=nearestColorIndex(colors,[(r&248)+4,(g&252)+2,(b&248)+4]);
          indexed[i]=entry;
        }
      }
      encoder.reset();
      const first=chunks.length===0;
      if (first) encoder.writeHeader();
      encoder.writeFrame(indexed,w,h,{first,palette:first ? colors : null,repeat:settings.loop ? 0 : -1,delay:delay*10,dispose:1});
      const packet=encoder.bytes();
      if (!first) {
        // gifenc's standalone frame starts with the eight-byte graphic control extension.
        if (packet[8]!==0x2c) throw new Error("Unexpected GIF image descriptor");
        const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
        view.setUint16(9,x,true);
        view.setUint16(11,y,true);
      }
      bytes+=packet.byteLength;
      if (bytes>96*1024*1024) throw new Error("This GIF exceeds the 96 MB export limit. Try a shorter range or lower resolution.");
      chunks.push(packet);
    }
    const frames=gifFrames(settings.start,settings.end,settings.fps);
    for (const [i,{frame,delay}] of frames.entries()) {
      const state=strategy.replay ? null : sampleFrame(strategy,frame);
      const caption=state ? captionFor(strategy,state,settings.callouts) : "";
      const next=state ? JSON.stringify([state.points,state.hidden,state.pulses,state.ball,caption]) : frame;
      if (next!==signature) {
        if(strategy.replay) {
          ctx.drawImage(setup.background,0,0,setup.width,setup.height);
          paintReplay(ctx,setup.width,setup.height,strategy.replay,strategy.startMs+frame*1000/60,settings);
        } else drawFrame(ctx,setup,strategy,state,settings,caption);
        const pixels=ctx.getImageData(0,0,width,height).data;
        if (!colors) colors=framePalette(pixels,setup.palette);
        const area=bounds(previous,pixels,width,height);
        if (area) {
          pushFrame();
          pending={pixels,area,delay:0};
          previous=pixels;
        }
        signature=next;
      }
      pending.delay+=delay;
      if (i%Math.max(1,Math.floor(frames.length/100))===0) postMessage({progress:Math.floor((i+1)*99/frames.length)});
    }
    pushFrame();
    setup.background.close();
    const blob=new Blob([...chunks,new Uint8Array([0x3b])],{type:"image/gif"});
    postMessage({blob,width,height});
  } catch(error) {
    setup.background.close();
    postMessage({error:error.message});
  }
};
