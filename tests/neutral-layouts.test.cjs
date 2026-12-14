'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const maps=require('../src/realms.js');

const ORIGINAL_COUNTS={crossroads:40,frostlake:48,cinders:48,eightrealms:144};

function coords(b,pos){return [pos%b.cols,Math.floor(pos/b.cols)];}
function chebyshev(b,a,c){
  const [ax,ay]=coords(b,a),[cx,cy]=coords(b,c);
  return Math.max(Math.abs(ax-cx),Math.abs(ay-cy));
}
function guardedBaseSites(b){
  const guarded=new Set();
  for(let side=0;side<b.players;side++){
    const owned=b.sites.filter(v=>v.homeSide===side);
    const chests=owned.filter(v=>v.kind==='chest');
    const mines=owned.filter(v=>v.kind==='mine');
    if(chests[2])guarded.add(chests[2].pos);
    if(chests.length>4)guarded.add(chests[4].pos);
    for(let i=1;i<mines.length;i++)guarded.add(mines[i].pos);
  }
  return guarded;
}
function bfsReachable(b,start,stops){
  const visited=new Set([start]);
  const queue=[start];
  for(let i=0;i<queue.length;i++){
    const t=queue[i];
    if(t!==start&&stops.has(t))continue;
    for(const n of b.neighbors[t]){
      if(!visited.has(n)){visited.add(n);queue.push(n);}
    }
  }
  return visited;
}

test('existing static site order, homes, and starts are preserved and neutral towns are appended',()=>{
  for(const meta of maps.catalog){
    const b=maps.get(meta.id);
    const origCount=ORIGINAL_COUNTS[meta.id];
    assert.equal(b.homes.length,b.players);
    assert.equal(b.starts.length,b.players);
    assert.equal(new Set([...b.homes,...b.starts]).size,b.players*2);

    const prefix=b.sites.slice(0,origCount);
    const tail=b.sites.slice(origCount);
    assert.equal(prefix.length,origCount);
    assert.ok(prefix.every(v=>v.homeSide!==null));
    assert.ok(tail.every(v=>v.kind==='town'&&v.owner===null&&v.homeSide===null));

    const expectedCount=meta.players===8?[12,16]:[4,6];
    assert.ok(expectedCount.includes(tail.length),`${meta.id} neutral count ${tail.length}`);
    assert.equal(new Set(b.sites.map(v=>v.pos)).size,b.sites.length);
  }
});

test('neutral towns satisfy schema, tradition/guard diversity, naming, symmetry, and clearance rules',()=>{
  const allNames=new Set();
  for(const meta of maps.catalog){
    const b=maps.get(meta.id);
    const neutrals=b.sites.slice(ORIGINAL_COUNTS[meta.id]);

    for(const t of neutrals){
      assert.deepEqual(Object.keys(t).sort(),['guarded','homeSide','house','kind','level','name','owner','pos']);
      assert.equal(t.kind,'town');
      assert.equal(t.owner,null);
      assert.equal(t.homeSide,null);
      assert.equal(typeof t.name,'string');
      assert.ok(t.name.trim().length>=3);
      assert.ok(!allNames.has(t.name),`duplicate town name ${t.name}`);
      allNames.add(t.name);
      assert.ok(Number.isInteger(t.house)&&t.house>=0&&t.house<=7);
      assert.equal(typeof t.guarded,'boolean');
      assert.ok(Number.isInteger(t.level)&&[0,1,2].includes(t.level));
      assert.ok(b.passable.has(t.pos));

      const [x,y]=coords(b,t.pos);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const nt=(y+dy)*b.cols+(x+dx);
        assert.ok(b.passable.has(nt),`${meta.id} gate (${x+dx},${y+dy}) around ${t.name} not passable`);
      }
      for(let wy=Math.max(0,y-2);wy<=Math.min(b.rows-1,y+2);wy++){
        for(let wx=Math.max(0,x-2);wx<=Math.min(b.cols-1,x+2);wx++){
          assert.notEqual(b.terrain[wy*b.cols+wx],'water',`${meta.id} ${t.name} too close to water`);
        }
      }
      for(const other of b.sites){
        if(other===t)continue;
        assert.ok(chebyshev(b,t.pos,other.pos)>=3,`${meta.id} ${t.name} too close to ${other.kind}`);
      }
    }

    assert.ok(neutrals.some(t=>t.guarded),`${meta.id} needs guarded neutral towns`);
    assert.ok(neutrals.some(t=>!t.guarded),`${meta.id} needs unguarded neutral towns`);
    assert.ok(neutrals.some(t=>t.house%2===0),`${meta.id} needs Dawn tradition neutral town`);
    assert.ok(neutrals.some(t=>t.house%2===1),`${meta.id} needs Dusk tradition neutral town`);
    if(meta.players===4){
      assert.ok(neutrals.some(t=>t.house>=4),`${meta.id} needs house outside 0..3`);
    }

    // Verify 180-degree rotational symmetry of neutral town placements, guard status, and level.
    const byPos=new Map(neutrals.map(t=>[t.pos,t]));
    for(const t of neutrals){
      const [x,y]=coords(b,t.pos);
      const rotPos=(b.rows-1-y)*b.cols+(b.cols-1-x);
      const mate=byPos.get(rotPos);
      assert.ok(mate,`${meta.id} ${t.name} missing rotational mate`);
      assert.equal(mate.guarded,t.guarded,`${meta.id} ${t.name} guard symmetry mismatch`);
      assert.equal(mate.level,t.level,`${meta.id} ${t.name} level symmetry mismatch`);
    }
  }
});

test('roads polylines are preserved on the board and connect every neutral town',()=>{
  for(const meta of maps.catalog){
    const b=maps.get(meta.id);
    assert.ok(Array.isArray(b.roads)&&b.roads.length>0);
    const endpoints=new Set();
    for(const poly of b.roads){
      assert.ok(Array.isArray(poly)&&poly.length>=2);
      for(const pt of poly){
        assert.ok(Array.isArray(pt)&&pt.length===2);
        const [x,y]=pt;
        assert.ok(Number.isInteger(x)&&x>=0&&x<b.cols);
        assert.ok(Number.isInteger(y)&&y>=0&&y<b.rows);
        const pos=y*b.cols+x;
        assert.ok(['road','bridge'].includes(b.terrain[pos]),`${meta.id} road point (${x},${y}) is ${b.terrain[pos]}`);
      }
      const [sx,sy]=poly[0],[ex,ey]=poly[poly.length-1];
      endpoints.add(sy*b.cols+sx);
      endpoints.add(ey*b.cols+ex);
    }
    const neutrals=b.sites.slice(ORIGINAL_COUNTS[meta.id]);
    for(const t of neutrals){
      assert.ok(endpoints.has(t.pos),`${meta.id} ${t.name} not connected as a road endpoint`);
    }
  }
});

test('every site remains reachable from every spawn even when towns, shrines, and guarded sites block through travel',()=>{
  for(const meta of maps.catalog){
    const b=maps.get(meta.id);
    const guarded=guardedBaseSites(b);
    const stops=new Set([
      ...b.sites.filter(v=>v.kind==='town'||v.kind==='shrine'||guarded.has(v.pos)).map(v=>v.pos),
      ...b.starts
    ]);
    const strictStops=new Set([
      ...b.sites.filter(v=>v.kind!=='mill').map(v=>v.pos),
      ...b.starts
    ]);
    for(let side=0;side<b.players;side++){
      const visited=bfsReachable(b,b.starts[side],stops);
      const strictVisited=bfsReachable(b,b.starts[side],strictStops);
      for(const v of b.sites){
        assert.ok(visited.has(v.pos),`${meta.id} side ${side} cannot reach ${v.kind} at ${coords(b,v.pos)}`);
        assert.ok(strictVisited.has(v.pos),`${meta.id} side ${side} strictly blocked from ${v.kind} at ${coords(b,v.pos)}`);
      }
    }
  }
});
