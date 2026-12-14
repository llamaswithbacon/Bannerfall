/* One authoritative match, used by both the browser host and Node.
 * Only a command can change state. Client snapshots are never accepted. */
(function(root){
  'use strict';
  const nodeCrypto=typeof require==='function' ? require('node:crypto') : null;
  const D=root.BannerData||require('./data.js');
  const R=root.BannerRules||require('./engine.js');
  const W=root.BannerWorld||require('./world.js');
  const economy=root.BannerTown.economy;
  function secret(){
    if(nodeCrypto) return nodeCrypto.randomBytes(24).toString('hex');
    const bytes=root.crypto.getRandomValues(new Uint8Array(24));
    return Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  }
  const goodKey = key => typeof key === 'string' && /^[a-f0-9]{48}$/.test(key);
  const ONLINE_FOR = 23000;
  const PROTOCOL = 1;

  function reject(message,status=400) {
    throw Object.assign(new Error(message),{status});
  }
  function matches(a,b) {
    if(!goodKey(a)||!goodKey(b)) return false;
    if(nodeCrypto) return nodeCrypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
    let diff=0;
    for(let i=0;i<48;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
    return diff===0;
  }
  function legalArmy(side, army) {
    if(!Array.isArray(army) || army.length!==6 || !army.every(n=>Number.isInteger(n)&&n>=0&&n<=999)) return false;
    const cat=economy.makeCatalog(D.units[side]);
    // The cheapest building plan capable of producing these exact stacks
    // must obey the same plot, capacity and gold limits as the town UI.
    const plan={
      built:army.map(n=>n>0),
      expanded:army.map((n,i)=>n>cat[i].baseCap),
      troops:army
    };
    return economy.validate(plan,cat).length===0;
  }
  function createSession(now=Date.now,options={}) {
    const owner=options.restore?.owner||secret();
    const route=options.restore?.route||'/play/'+secret()+'/';
    let origin='',match=options.restore?.match||null;
    // This object is for the host's own tab only. Never send it to a player.
    function checkpoint(){return {owner,route,match};}

    function startMatch(config) {
      const first=config.human===1?1:0;
      const map=Object.hasOwn(D.maps,config.map)&&typeof config.map==='string'?config.map:'sungate';
      match={
        id:secret(),game:1,ownerSide:first,guest:null,invite:secret(),
        config:{map,world:config.world===true,town:config.world!==true&&config.town===true,first,mode:'online'},
        rev:1,phase:'waiting',state:null,world:null,events:[],sealed:[null,null],lastSeen:[0,0],agreed:[false,false]
      };
    }
    function startBattle() {
      const m=match;
      const options={...m.config,armies:m.config.town?m.sealed:undefined,seed:parseInt(secret().slice(0,8),16)||1};
      m.world=m.config.world?W.create(options):null;
      m.state=m.world?null:R.create(options);
      m.phase=m.world?'world':'battle';
    }
    function bump(events=[]) {
      match.events=events;
      match.rev++;
    }
    function link(){
      if(options.inviteCode) return options.inviteCode(route,match.invite);
      return origin+route+'#join='+match.invite;
    }
    function peerPresent(side){
      return !!match.guest && match.lastSeen[1-side]!==0 && now()-match.lastSeen[1-side]<ONLINE_FOR;
    }
    function snapshot(side,rev) {
      const m=match;
      m.lastSeen[side]=now();
      const peer=peerPresent(side);
      if(rev===m.rev) return {unchanged:true,peer,rev:m.rev,id:m.id};
      return {
        id:m.id,game:m.game,rev:m.rev,phase:m.phase,config:m.config,
        you:side,peer,ready:m.sealed.map(Boolean),agreed:m.agreed,
        url:side===m.ownerSide && m.invite?link():undefined,
        state:m.state,world:m.world,events:m.events
      };
    }
    function rpc(req) {
      if(!req || req.protocol!==PROTOCOL || typeof req.op!=='string') reject('This game version is incompatible. Refresh the page.');
      const {op,key,id,rev}=req;
      const host=matches(key,owner);
      if(op==='create'){
        if(!host) reject('Only the host can create a match.',403);
        if(!origin && !options.inviteCode) reject('No invitation address is ready yet. Try again shortly.',503);
        if(match && match.phase!=='finished') return snapshot(match.ownerSide);
        startMatch(req.config || {});
        return snapshot(match.ownerSide);
      }
      if(!match) {
        if(host) return {phase:id?'closed':'lobby'};
        if(id) return {phase:'closed'};
        reject('This match is no longer open. Ask the host for a fresh invite.',410);
      }
      const m=match;
      const guest=matches(key,m.guest);
      const side=host?m.ownerSide:1-m.ownerSide;

      if(op==='invitation') {
        if(guest || host) return snapshot(side);
        if(!matches(req.invite,m.invite)) reject('This invitation has expired or was already used. Reopen it in the browser that joined.',403);
        return {phase:'invite',id:m.id,config:m.config,you:side,game:m.game};
      }
      if(op==='join') {
        if(guest) return snapshot(side); // A retry after a lost reply is safe.
        if(id!==m.id || !matches(req.invite,m.invite) || !goodKey(key) || host || matches(key,m.invite))
          reject('That invitation is no longer valid. Ask for a new one.',403);
        m.guest=key;m.invite=null;
        if(m.phase==='waiting') {
          if(m.config.town) m.phase='recruiting';
          else startBattle();
        }
        bump();return snapshot(side);
      }
      if(id && m.id!==id) return {phase:'closed'};
      if(!host && !guest) reject('This player seat is unavailable. Reconnect in the original browser.',403);
      if(op==='sync') return snapshot(side,rev);
      if(id!==m.id) reject('The current match changed. Refresh to reconnect.',409);
      if(op==='replace') {
        if(!host || peerPresent(side) || m.phase==='waiting') reject('The guest is still connected.',409);
        m.guest=null;m.lastSeen[1-side]=0;m.invite=secret();bump();
        return snapshot(side);
      }
      if(op==='leave'){
        match=null;return {phase:'closed'};
      }
      if(op==='recruit') {
        if(m.phase!=='recruiting'||m.sealed[side]) reject('This army was already submitted.',409);
        if(!legalArmy(side,req.army)) reject('These troops exceed your building or gold limits.');
        m.sealed[side]=req.army.slice();
        if(m.sealed.every(Boolean)) startBattle();
        bump();
      } else if(op==='world') {
        if(m.phase!=='world'||m.rev!==rev) reject('The map changed. Synchronizing your turn.',409);
        if(m.world.side!==side) reject('Wait for your turn.',403);
        if(req.command?.type==='rest') reject('Choose a map order.');
        const events=W.act(m.world,req.command);
        if(!events) reject('This map order is unavailable.');
        if(m.world.encounter){
          m.state=W.battle(m.world);
          m.phase='battle';
        } else if(m.world.winner!==null) m.phase='finished';
        bump(events);
      } else if(op==='return') {
        if(m.phase==='world' && rev===m.rev-1) return snapshot(side);
        if(m.phase!=='report'||m.rev!==rev||!W.leaveBattle(m.world))reject('The battle report has changed.',409);
        m.state=null;m.phase='world';bump();
      } else if(op==='command') {
        if(m.phase!=='battle' || m.rev!==rev) reject('The battlefield changed. Synchronizing your turn.',409);
        if(R.active(m.state).side!==side) reject('Wait for your turn.',403);
        const events=R.act(m.state,req.command);
        if(!events) reject('Illegal order. Choose another action.');
        if(m.state.winner!==null) {
          if(m.world) W.settle(m.world,m.state);
          m.phase=m.world && m.world.winner===null?'report':'finished';
        }
        bump(events);
      } else if(op==='concede'){
        if(!['world','battle'].includes(m.phase)||m.rev!==rev) reject('The match has changed. Refresh and try again.',409);
        if(m.world) {
          m.world.winner=1-side;m.world.reason='concede';m.world.actions++;
          if(m.world.encounter) m.world.encounter.resolved=true;
        }
        if(m.state){
          m.state.winner=1-side;m.state.reason='concede';m.state.queue=[];m.state.steps=0;
          m.state.actions++;
        }
        m.phase='finished';bump();
      } else if(op==='rematch'){
        if(m.phase!=='finished') reject('Finish the battle first.',409);
        if(!m.agreed[side]){
          m.agreed[side]=true;
          if(m.agreed.every(Boolean)){
            m.game++;m.config.first=1-m.config.first;m.agreed=[false,false];
            // A rematch uses the same two armies with the opposite initiative.
            startBattle();
          }
          bump();
        }
      } else reject('Unknown order.');
      return snapshot(side);
    }
    return {owner,route,rpc,checkpoint,setPublicOrigin(url){
      const u=new URL(url);
      if(u.protocol!=='https:' && !(u.protocol==='http:' && ['127.0.0.1','localhost','[::1]'].includes(u.hostname)))
        throw Error('Use an HTTPS address for remote play.');
      const changed=origin!==u.origin;
      origin=u.origin;
      if(changed && match && match.invite)bump();
    }};
  }

  const api={createSession,legalArmy,secret};
  root.BannerSession=api;
  if(typeof module!=='undefined' && module.exports)module.exports=api;
})(globalThis);
