'use strict';
const assert=require('node:assert/strict');
const test=require('node:test');
const W=require('../src/world.js');

test('each banner has its own sight and exploration on every map',()=>{
  for(const map of W.maps){
    const humans=Array.from({length:map.players},(_,i)=>i);
    const w=W.create({realm:map.id,mode:'hotseat',humans});
    for(const side of humans){
      const v=W.vision(w,side);
      assert.ok(v.visible(W.home(w,side)));
      assert.ok(v.visible(W.active(w,side).pos));
      const other=W.home(w,(side+1)%map.players);
      assert.equal(v.explored(other),false);
      assert.ok(!v.sites.some(t=>t.pos===other));
    }
  }
});
test('exploration follows intermediate steps, survives reload and does not expose changes',()=>{
  const w=W.create({mode:'hotseat'}),before=W.vision(w,0);
  assert.ok(!before.explored(82));
  assert.ok(W.act(w,{type:'travel',to:261}));
  const copy=JSON.parse(JSON.stringify(w));
  assert.ok(W.validSave(copy));
  const v=W.vision(copy,0);
  assert.ok(v.explored(82)&&!v.visible(82));
  assert.ok(!W.vision(copy,1).explored(82));
  const wolves=W.siteAt(copy,105);
  assert.ok(!v.visible(105));
  wolves.guard=null;wolves.spent=true;
  W.act(copy,{type:'end'});
  const remembered=W.vision(copy,0).sites.find(t=>t.pos===105);
  assert.ok(remembered.guard.some(Boolean)&&!remembered.spent);
});
test('a town alone sees four tiles, a commander alone sees five',()=>{
  const w=W.create(),h=W.active(w),t=W.town(w);
  w.heroes=[];
  let v=W.vision(w,0);
  assert.ok(v.visible(t.pos+4)&&!v.visible(t.pos+5));
  t.owner=null;w.heroes.push(h);v=W.vision(w,0);
  assert.ok(v.visible(h.pos+5)&&!v.visible(h.pos+6));
  assert.ok(!v.visible(h.pos+4+4*W.board(w).cols));
});
test('older adventures start with current sight and painting distinguishes all three states',()=>{
  const w=W.create(),p=w.players[0];
  delete p.explored;delete p.landmarks;
  assert.ok(W.validSave(w));
  assert.ok(p.explored&&p.landmarks);
  W.act(w,{type:'travel',to:261});
  const v=W.vision(w,0),{cols,rows}=W.board(w),pixels=[];
  v.paint({fillRect(x,y){pixels[x+y*cols]=this.fillStyle;}},cols,rows);
  assert.equal(pixels[261],undefined);
  assert.match(pixels[82],/^rgba/);
  assert.equal(pixels[W.home(w,1)],'#000');
});
