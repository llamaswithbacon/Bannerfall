/* Optional offline artwork build. Run from the game root with
 * @napi-rs/canvas 1.2.1 available. Gameplay only uses the resulting WebP
 * paintings. A pixel's ground, riverbank and road all follow the board.
 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createCanvas,loadImage}=require('@napi-rs/canvas');
const maps=require('../src/realms.js');
const TW=64,TH=48,TEX=420;
const textures=['meadow','snow','ash','river','ice','magma'];
const decor=['oak','pine','maple','peaks','basalt','wildflowers'];
const clamp=n=>Math.max(0,Math.min(n,1));
const lerp=(a,b,p)=>a+(b-a)*p;
const smooth=t=>{const c=clamp(t);return c*c*(3-2*c);};
const sample=(x,y)=>{
  let n=Math.imul(x+1427,0x1f1f1f1f)^Math.imul(y+7269,0x73a582b9);
  n=Math.imul(n^n>>>16,0x7feb352d);n=Math.imul(n^n>>>15,0x846ca68b);
  return ((n^n>>>16)>>>0)/4294967296;
};
function noise(x,y){
  const a=Math.floor(x),b=Math.floor(y);
  return lerp(lerp(sample(a,b),sample(a+1,b),x-a),lerp(sample(a,b+1),sample(a+1,b+1),x-a),y-b);
}
function texture(img){
  const c=createCanvas(TEX,TEX),ctx=c.getContext('2d');
  ctx.drawImage(img,0,0,TEX,TEX);
  return ctx.getImageData(0,0,TEX,TEX).data;
}
function fieldValue(data,cols,rows,u,v){
  const tx=Math.floor(u),ty=Math.floor(v),dx=u-tx,dy=v-ty;
  const x0=Math.max(0,Math.min(cols-2,tx)),y0=Math.max(0,Math.min(rows-2,ty));
  const i=y0*cols+x0;
  return lerp(lerp(data[i],data[i+1],dx),lerp(data[i+cols],data[i+cols+1],dx),dy);
}
function wrapTex(x,y){
  const wx=((x%TEX)+TEX)%TEX,wy=((y%TEX)+TEX)%TEX;
  return 4*(wy*TEX+wx);
}
function ground(ctx,b,art,lake,rock){
  const width=b.cols*TW,height=b.rows*TH,biome={verdant:0,frost:1,ember:2}[b.biome];
  const big=b.players===8;
  const fields=textures.map(k=>texture(art[k]));
  const edge=['#9a874f','#91bbca','#401a21'][biome];
  const rgb=[1,3,5].map(p=>parseInt(edge.slice(p,p+2),16));
  const surface=ctx.createImageData(width,height),pixels=surface.data;
  const landField=fields[biome],waterField=fields[biome+3],frostField=fields[1],russetField=fields[2];
  const cool=biome===2?[155,49,13]:[59,221,197];
  const surfScale=biome===2?38:87;
  const vMul=[0.87,0.84,0.76],vAdd=[12,23,23];
  for(let y=0;y<height;y++){
    const v=y/TH-.5,ty=Math.floor(v),dy=v-ty;
    const y0=Math.max(0,Math.min(b.rows-2,ty));
    for(let x=0;x<width;x++){
      const u=x/TW-.5,tx=Math.floor(u),dx=u-tx;
      const x0=Math.max(0,Math.min(b.cols-2,tx)),idx=y0*b.cols+x0;
      const j=4*(y*width+x);
      const fine=sample(x>>1,y>>1)-.5;
      const grain=noise(x/6,y/5)-.5,patch=noise(x/37,y/27)-.5;
      const large=noise(x/180,y/140)-.5;
      const large2=noise(x/165+11.3,y/145+5.7)-.5;
      const patch2=noise(x/41+7.1,y/31+3.9)-.5;
      const lakeVal=lerp(lerp(lake[idx],lake[idx+1],dx),lerp(lake[idx+b.cols],lake[idx+b.cols+1],dx),dy);
      const cover=lerp(lerp(rock[idx],rock[idx+1],dx),lerp(rock[idx+b.cols],rock[idx+b.cols+1],dx),dy);
      const value=lakeVal+patch*.28+grain*.11+fine*.025;
      const wet=clamp((value-.46)*30),bank=clamp((value-.31)*7)*(1-wet);
      const surf=clamp(1-Math.abs(value-.5)*27);
      const shade=large*.32+patch*.11+grain*.071+fine*.036-cover*.26;
      // Blend two toroidally wrapped, gently warped variants (one H-flipped and
      // coprime-scaled) so top-down lighting holds without mirror seams or 420px grids.
      const wx1=Math.round(x+large*38+patch*14),wy1=Math.round(y+large2*32+patch2*12);
      const wx2=TEX-1-Math.round(x*.89+173+large2*34+patch2*12);
      const wy2=Math.round(y*.89+251+large*30+patch*10);
      const o1=wrapTex(wx1,wy1),o2=wrapTex(wx2,wy2);
      const texMix=smooth(.5+large*2.1+patch*.85);
      const watMix=smooth(.5+large2*2.0+patch2*.8);
      const frost=big?clamp((.24-y/height+large*.18+patch*.055)*5):0;
      const russet=big?clamp((x/width+y/height-1.29+large*.38+patch*.09)*2.6):0;
      const bankLight=.69+grain*.65+fine*.46+patch*.28;
      const shallow=clamp((.91-value)*2.4)*.35;
      const watGain=.81+large*.26+grain*.1;
      const surfAdd=surf*surfScale*(grain+.85);
      for(let k=0;k<3;k++){
        const land=lerp(landField[o1+k],landField[o2+k],texMix);
        const water=lerp(waterField[o1+k],waterField[o2+k],watMix);
        let base=biome===0?land*vMul[k]+vAdd[k]:biome===1?land*.83+vAdd[k]*.5:land*.89+(12+k);
        if(frost>0)base=lerp(base,lerp(frostField[o1+k],frostField[o2+k],texMix)*.84,frost);
        if(russet>0)base=lerp(base,lerp(russetField[o1+k],russetField[o2+k],texMix)*.91,russet*.8);
        base=base*(1+shade);
        base=lerp(base,rgb[k]*bankLight,bank);
        const river=lerp(water*watGain,cool[k],shallow);
        pixels[j+k]=lerp(base,river,wet)+surfAdd;
      }
      pixels[j+3]=255;
    }
  }
  ctx.putImageData(surface,0,0);
}
function oval(ctx,x,y,rx,ry,color){
  ctx.fillStyle=color;ctx.beginPath();ctx.ellipse(x,y,rx,ry,0,0,Math.PI*2);ctx.fill();
}
function line(ctx,x1,y1,x2,y2,size,color){
  ctx.strokeStyle=color;ctx.lineWidth=size;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
}
function strokePath(ctx,pts,size,color){
  if(pts.length<2)return;
  ctx.strokeStyle=color;ctx.lineWidth=size;ctx.beginPath();
  ctx.moveTo(pts[0][0],pts[0][1]);
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
  ctx.stroke();
}
// Fallback skeletonizer when board.roads is not exposed: removes redundant
// diagonal-bridge corner fillers and parallel 2-wide road tiles without loops.
function thinTracks(b,at){
  const W=b.cols,H=b.rows,keep=new Uint8Array(W*H);
  for(let i=0;i<W*H;i++)if(b.terrain[i]==='road'||b.terrain[i]==='bridge')keep[i]=1;
  const D8=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  const nbrs=(x,y)=>{
    const out=[];
    for(const [dx,dy] of D8){
      const nx=x+dx,ny=y+dy;
      if(nx>=0&&ny>=0&&nx<W&&ny<H&&keep[ny*W+nx])out.push([nx,ny]);
    }
    return out;
  };
  const removable=(x,y)=>{
    const ns=nbrs(x,y);
    if(ns.length<2)return false;
    const seen=new Set([ns[0][1]*W+ns[0][0]]),q=[ns[0]];
    while(q.length){
      const [cx,cy]=q.pop();
      for(const [nx,ny] of ns){
        const k=ny*W+nx;
        if(!seen.has(k)&&Math.abs(nx-cx)<=1&&Math.abs(ny-cy)<=1){seen.add(k);q.push([nx,ny]);}
      }
    }
    if(seen.size!==ns.length)return false;
    for(let i=0;i<ns.length;i++)for(let j=i+1;j<ns.length;j++){
      const [ax,ay]=ns[i],[bx,by]=ns[j];
      if(Math.abs(ax-bx)===1&&Math.abs(ay-by)===1){
        const hasCard=ns.some(([cx,cy])=>(cx===ax&&cy===by)||(cx===bx&&cy===ay));
        if(!hasCard){
          const t1=at(ax,by),t2=at(bx,ay);
          if((t1==='water'||t1==='forest'||t1==='mountain')||(t2==='water'||t2==='forest'||t2==='mountain'))return false;
        }
      }
    }
    return true;
  };
  let changed=true;
  while(changed){
    changed=false;
    const cands=[];
    for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(keep[y*W+x]&&removable(x,y)){
      const ns=nbrs(x,y);
      let c4=0;for(const [nx,ny] of ns)if(nx===x||ny===y)c4++;
      cands.push({x,y,score:ns.length*10+c4});
    }
    cands.sort((a,b)=>a.score-b.score);
    for(const c of cands)if(keep[c.y*W+c.x]&&removable(c.x,c.y)){keep[c.y*W+c.x]=0;changed=true;}
  }
  return keep;
}
function extractChains(b,keep){
  const W=b.cols,H=b.rows,adj=new Map(),edges=[];
  const id=(x,y)=>y*W+x,xy=k=>[k%W,Math.floor(k/W)];
  const addEdge=(a,b)=>{
    if(!adj.has(a))adj.set(a,[]);if(!adj.has(b))adj.set(b,[]);
    adj.get(a).push({to:b,e:edges.length});adj.get(b).push({to:a,e:edges.length});
    edges.push([a,b]);
  };
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    if(!keep[id(x,y)])continue;
    for(const [dx,dy] of [[1,0],[0,1],[1,1],[-1,1]]){
      const nx=x+dx,ny=y+dy;
      if(nx<0||ny<0||nx>=W||ny>=H||!keep[id(nx,ny)])continue;
      if(dx&&dy&&(keep[id(nx,y)]||keep[id(x,ny)]))continue;
      addEdge(id(x,y),id(nx,ny));
    }
  }
  const used=new Uint8Array(edges.length),chains=[];
  const walk=(start,edge)=>{
    const pts=[xy(start)];
    let curr=start,e=edge;
    while(e!=null&&!used[e]){
      used[e]=1;
      const [u,v]=edges[e],next=u===curr?v:u;
      pts.push(xy(next));
      curr=next;
      if(curr===start)break;
      const inc=adj.get(curr);
      if(inc.length!==2)break;
      e=inc[0].e===e?inc[1].e:inc[0].e;
    }
    chains.push(pts);
  };
  for(const [node,inc] of adj)if(inc.length!==2)for(const {e} of inc)if(!used[e])walk(node,e);
  for(const [node,inc] of adj)for(const {e} of inc)if(!used[e])walk(node,e);
  return chains;
}
function rdp(pts,eps){
  if(pts.length<=2)return pts;
  const [x1,y1]=pts[0],[x2,y2]=pts[pts.length-1],len=Math.hypot(x2-x1,y2-y1);
  let maxD=0,idx=0;
  for(let i=1;i<pts.length-1;i++){
    const [px,py]=pts[i];
    const d=len<1e-6?Math.hypot(px-x1,py-y1):Math.abs((y2-y1)*px-(x2-x1)*py+x2*y1-y2*x1)/len;
    if(d>maxD){maxD=d;idx=i;}
  }
  if(maxD<=eps)return [pts[0],pts[pts.length-1]];
  return [...rdp(pts.slice(0,idx+1),eps).slice(0,-1),...rdp(pts.slice(idx),eps)];
}
function simplifyPolyline(raw){
  const dedup=[];
  for(const p of raw){
    if(!p||p.length<2)continue;
    const prev=dedup[dedup.length-1];
    if(!prev||prev[0]!==p[0]||prev[1]!==p[1])dedup.push([p[0],p[1]]);
  }
  if(dedup.length<=2)return dedup;
  // Drop strictly collinear intermediates first.
  const col=[dedup[0]];
  for(let i=1;i<dedup.length-1;i++){
    const a=col[col.length-1],b=dedup[i],c=dedup[i+1];
    const dx1=b[0]-a[0],dy1=b[1]-a[1],dx2=c[0]-b[0],dy2=c[1]-b[1];
    if(dx1*dy2===dy1*dx2&&dx1*dx2+dy1*dy2>0)continue;
    col.push(b);
  }
  col.push(dedup[dedup.length-1]);
  // If densely tile-stepped, smooth 1-tile Bresenham staircase wobble.
  let maxStep=0;
  for(let i=1;i<col.length;i++)maxStep=Math.max(maxStep,Math.abs(col[i][0]-col[i-1][0]),Math.abs(col[i][1]-col[i-1][1]));
  return maxStep<=1?rdp(col,0.4):col;
}
function segHit(a,b,c,d){
  const rx=b[0]-a[0],ry=b[1]-a[1],sx=d[0]-c[0],sy=d[1]-c[1];
  const den=rx*sy-ry*sx;
  if(Math.abs(den)<1e-9)return null;
  const qx=c[0]-a[0],qy=c[1]-a[1];
  const t=(qx*sy-qy*sx)/den,u=(qx*ry-qy*rx)/den;
  if(t>0.01&&t<0.99&&u>0.01&&u<0.99)return {t,u,p:[a[0]+t*rx,a[1]+t*ry]};
  return null;
}
function onSeg(p,a,b){
  const dx=b[0]-a[0],dy=b[1]-a[1],len2=dx*dx+dy*dy;
  if(len2<1e-9)return false;
  if(Math.abs((p[0]-a[0])*dy-(p[1]-a[1])*dx)>1e-4*Math.sqrt(len2))return false;
  const t=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/len2;
  return t>=-0.01&&t<=1.01;
}
// Join pairs of polylines whose final segments cross or overlap collinearly
// across a shared midline so symmetric quarters flow seamlessly as one route.
function resolveCrossings(polys){
  const list=polys.map(p=>p.map(pt=>[pt[0],pt[1]]));
  let merged=true;
  while(merged){
    merged=false;
    for(let i=0;i<list.length&&!merged;i++){
      const A=list[i];if(!A||A.length<2)continue;
      for(let j=i+1;j<list.length&&!merged;j++){
        const B=list[j];if(!B||B.length<2)continue;
        for(const endA of [0,1]){
          const a0=endA?A[A.length-2]:A[1],a1=endA?A[A.length-1]:A[0];
          for(const endB of [0,1]){
            const b0=endB?B[B.length-2]:B[1],b1=endB?B[B.length-1]:B[0];
            const hit=segHit(a0,a1,b0,b1);
            if(hit){
              const dA=Math.hypot(hit.p[0]-a1[0],hit.p[1]-a1[1]);
              const dB=Math.hypot(hit.p[0]-b1[0],hit.p[1]-b1[1]);
              if(dA<=1.8&&dB<=1.8){
                const partA=endA?A.slice(0,-1):A.slice(1).reverse();
                const partB=endB?B.slice(0,-1).reverse():B.slice(1);
                list[i]=simplifyPolyline([...partA,hit.p,...partB]);
                list[j]=null;merged=true;break;
              }
            }else if((a1[0]-a0[0])*(b1[0]-b0[0])+(a1[1]-a0[1])*(b1[1]-b0[1])<0&&onSeg(a1,b0,b1)&&onSeg(b1,a0,a1)){
              const partA=endA?A.slice(0,-1):A.slice(1).reverse();
              const partB=endB?B.slice(0,-1).reverse():B.slice(1);
              list[i]=simplifyPolyline([...partA,...partB]);
              list[j]=null;merged=true;break;
            }
          }
          if(merged)break;
        }
      }
    }
  }
  return list.filter(Boolean);
}
function roundAndSample(tilePts,b,at){
  const anchor=([tx,ty])=>{
    const ix=Math.round(tx),iy=Math.round(ty),br=at(ix,iy)==='bridge';
    const jx=br?0:6,jy=br?0:5;
    return [(tx+.5)*TW+jx*(sample(ix,iy)-.5),(ty+.5)*TH+jy*(sample(iy,ix)-.5)];
  };
  const pxPts=tilePts.map(anchor);
  if(pxPts.length<2)return [];
  const dense=[pxPts[0]],stepPx=4;
  const pushLine=(a,c)=>{
    const d=Math.hypot(c[0]-a[0],c[1]-a[1]),n=Math.max(1,Math.ceil(d/stepPx));
    for(let k=1;k<=n;k++)dense.push([lerp(a[0],c[0],k/n),lerp(a[1],c[1],k/n)]);
  };
  let cur=pxPts[0];
  for(let i=1;i<pxPts.length-1;i++){
    const p0=pxPts[i-1],p1=pxPts[i],p2=pxPts[i+1];
    const l1=Math.hypot(p1[0]-p0[0],p1[1]-p0[1]),l2=Math.hypot(p2[0]-p1[0],p2[1]-p1[1]);
    if(l1<1e-3||l2<1e-3)continue;
    const r=Math.min(20,l1*.42,l2*.42);
    const q1=[p1[0]-(p1[0]-p0[0])/l1*r,p1[1]-(p1[1]-p0[1])/l1*r];
    const q2=[p1[0]+(p2[0]-p1[0])/l2*r,p1[1]+(p2[1]-p1[1])/l2*r];
    pushLine(cur,q1);
    const arc=Math.max(1,Math.ceil((Math.hypot(q1[0]-p1[0],q1[1]-p1[1])+Math.hypot(q2[0]-p1[0],q2[1]-p1[1]))/stepPx));
    for(let k=1;k<=arc;k++){
      const t=k/arc,u=1-t;
      dense.push([u*u*q1[0]+2*u*t*p1[0]+t*t*q2[0],u*u*q1[1]+2*u*t*p1[1]+t*t*q2[1]]);
    }
    cur=q2;
  }
  pushLine(cur,pxPts[pxPts.length-1]);
  // Add subtle continuous world-space organic meander, faded cleanly to 0 at endpoints.
  const n=dense.length;
  for(let i=1;i<n-1;i++){
    const [x,y]=dense[i],prev=dense[i-1],next=dense[i+1];
    const tx=next[0]-prev[0],ty=next[1]-prev[1],tl=Math.hypot(tx,ty)||1;
    const fade=Math.min(1,i/5,(n-1-i)/5);
    const wob=(noise(x/52,y/52)-.5)*3.8*fade;
    dense[i]=[x-ty/tl*wob,y+tx/tl*wob];
  }
  return dense;
}
function splitBridgeSpans(dense,b,at,lake){
  const n=dense.length,onBr=new Uint8Array(n),shore=new Float32Array(n),mark=new Uint8Array(n);
  for(let i=0;i<n;i++){
    const [px,py]=dense[i];
    const tx=Math.max(0,Math.min(b.cols-1,Math.floor(px/TW)));
    const ty=Math.max(0,Math.min(b.rows-1,Math.floor(py/TH)));
    onBr[i]=at(tx,ty)==='bridge'?1:0;
    shore[i]=fieldValue(lake,b.cols,b.rows,px/TW-.5,py/TH-.5)+(noise(px/37,py/27)-.5)*.28;
    if(onBr[i]&&shore[i]>.26)mark[i]=1;
  }
  // Extend bridge ends smoothly to the visual shoreline bank (shore > 0.34).
  for(let i=0;i<n;i++)if(onBr[i]){
    for(let k=1;k<=9&&i-k>=0;k++){if(shore[i-k]>.34)mark[i-k]=1;else break;}
    for(let k=1;k<=9&&i+k<n;k++){if(shore[i+k]>.34)mark[i+k]=1;else break;}
  }
  // Fill tiny (<4 samples) dry dips inside a single water crossing.
  let i=0;
  while(i<n){
    if(mark[i]){i++;continue;}
    const start=i;
    while(i<n&&!mark[i])i++;
    if(start>0&&i<n&&i-start<=4&&shore[start]>.28&&shore[i-1]>.28){
      for(let k=start;k<i;k++)mark[k]=1;
    }
  }
  const spans=[];
  i=0;
  while(i<n){
    if(!mark[i]){i++;continue;}
    const start=i;
    let hasBr=false,maxS=0,len=0;
    while(i<n&&mark[i]){
      if(onBr[i])hasBr=true;
      if(shore[i]>maxS)maxS=shore[i];
      if(i>start)len+=Math.hypot(dense[i][0]-dense[i-1][0],dense[i][1]-dense[i-1][1]);
      i++;
    }
    if(hasBr&&maxS>.38&&len>=14)spans.push(dense.slice(start,i));
  }
  return spans;
}
function drawBridges(ctx,spans,b,rand){
  const snow=b.biome==='frost',fire=b.biome==='ember';
  const plankA=snow?'#8c6b4d':fire?'#8d5232':'#986336';
  const plankB=snow?'#a17e5d':fire?'#a46540':'#ac7745';
  const railHi=snow?'#d8c8ae':fire?'#df9c5e':'#e6ac65';
  for(const pts of spans){
    if(pts.length<2)continue;
    ctx.save();
    ctx.lineCap='butt';ctx.lineJoin='round';
    const shPts=pts.map(([x,y])=>[x,y+4]);
    strokePath(ctx,shPts,28,'#02091076');
    strokePath(ctx,pts,24,'#342320');
    // Arc-length table for uniform planks and posts along straight or curved spans.
    const cum=[0];
    for(let i=1;i<pts.length;i++)cum.push(cum[i-1]+Math.hypot(pts[i][0]-pts[i-1][0],pts[i][1]-pts[i-1][1]));
    const total=cum[cum.length-1];
    if(total<4){ctx.restore();continue;}
    const sampleAt=s=>{
      let lo=0,hi=cum.length-2;
      while(lo<hi){const mid=(lo+hi+1)>>1;if(cum[mid]<=s)lo=mid;else hi=mid-1;}
      const seg=cum[lo+1]-cum[lo],t=seg>1e-6?(s-cum[lo])/seg:0;
      const x=lerp(pts[lo][0],pts[lo+1][0],t),y=lerp(pts[lo][1],pts[lo+1][1],t);
      const a=Math.atan2(pts[lo+1][1]-pts[lo][1],pts[lo+1][0]-pts[lo][0]);
      return [x,y,a];
    };
    // Bank sill abutments at both ends so the bridge anchors into the shore.
    for(const endS of [0,total]){
      const [ex,ey,ea]=sampleAt(endS);
      ctx.save();ctx.translate(ex,ey);ctx.rotate(ea);
      ctx.fillStyle='#2a1c19';ctx.fillRect(-3,-14,6,28);
      ctx.fillStyle='#78685c';ctx.fillRect(-2,-13,4,26);
      ctx.restore();
    }
    for(let s=2;s<total-1;s+=5.2){
      const [px,py,ang]=sampleAt(s);
      ctx.save();ctx.translate(px,py);ctx.rotate(ang);
      ctx.fillStyle=rand()>.5?plankA:plankB;ctx.fillRect(-2.2,-10.5,4.4,21);
      ctx.fillStyle='#ffdc9298';ctx.fillRect(-2.2,-10.5,1.5,21);
      ctx.fillStyle='#281b18';ctx.fillRect(-1,-8.5,1.8,1.8);ctx.fillRect(-1,6.8,1.8,1.8);
      ctx.restore();
    }
    const left=[],right=[],leftHi=[],rightHi=[];
    for(let i=0;i<pts.length;i++){
      const prev=pts[Math.max(0,i-1)],next=pts[Math.min(pts.length-1,i+1)];
      const dx=next[0]-prev[0],dy=next[1]-prev[1],len=Math.hypot(dx,dy)||1;
      const nx=-dy/len,ny=dx/len,[x,y]=pts[i];
      left.push([x+nx*10.5,y+ny*10.5]);right.push([x-nx*10.5,y-ny*10.5]);
      leftHi.push([x+nx*10.5,y+ny*10.5-1]);rightHi.push([x-nx*10.5,y-ny*10.5-1]);
    }
    ctx.lineCap='round';
    strokePath(ctx,left,4,'#24151b');strokePath(ctx,right,4,'#24151b');
    strokePath(ctx,leftHi,2,railHi);strokePath(ctx,rightHi,2,railHi);
    const postCount=Math.max(1,Math.round(total/19));
    for(let p=0;p<=postCount;p++){
      const [px,py,ang]=sampleAt(total*p/postCount);
      const nx=-Math.sin(ang),ny=Math.cos(ang);
      for(const k of [-1,1]){
        const rx=px+nx*10.5*k,ry=py+ny*10.5*k;
        oval(ctx,rx,ry,3.2,3.2,'#342420');oval(ctx,rx-.8,ry-.9,2.1,2.1,'#ecce86');
      }
    }
    ctx.restore();
  }
}
function roads(ctx,b,at,lake,rand){
  const snow=b.biome==='frost',fire=b.biome==='ember';
  const rawPolys=Array.isArray(b.roads)&&b.roads.length
    ?resolveCrossings(b.roads.map(simplifyPolyline).filter(p=>p.length>=2))
    :extractChains(b,thinTracks(b,at)).map(simplifyPolyline);
  const curves=[],bridgeSpans=[];
  for(const simp of rawPolys){
    if(simp.length<2)continue;
    const dense=roundAndSample(simp,b,at);
    if(dense.length<2)continue;
    curves.push(dense);
    for(const sp of splitBridgeSpans(dense,b,at,lake))bridgeSpans.push(sp);
  }
  ctx.save();
  ctx.lineCap='round';ctx.lineJoin='round';
  const layers=[
    [25,'#4c361c1a'],
    [20,snow?'#4a4e5722':fire?'#3d1d142a':'#452a2226'],
    [16.2,snow?'#59585452':fire?'#4a23155c':'#4a2c1754'],
    [13.8,snow?'#93897a':fire?'#a45f33':'#ab773f'],
    [10.8,snow?'#bfb8ad':fire?'#ca8855':'#dab06b'],
    [7.0,snow?'#d0cbc2':fire?'#d7935e':'#e3c07f']
  ];
  for(const [size,color] of layers)for(const pts of curves)strokePath(ctx,pts,size,color);
  // Subtle organic shoulder dabs and fine irregular grain along curves.
  for(const pts of curves){
    for(let i=0;i<pts.length-1;i++){
      const [x1,y1]=pts[i],[x2,y2]=pts[i+1];
      const seg=Math.hypot(x2-x1,y2-y1);
      if(seg<0.5)continue;
      const nx=-(y2-y1)/seg,ny=(x2-x1)/seg;
      const dots=Math.max(1,Math.round(seg*.95));
      for(let k=0;k<dots;k++){
        const t=rand(),px=lerp(x1,x2,t),py=lerp(y1,y2,t);
        const side=(rand()-.5)*18;
        const gx=px+nx*side,gy=py+ny*side;
        if(Math.abs(side)>6.2){
          ctx.fillStyle=rand()>.48?'#4c341d34':'#c7a2662e';
          ctx.beginPath();ctx.ellipse(gx,gy,1.3+rand()*1.5,.9+rand()*1.0,rand()*Math.PI,0,Math.PI*2);ctx.fill();
        }else{
          ctx.fillStyle=rand()>.54?(snow?'#f4efe448':'#fff0ba48'):(fire?'#5b2a1444':'#5b3e2344');
          ctx.beginPath();ctx.ellipse(gx,gy,.9+rand()*1.1,.7+rand()*.7,Math.atan2(y2-y1,x2-x1),0,Math.PI*2);ctx.fill();
        }
      }
    }
  }
  ctx.restore();
  drawBridges(ctx,bridgeSpans,b,rand);
}
async function draw(b,art){
  const w=TW*b.cols,h=TH*b.rows;
  const c=createCanvas(w,h),ctx=c.getContext('2d');
  let r=1393289+b.cols;
  const rand=()=>((r=Math.imul(r,1664525)+1013904223>>>0)/4294967296);
  const at=(x,y)=>x>=0&&y>=0&&x<b.cols&&y<b.rows?b.terrain[y*b.cols+x]:null;
  const mask=kind=>new Float32Array(b.terrain.map(k=>kind.includes(k)?1:0));
  const lake=mask(['water','bridge']),rock=mask(['mountain','forest']);
  ground(ctx,b,art,lake,rock);
  roads(ctx,b,at,lake,rand);
  ctx.imageSmoothingQuality='high';
  const snow=b.biome==='frost',fire=b.biome==='ember';
  function sprite(key,x,y,size,flip=false){
    const img=art[key],ht=img.height/img.width*size;
    ctx.save();ctx.translate(x,y);if(flip)ctx.scale(-1,1);
    ctx.drawImage(img,-size*.5,-ht,size,ht);ctx.restore();
  }
  function shadow(x,y,size){
    for(let i=0;i<4;i++)oval(ctx,x+3,y-3,size*(.57-i*.068),size*(.16-i*.019),'#07162933');
  }
  for(let y=0;y<b.rows;y++)for(let x=0;x<b.cols;x++){
    const kind=at(x,y),px=(x+.5)*TW,py=(y+.5)*TH;
    if(kind==='water'||kind==='bridge')continue;
    if(kind==='grass'){
      const waters=[[1,0],[-1,0],[0,-1],[0,1]].filter(([dx,dy])=>at(x+dx,y+dy)==='water');
      for(const [dx,dy] of waters){
        for(let i=0;i<5;i++){
          const ox=dx*(.41-rand()*.08)+dy*(rand()-.5),oy=dy*(.41-rand()*.08)+dx*(rand()-.5);
          const size=rand()*9+3,bx=px+TW*ox,by=py+TH*oy;
          oval(ctx,bx+2,by+1,size,size*.65,'#050e2199');
          oval(ctx,bx,by,size*.82,size*.6,fire?'#624033':'#626a61');
          oval(ctx,bx-2,by-1,size*.65,size*.38,snow?'#dfecfd':'#b2a582');
        }
      }
      if(rand()>.68){
        const fx=px+(rand()-.5)*49,fy=py+(rand()-.5)*37;
        const col=rand()>.4?'#fff6c6':'#ffcc39';
        for(let i=0;i<18;i++){
          const ax=Math.round(fx+12*(rand()+rand()-1)),ay=Math.round(fy+7*(rand()+rand()-1));
          ctx.fillStyle='#1a232470';ctx.fillRect(ax,ay,2,3);
          ctx.fillStyle=fire?'#f27023':col;ctx.fillRect(ax-1,ay-1,2,2);
        }
      }
      if(rand()>.85){
        const size=12+rand()*12;
        sprite(snow?'peaks':fire?'basalt':'wildflowers',px+TW*(rand()-.5),py+TH*(rand()-.2),size,rand()>.5);
      }
      continue;
    }
    if(kind==='road')continue;
    const high=b.players===8&&y/b.rows<.2+noise(x/4,y/4)*.06;
    const autumn=fire||b.players===8&&x/b.cols+y/b.rows>1.35;
    const mountain=kind==='mountain';
    const tree=snow||high?'pine':autumn?'maple':noise(x*.25,y*.25)>.64?'maple':'oak';
    const key=mountain?(fire||!high&&!snow&&rand()>.66?'basalt':'peaks'):tree;
    const occupiedAbove=['forest','mountain'].includes(at(x,y-1));
    const size=(mountain?81:70)*(rand()*.3+.83)*(occupiedAbove?1.16:.94);
    const sx=px+rand()*11-5,sy=py+18+rand()*8;
    shadow(sx,sy,size);
    if(!mountain&&rand()>.26){
      const tx=sx+(rand()>.5?1:-1)*24;
      sprite(tree,tx,sy-9,size*.63,rand()>.5);
    }
    sprite(key,sx,sy,size,rand()>.5);
    if(rand()>.47){
      const tx=sx+(rand()>.5?1:-1)*19;
      sprite(mountain||snow||fire?'basalt':'wildflowers',tx,sy+2,10+rand()*16,rand()>.5);
    }
  }
  const outDir=process.env.BANNER_TERRAIN_OUTPUT||path.join('assets','terrain');
  fs.mkdirSync(outDir,{recursive:true});
  const file=path.join(outDir,b.id);
  const preview=createCanvas(560,Math.round(560*h/w));
  const pen=preview.getContext('2d');pen.imageSmoothingQuality='high';
  pen.drawImage(c,0,0,preview.width,preview.height);
  fs.writeFileSync(file+'-map.webp',preview.toBuffer('image/webp',92));
  const pieces=b.players===8?2:1;
  const region=createCanvas(w/pieces,h/pieces);
  for(let i=0;i<pieces*pieces;i++){
    const left=i%pieces*region.width,top=Math.floor(i/pieces)*region.height;
    region.getContext('2d').drawImage(c,-left,-top);
    fs.writeFileSync(file+'-'+i+'.webp',region.toBuffer('image/webp',86));
  }
  console.log(b.name,w,h);
}
(async()=>{
  const art={};
  for(const key of [...textures,...decor])art[key]=await loadImage('assets/terrain/'+key+'.webp');
  for(const m of maps.catalog)if(!process.argv[2]||process.argv[2]===m.id)await draw(maps.get(m.id),art);
})().catch(e=>{console.error(e);process.exitCode=1;});
