import {atTime,aimVector,orientPoint,project,trail,describe,before,numberFor} from "./replay-model.mjs";

export const color=i=>i<4?"#ef4444":"#3b82f6";
export function paintReplay(ctx,width,height,view,ms,options) {
  const {model,calibration:c,vertical,selected,compare}=view;
  const state=atTime(model,ms);
  const xy=p=>{
    const [x,y]=project(p.x,p.y,c,vertical);
    return [x*width/100,y*height/100];
  };
  const radius=Math.min(13,Math.max(7,Math.min(width,height)*.027));
  const line=(points,ink,size)=>{
    ctx.beginPath();
    points.forEach((p,i)=>ctx[i?"lineTo":"moveTo"](...xy(p)));
    ctx.lineWidth=size;ctx.strokeStyle=ink;ctx.stroke();
  };
  const circle=(x,y,r,fill,border)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
    ctx.fillStyle=fill;ctx.fill();ctx.lineWidth=1.6;ctx.strokeStyle=border;ctx.stroke();
  };
  const label=(text,x,y,ink)=>{
    const w=Math.min(width-4,ctx.measureText(text).width+10);
    x=Math.min(width-w/2-1,Math.max(w/2+1,x));
    ctx.fillStyle=ink;ctx.beginPath();ctx.roundRect(x-w/2,y-8,w,16,4);ctx.fill();
    ctx.fillStyle="white";ctx.fillText(text,x,y,w-6);
  };
  ctx.save();
  ctx.lineJoin=ctx.lineCap="round";ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.font="bold "+(width<430?10:11)+"px system-ui";
  const a=state.players[selected],b=state.players[compare];
  if(a&&b&&selected!==compare&&view.distance) {
    ctx.setLineDash([4,4]);line([a,b],"#fff",2);ctx.setLineDash([]);
    state.distance=Math.hypot(a.x-b.x,a.y-b.y)/c.length*100;
  }
  if (view.locations) {
    for(let i=before(model.events,ms);i>=0&&ms-model.events[i].ms<5000;i--) {
      const e=model.events[i];
      if(e.kind!=="Kill") continue;
      const p=e.site;
      if(p) {
        const [x,y]=xy(p);
        ctx.save();ctx.font="bold 18px sans-serif";ctx.strokeStyle="white";ctx.lineWidth=3;
        ctx.strokeText("✕",x,y);ctx.fillStyle="#240910";ctx.fillText("✕",x,y);ctx.restore();
      }
    }
  }
  if(view.debug) {
    ctx.save();ctx.strokeStyle="#ffffff88";ctx.fillStyle="white";ctx.font="10px monospace";
    for(let n=0;n<=100;n+=10){ctx.beginPath();ctx.moveTo(n*width/100,0);ctx.lineTo(n*width/100,height);ctx.moveTo(0,n*height/100);ctx.lineTo(width,n*height/100);ctx.stroke();}
    ctx.strokeRect(1,1,width-2,height-2);
    for(const x of [3.0494,50,97.0163]) {
      const [u,v]=orientPoint(x,50,c,vertical);circle(u*width/100,v*height/100,5,"#ffe077","#182438");
    }
    state.players.forEach(p=>{if(p){const [x,y]=xy(p);ctx.fillText(p.x.toFixed(0)+","+p.y.toFixed(0),x,y+30);}});
    ctx.restore();
  }
  const labels=[];
  state.players.forEach((p,i)=>{
    if (!p) return;
    const [x,y]=xy(p),ink=color(i);
    if(options.paths || (view.runner&&i===state.carrier)) line(trail(model.tracks[i],p),ink+"cf",3);
    if(p.yaw!=null) {
      // Raw film axes are Y,X. Show last sampled aim, never direction of travel.
      const [dx,dy]=aimVector(p.yaw,c,vertical),len=Math.max(width,height)*.05;
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+dx*len,y+dy*len);
      ctx.strokeStyle="white";ctx.lineWidth=3;ctx.stroke();
    }
    if(selected===i) circle(x,y,radius+3,"#17293b","#fff");
    circle(x,y,radius,ink,"white");
    ctx.fillStyle="white";ctx.fillText(String(numberFor(i)),x,y);
    if(options.names) labels.push({i,x,y,w:ctx.measureText(model.names[i]).width+10});
  });
  const used=[];
  for(const {i,x,y,w} of labels.sort((a,b)=>Number(a.i===selected)-Number(b.i===selected))) {
    const pos=Math.max(w/2+1,Math.min(width-w/2-1,x));
    const candidates=[1,-1,2,-2,3,-3,4,-4].map(n=>y+Math.sign(n)*(radius+10+(Math.abs(n)-1)*17));
    const row=candidates.find(r=>r>=8&&r<height-8&&!used.some(l=>Math.abs(l.y-r)<17&&Math.abs(l.x-pos)<(l.w+w)/2))
      ?? Math.min(height-9,Math.max(9,candidates[0]));
    used.push({x:pos,y:row,w});
    if(Math.abs(row-y)>radius+12) {
      ctx.strokeStyle=color(i);ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(pos,row);ctx.stroke();
    }
    label(model.names[i],pos,row,i<4?"#781b27ed":"#123979ed");
  }
  const carrier=state.players[state.carrier];
  if(carrier){
    const [x,y]=xy(carrier);
    circle(x+radius*.85,y-radius*.75,radius*.55,"#ffda35","#382908");
  }
  if(options.callouts&&state.event&&ms-state.event.ms<1500) label(describe(model,state.event),vertical?0:width/2,12,"#0c1c34ed");
  if(options.watermark) label("grif.lol",width-30,height-12,"#0c1c34ed");
  ctx.restore();
  return state;
}
