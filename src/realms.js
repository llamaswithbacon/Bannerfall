/* The adventure boards are deterministic. Static terrain and adjacency
 * stay out of saves and network messages. A match only carries the map ID
 * and the changing state of the sites, players and commanders. */
(function(root){
  'use strict';
  const catalog=[
    {id:'crossroads',name:'King’s Crossing',players:4,cols:46,rows:34,biome:'verdant',
      description:'Follow the rivers to a contested crossroads.'},
    {id:'frostlake',name:'Glasswater',players:4,cols:52,rows:40,biome:'frost',
      description:'Race around a frozen lake or risk the island causeways.'},
    {id:'cinders',name:'Cinder March',players:4,cols:54,rows:38,biome:'ember',
      description:'Break through volcanic passes and hold the central mines.'},
    {id:'eightrealms',name:'The Eight Crowns',players:8,cols:96,rows:72,biome:'verdant',
      description:'Eight kingdoms surround an inland sea and its treasure islands.'}
  ];
  const NEUTRAL_LAYOUTS={
    crossroads:[
      [0,19,7,'Alderford',4,true,1,[19,7],[17,6]],
      [1,19,7,'Wychwood',5,false,0,[19,7],[17,6]],
      [2,19,7,'Stowbridge',6,true,1,[19,7],[17,6]],
      [3,19,7,'Fenwick',7,false,0,[19,7],[17,6]]
    ],
    frostlake:[
      [0,23,5,'Rimewatch',4,true,1,[23,5],[23,7]],
      [1,23,5,'Barrowmere',5,true,1,[23,5],[23,7]],
      [2,23,5,'Whitethorn',6,true,1,[23,5],[23,7]],
      [3,23,5,'Bleakholt',7,true,1,[23,5],[23,7]],
      [0,3,19,'Frostholm',2,false,0,[3,19],[9,19]],
      [2,3,19,'Galehaven',3,false,0,[3,19],[9,19]]
    ],
    cinders:[
      [0,4,14,'Ashford',4,false,0,[4,14],[10,15]],
      [1,4,14,'Blackbarrow',5,false,0,[4,14],[10,15]],
      [2,4,14,'Redhearth',6,false,0,[4,14],[10,15]],
      [3,4,14,'Sablecrag',7,false,0,[4,14],[10,15]],
      [0,26,4,'Hearthstone',0,true,2,[26,4],[26,9]],
      [2,26,4,'Grimspire',1,true,2,[26,4],[26,9]]
    ],
    eightrealms:[
      [0,13,5,'Oakhaven',0,false,0,[13,5],[13,8],[17,12]],
      [1,13,5,'Dunmore',5,false,0,[13,5],[13,8],[17,12]],
      [2,13,5,'Thornbury',2,false,0,[13,5],[13,8],[17,12]],
      [3,13,5,'Gloomwick',7,false,0,[13,5],[13,8],[17,12]],
      [0,42,12,'Saltwick',1,true,1,[42,12],[42,10]],
      [1,42,12,'Coldharbor',4,true,1,[42,12],[42,10]],
      [2,42,12,'Shroudgate',3,true,1,[42,12],[42,10]],
      [3,42,12,'Sunmere',6,true,1,[42,12],[42,10]],
      [0,24,28,'Highbridge',2,true,2,[24,28],[24,29]],
      [1,24,28,'Ravenrock',7,true,2,[24,28],[24,29]],
      [2,24,28,'Fairford',4,true,2,[24,28],[24,29]],
      [3,24,28,'Moorwatch',1,true,2,[24,28],[24,29]],
      [0,6,31,'Mirehall',3,false,0,[6,31],[11,31]],
      [1,6,31,'Amberfield',6,false,0,[6,31],[11,31]],
      [2,6,31,'Barrowford',5,false,0,[6,31],[11,31]],
      [3,6,31,'Hawkridge',0,false,0,[6,31],[11,31]]
    ]
  };
  const cache=new Map();
  const dirs=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
  const walkable=t=>t==='grass'||t==='road'||t==='bridge';
  function make(meta){
    const {id,cols,rows}=meta;
    const tile=(x,y)=>y*cols+x;
    const cx=cols/2,cy=rows/2;
    const great=id==='eightrealms',ice=id==='frostlake',ash=id==='cinders';
    const homes=[],starts=[],sites=[],roads=[],terrain=[];
    const point=(x,y)=>x>=0&&x<cols&&y>=0&&y<rows;
    const quadrant=(x,y,k)=>[k===1||k===2?cols-1-x:x,k>=2?rows-1-y:y];
    // Both axes are reflected. The home territories have equal supplies
    // and approaches, even where the coastline looks quite irregular.
    function landscape(x,y){
      const u=cx-x-.5,v=cy-y-.5;
      const folds=Math.sin(x*1.7+y*.68)+Math.sin(y*1.25-x*.38)*.7;
      const ridge=Math.sin(.71*x+.44*y)+Math.cos(.47*x-.76*y)+folds*.25;
      const copse=Math.sin(.87*x-.27*y)+Math.sin(.21*x+.81*y)+Math.cos(.64*x+.57*y);
      if(great){
        const lake=Math.hypot(u*.75,v);
        if(lake+folds*.8<16 && lake>7+folds*.7 ||
          u<1.4+Math.sin(.46*y)*.8 && v>10 || v<1.3+Math.sin(.39*x)*.8&&u>14 ||
          x+y<12+folds*1.9)return 'water';
        if(Math.abs(u*.69-v+1)<1.1+Math.sin(x*.4)&&u>20)return 'mountain';
      }else if(ice){
        const lake=Math.hypot(u*.78,v);
        if(lake+folds*.6<11.5&&lake>4.8+folds*.5)return 'water';
        if((x+y<4.5+folds||u<3.2+folds&&v>13))return 'mountain';
      }else if(ash){
        // Twin jagged rifts leave the ore-rich central plateau isolated.
        if(Math.abs(u-(6+Math.sin(y*.46)*2.4+v*.28))<1.35+folds*.32||
          v<1.3+Math.cos(x*.82)*.7&&u>9)return 'water';
        if(Math.abs(u-3)<1.35&&v>6||x+y<4)return 'mountain';
      }else{
        if(u<1.35+.75*Math.sin(y*.52)||v<1.35+.75*Math.cos(x*.6)){
          if(u+v>5.8)return 'water';
        }
      }
      if(x===0||y===0)return x+y<7||ridge>.35?'mountain':'forest';
      if(ridge>(ash?1.1:1.46))return 'mountain';
      if(copse>(ice?.85:1.05)||copse< -2.32)return 'forest';
      return 'grass';
    }
    for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
      terrain.push(landscape(Math.min(x,cols-1-x),Math.min(y,rows-1-y)));
    }
    function clear(x,y,radius=1,water=false){
      for(let a=x-radius;a<=x+radius;a++)for(let b=y-radius;b<=y+radius;b++){
        if(!point(a,b))continue;
        const t=tile(a,b);
        if(!walkable(terrain[t])&&(water||terrain[t]!=='water'))terrain[t]='grass';
      }
    }
    function road(...points){
      roads.push(points.map(([x,y])=>[x,y]));
      for(let k=1;k<points.length;k++){
        const [x,y]=points[k-1],[a,b]=points[k];
        const n=Math.max(1,Math.abs(a-x),Math.abs(b-y));
        for(let i=0;i<=n;i++){
          const px=x+Math.round(i*(a-x)/n),py=y+Math.round(i*(b-y)/n);
          clear(px,py);
          const t=tile(px,py);
          terrain[t]=terrain[t]==='water'||terrain[t]==='bridge'?'bridge':'road';
          // Give a diagonal bridge a cardinal step on either side.
          if(i){
            const lx=x+Math.round((i-1)*(a-x)/n),ly=y+Math.round((i-1)*(b-y)/n);
            if(px!==lx&&py!==ly)for(const edge of [tile(lx,py),tile(px,ly)]){
              if(terrain[edge]==='water')terrain[edge]='bridge';
            }
          }
        }
      }
    }
    function add(kind,x,y,side){
      const pos=tile(x,y);
      if(sites.some(v=>v.pos===pos))throw Error('Overlapping landmarks in '+id);
      clear(x,y,kind==='town'?2:1,true);
      sites.push({kind,pos,homeSide:side,owner:kind==='town'?side:null});
    }
    function neutralTown(x,y,name,house,guarded,level){
      const pos=tile(x,y);
      if(sites.some(v=>v.pos===pos))throw Error('Overlapping landmarks in '+id);
      clear(x,y,2,true);
      sites.push({kind:'town',pos,owner:null,homeSide:null,name,house,guarded,level});
    }
    // The Eight Crowns fits two keeps into each quarter. The western
    // province faces east and its neighbor faces south.
    for(let k=0;k<4;k++){
      const q=(x,y)=>quadrant(x,y,k);
      const path=(...points)=>road(...points.map(([x,y])=>q(x,y)));
      const province=(side,x,y,vertical=false)=>{
        function offset(dx,dy){return q(x+(vertical?dy:dx),y+(vertical?dx:dy));}
        const start=offset(3,0);
        homes[side]=tile(...offset(0,0));starts[side]=tile(...start);
        clear(...start,2,true);
        for(const [kind,dx,dy] of [
          ['town',0,0],['mine',5,-3],['mill',3,5],['shrine',8,3],
          ['chest',-2,3],['chest',3,-3],['chest',10,-1]
        ])add(kind,...offset(dx,dy),side);
        road(offset(0,0),offset(4,0),offset(6,1),offset(9,1),offset(11,0));
        road(offset(3,0),offset(3,4),offset(5,6));
        if(great){
          for(const [kind,dx,dy] of [['mine',-3,-6],['chest',5,-8],['mill',13,-4],
            ['shrine',-4,6],['chest',-5,-1]])add(kind,...offset(dx,dy),side);
        }
      };
      if(great){
        const west=[0,3,4,7][k],north=[1,2,5,6][k];
        province(west,9,19);
        province(north,31,8,true);
        path([9,19],[11,14],[17,12],[21,8],[26,7],[31,8]);
        path([31,8],[36,8],[40,10],[cx,10]);
        path([9,19],[9,24],[12,29],[11,cy]);
        path([20,19],[24,17],[28,18],[31,19],[34,20],[38,19],[cx,19]);
        path([20,19],[23,24],[23,29],[21,32],[21,cy]);
        path([23,29],[28,29],[31,31],[38,31],[42,32],[cx,32]);
        path([38,19],[38,24],[42,28],[42,32],[44,cy]);
        for(const [kind,x,y,seat] of [
          ['mine',17,5,west],['mill',6,9,west],['chest',20,8,north],
          ['shrine',25,24,west],['mine',29,15,north],['chest',24,33,west],
          ['mine',41,18,north],['mill',18,30,west],['chest',45,7,north],
          ['mine',44,33,north],['shrine',46,34,west],['chest',41,35,west]
        ])add(kind,...q(x,y),seat);
      }else{
        province(k,6,6);
        if(ice){
          path([17,6],[21,7],[cx,7]);
          path([6,6],[6,11],[9,16],[9,cy]);
          path([9,16],[13,16],[18,16],[23,18],[cx,18]);
          path([21,7],[22,10],[22,15],[23,18],[23,cy]);
        }else if(ash){
          path([17,6],[18,7],[22,7],[24,9],[cx,9]);
          path([11,12],[10,15],[8,cy]);
          path([10,15],[14,15],[18,14],[23,15],[cx,15]);
          path([23,15],[24,cy]);
        }else{
          path([17,6],[18,5],[cx,5]);
          path([11,12],[8,13],[7,cy]);
          path([11,12],[14,12],[17,14],[cx,14]);
          path([17,14],[19,cy]);
        }
        for(const [kind,x,y] of ice?[
          ['mine',19,4],['mill',6,16],['chest',15,9],['shrine',24,17],['mine',24,19]
        ]:ash?[
          ['mine',21,4],['mill',14,15],['chest',20,12],['shrine',24,13],['mine',25,17]
        ]:[
          ['mine',17,10],['chest',5,14],['shrine',21,15]
        ])add(kind,...q(x,y),k);
      }
    }
    for(const [k,x,y,name,house,guarded,level,...spur] of NEUTRAL_LAYOUTS[id]||[]){
      const q=(px,py)=>quadrant(px,py,k);
      neutralTown(...q(x,y),name,house,guarded,level);
      if(spur.length>1)road(...spur.map(([px,py])=>q(px,py)));
    }
    const neighbors=[];
    for(let t=0;t<terrain.length;t++){
      if(!walkable(terrain[t]))continue;
      const x=t%cols,y=Math.floor(t/cols);
      neighbors[t]=[];
      for(const [dx,dy] of dirs){
        if(!point(x+dx,y+dy)||!walkable(terrain[tile(x+dx,y+dy)]))continue;
        if(dx&&dy&&(!walkable(terrain[tile(x+dx,y)])||!walkable(terrain[tile(x,y+dy)])))continue;
        neighbors[t].push(tile(x+dx,y+dy));
      }
    }
    // Fill inaccessible one-tile clearings with trees, so all patches of
    // open ground drawn on the map are actual destinations.
    const tiles=[starts[0]],passable=new Set(tiles);
    for(let i=0;i<tiles.length;i++)for(const t of neighbors[tiles[i]]){
      if(!passable.has(t)){passable.add(t);tiles.push(t);}
    }
    for(let t=0;t<terrain.length;t++)if(neighbors[t]&&!passable.has(t)){
      terrain[t]='forest';delete neighbors[t];
    }
    return {...meta,homes,starts,sites,roads,tiles,passable,neighbors,terrain};
  }
  function get(id){
    const meta=catalog.find(m=>m.id===id);
    if(!meta)return null;
    if(!cache.has(id))cache.set(id,make(meta));
    return cache.get(id);
  }
  const api={catalog,get};
  root.BannerRealms=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(globalThis);
