(function(root){
  'use strict';
  const TOWN=4, HERO=5;
  function light(mask,board,pos,radius){
    const {cols,rows}=board,x=pos%cols,y=Math.floor(pos/cols);
    for(let j=Math.max(0,y-radius);j<=Math.min(rows-1,y+radius);j++){
      const span=Math.floor(Math.sqrt(radius*radius-(j-y)**2));
      mask.fill(1,j*cols+Math.max(0,x-span),j*cols+Math.min(cols,x+span+1));
    }
  }
  function sight(w,side,board){
    const mask=new Uint8Array(board.cols*board.rows);
    for(const t of w.sites)if(t.kind==='town'&&!t.spent&&t.owner===side)light(mask,board,t.pos,TOWN);
    for(const h of w.heroes)if(h.side===side)light(mask,board,h.pos,HERO);
    return mask;
  }
  function update(w,W,events=[]){
    const board=W.board(w);
    for(const side of w.players.keys()){
      const p=w.players[side],mask=sight(w,side,board);
      for(const e of events)if(e.type==='travel'&&e.side===side){
        light(mask,board,e.from,HERO);
        for(const pos of e.path)if(pos!==w.encounter?.pos)light(mask,board,pos,HERO);
      }
      // One bit per tile. Keep the save and room snapshots JSON-compatible.
      const bits=p.explored??=Array(Math.ceil(mask.length/32)).fill(0);
      for(let i=0;i<mask.length;i++)if(mask[i])bits[i>>>5]|=1<<(i&31);
      const known=p.landmarks??={};
      for(const t of w.sites)if(mask[t.pos]||t.kind==='town'&&known[t.pos]?.owner===side){
        known[t.pos]={owner:t.owner,spent:t.spent,guard:t.guard?.slice()??null,garrison:t.garrison?.slice()??null,visited:t.visited?.slice()};
      }
    }
  }
  function view(w,side,W){
    const board=W.board(w),mask=sight(w,side,board),p=w.players[side];
    const visible=t=>!!mask[t];
    const bits=p.explored?.slice();
    const explored=t=>visible(t)||!!(bits?.[t>>>5]&(1<<(t&31)));
    const sites=[];
    for(const t of w.sites){
      if(visible(t.pos))sites.push(t);
      else if(explored(t.pos)&&p.landmarks?.[t.pos]){
        const {pos,kind,name,house,homeSide}=t;
        sites.push({pos,kind,name,house,homeSide,...p.landmarks[pos]});
      }
    }
    function paint(ctx,width,height,pad=0){
      const dx=width/board.cols,dy=height/board.rows;
      for(let j=-pad;j<board.rows+pad;j++){
        for(let x=-pad;x<board.cols+pad;x++){
          const i=Math.min(board.rows-1,Math.max(0,j))*board.cols+Math.min(board.cols-1,Math.max(0,x));
          if(visible(i))continue;
          ctx.fillStyle=explored(i)?'rgba(193,201,210,.49)':'#000';
          ctx.fillRect(Math.round((x+pad)*dx),Math.round((j+pad)*dy),Math.round((x+1)*dx)-Math.round(x*dx),Math.round((j+1)*dy)-Math.round(j*dy));
        }
      }
    }
    const road=t=>explored(t)&&(board.terrain?.[t]==='road'||board.terrain?.[t]==='bridge');
    return {visible,explored,sites,paint,road};
  }
  root.BannerVision={update,view,TOWN,HERO};
  if(typeof module!=='undefined')module.exports=root.BannerVision;
})(globalThis);
