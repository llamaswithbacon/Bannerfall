/* One authoritative match, used by both the browser host and Node.
 * Only a command can change state. Client snapshots are never accepted. */
(function(root){
  'use strict';
  const nodeCrypto=typeof require==='function' ? require('node:crypto') : null;
  const D=root.BannerData||require('./data.js');
  const R=root.BannerRules||require('./engine.js');
  const W=root.BannerWorld||require('./world.js');
  const Match=root.BannerMatch||require('./match.js');
  const economy=root.BannerTown.economy;
  const AI=root.BannerAI||require('./ai.js');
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
  function playable(){
    return Array.isArray(D.playable)?D.playable.filter(f=>Array.isArray(D.units[f])&&D.units[f].length===6):[0,1];
  }
  function validFaction(f){
    return Number.isInteger(f)&&playable().includes(f);
  }
  function sanitizeFactions(list,n){
    return Array.from({length:n},(_,i)=>{
      const f=Array.isArray(list)?list[i]:undefined;
      return validFaction(f)?f:i%2;
    });
  }
  function legalArmy(faction, army) {
    if(!validFaction(faction)) return false;
    if(!Array.isArray(army) || army.length!==6 || !army.every(n=>Number.isInteger(n)&&n>=0&&n<=999)) return false;
    const cat=economy.makeCatalog(D.units[faction]);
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

    // Original two-player checkpoints predate per-seat credentials.
    if(match&&!match.guests){
      const m=match;
      m.config.human=m.ownerSide;m.config.humans=[0,1];m.config.realm='vale';
      m.guests=[null,null];m.guests[1-m.ownerSide]=m.guest;delete m.guest;
      W.upgrade(m.world);
      if(m.world)m.world.config.human=m.ownerSide;
    }else if(match?.world)W.upgrade(match.world); // migrates older town economy in multi-seat saves
    // Checkpoints from before the day option keep the limit they were playing under.
    if(match?.config.world&&match.config.dayLimit===undefined)
      match.config.dayLimit=match.world?.config.dayLimit??W.limit({players:{length:W.mapFor(match.config.realm).players}});
    if(match&&Array.isArray(match.config.factions)){
      match.config.factions=sanitizeFactions(match.config.factions,match.guests.length);
    }
    const restored=match?.world||match?.state;
    if(restored&&restored.startedAt==null){
      restored.partialStats=true;Match.clock(restored,now());
    }
    function startMatch(config) {
      const world=config.world===true;
      const defaults=W.configure({...config,realm:world?config.realm:'vale',mode:'online'});
      const {map,human:first,realm,difficulty,dayLimit}=defaults;
      const n=W.mapFor(realm).players;
      const humans=n===2?[0,1]:defaults.humans;
      const factions=Array.isArray(defaults.factions)?sanitizeFactions(defaults.factions,n):
        Array.isArray(config.factions)?sanitizeFactions(config.factions,n):undefined;
      match={
        id:secret(),game:1,ownerSide:first,guests:Array(n).fill(null),invite:secret(),
        config:{map,realm,world,town:!world&&config.town===true,first,human:first,humans,...factions?{factions}:{},difficulty,...world?{dayLimit}:{},mode:'online'},
        rev:1,phase:'waiting',state:null,world:null,events:[],sealed:[null,null],
        lastSeen:Array(n).fill(0),agreed:Array(n).fill(false)
      };
      if(humans.length===1){match.invite=null;startBattle();}
    }
    function openSeats(){
      return match.config.humans.filter(i=>i!==match.ownerSide&&!match.guests[i]);
    }
    function ready(){
      match.invite=null;
      if(match.phase!=='waiting')return;
      if(match.config.town)match.phase='recruiting';
      else startBattle();
    }
    function startBattle() {
      const m=match;
      const options={...m.config,armies:m.config.town?m.sealed:undefined,seed:parseInt(secret().slice(0,8),16)||1};
      m.world=m.config.world?W.create(options):null;
      m.state=m.world?null:R.create(options);
      if(m.state&&m.config.town&&m.muster)m.state.muster=m.muster.slice();
      Match.clock(m.world||m.state,now());
      m.phase=m.world?'world':'battle';
    }
    function bump(events=[]) {
      if(match.phase==='finished')Match.clock(match.world||match.state,now());
      match.events=events;
      match.rev++;
    }
    function link(){
      if(options.inviteCode) return options.inviteCode(route,match.invite);
      return origin+route+'#join='+match.invite;
    }
    function present(i) {
      return match.lastSeen[i]!==0&&now()-match.lastSeen[i]<ONLINE_FOR;
    }
    function roster(){
      return match.guests.map((key,i)=>!match.config.humans.includes(i)?'cpu':
        i!==match.ownerSide&&!key?'open':present(i)?'connected':'away');
    }
    function snapshot(side,rev) {
      const m=match;
      m.lastSeen[side]=now();
      const seats=roster();
      const peer=m.config.humans.every(i=>i===side||present(i));
      if(rev===m.rev)return {unchanged:true,peer,seats,rev:m.rev,id:m.id};
      return {
        id:m.id,game:m.game,rev:m.rev,phase:m.phase,config:m.config,
        you:side,host:m.ownerSide,seats,peer,ready:m.sealed.map(Boolean),agreed:m.agreed,
        url:side===m.ownerSide && m.invite?link():undefined,
        state:m.state,world:m.world,events:m.events
      };
    }
    function worldOrder(m,command){
      const events=W.act(m.world,command);
      if(!events)reject('This map order is unavailable.');
      if(m.world.encounter){
        const simulated=W.resolveGuardians(m.world,AI.choose);
        if(simulated){
          m.state=simulated.state;events.push(simulated.event);
        }else{
          m.state=W.battle(m.world);m.phase='battle';
        }
      }
      if(m.world.winner!==null)m.phase='finished';
      bump(events);
    }
    function battleOrder(m,command){
      const events=W.battleOrder(m.world,m.state,command);
      if(!events)reject('Illegal order. Choose another action.');
      if(m.state.winner!==null){
        if(m.world)W.settle(m.world,m.state);
        m.phase=m.world&&m.world.winner===null?'report':'finished';
      }
      bump(events);
    }
    function acting(m){
      if(m.phase==='world')return m.world.side;
      if(m.phase==='battle')return W.battleSeat(m.state,R.active(m.state).side);
      return null;
    }
    function handToComputer(m,side){
      m.guests[side]=null;m.lastSeen[side]=0;m.agreed[side]=false;
      m.config.humans=m.config.humans.filter(i=>i!==side);
      if(m.world)m.world.config.humans=m.config.humans.slice();
      if(!openSeats().length)ready();
      // A departing human no longer blocks a rematch everyone else accepted.
      if(m.phase==='finished'&&m.config.humans.some(i=>m.agreed[i]))rematch(m);
    }
    function rematch(m){
      if(!m.config.humans.every(i=>m.agreed[i]))return;
      m.game++;m.config.first=(m.config.first+1)%m.guests.length;m.agreed.fill(false);
      if(m.config.town&&!m.sealed.every(Boolean)){
        m.state=null;m.world=null;m.phase='recruiting';
        return;
      }
      // A rematch uses the same armies with the next initiative.
      startBattle();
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
      const claimed=m.guests.findIndex(token=>matches(key,token));
      const guest=claimed!==-1;
      const side=host?m.ownerSide:claimed;
      if(op==='invitation') {
        if(guest || host) return snapshot(side);
        if(!matches(req.invite,m.invite)||!openSeats().length)reject('This invitation has expired or was already used. Reopen it in the browser that joined.',403);
        return {phase:'invite',id:m.id,config:m.config,you:openSeats()[0],game:m.game,seats:roster(),host:m.ownerSide,waiting:m.phase==='waiting'};
      }
      if(op==='join') {
        if(guest&&id===m.id)return snapshot(side);
        const available=openSeats();
        if(id!==m.id||!matches(req.invite,m.invite)||!goodKey(key)||host||matches(key,m.invite)||!available.length)
          reject('That invitation is no longer valid. Ask for a new one.',403);
        const reqSeat=req.seat&&typeof req.seat==='object'?req.seat.seat:req.seat;
        const reqFaction=req.faction!==undefined?req.faction:(req.seat&&typeof req.seat==='object'?req.seat.faction:undefined);
        const seat=available.includes(reqSeat)?reqSeat:available[0];
        if(reqFaction!==undefined){
          if(!validFaction(reqFaction))reject('Choose a valid faction.');
          if(m.phase!=='waiting')reject('Factions cannot be changed after the match starts.',409);
          m.config.factions??=sanitizeFactions(null,m.guests.length);
          m.config.factions[seat]=reqFaction;
        }
        m.guests[seat]=key;
        if(!openSeats().length)ready();
        bump();return snapshot(seat);
      }
      if(id && m.id!==id) return {phase:'closed'};
      if(!host && !guest) reject('This player seat is unavailable. Reconnect in the original browser.',403);
      if(op==='sync') return snapshot(side,rev);
      if(id!==m.id) reject('The current match changed. Refresh to reconnect.',409);
      if(op==='replace'||op==='computer') {
        const target=req.seat??(m.guests.length===2?1-side:m.config.humans.find(i=>i!==side&&!present(i)));
        if(!host||target===side||!m.config.humans.includes(target)||present(target)||
           op==='replace'&&(!m.guests[target]||m.phase==='waiting'||openSeats().length)||
           op==='computer'&&m.guests.length===2)reject('This seat cannot be replaced right now.',409);
        if(op==='computer')handToComputer(m,target);
        else {m.guests[target]=null;m.lastSeen[target]=0;m.invite=secret();}
        bump();return snapshot(side);
      }
      if(op==='faction'){
        if(!['waiting','finished'].includes(m.phase)) reject('Factions can only be changed before a match starts.',409);
        const target=req.seat===undefined?side:req.seat;
        if(!Number.isInteger(target)||target<0||target>=m.guests.length) reject('Choose a valid seat.');
        const allowed=target===side||(host&&(m.phase==='waiting'?!m.guests[target]:!m.config.humans.includes(target)));
        if(!allowed) reject('You can only choose your own faction.',403);
        if(!validFaction(req.faction)) reject('Choose a valid faction.');
        const current=m.config.factions?.[target]??(target%2);
        if(!Array.isArray(m.config.factions)||current!==req.faction){
          m.config.factions??=sanitizeFactions(null,m.guests.length);
          m.config.factions[target]=req.faction;
          if(m.phase==='finished'){
            m.agreed.fill(false);
            if(m.config.town)m.sealed=[null,null];
          }
          bump();
        }
        return snapshot(side);
      }
      if(op==='start'){
        if(!host||m.guests.length===2||m.phase!=='waiting'||rev!==m.rev)reject('Only the host can start this lobby.',409);
        for(const i of openSeats())handToComputer(m,i);
        bump();return snapshot(side);
      }
      if(op==='leave'){
        if(host||m.guests.length===2)match=null;
        else {
          if(m.phase==='waiting'){
            m.guests[side]=null;m.lastSeen[side]=0;
          }else handToComputer(m,side);
          bump();
        }
        return {phase:'closed'};
      }
      if(op==='bot'){
        if(!host||!m.world||!['world','battle'].includes(m.phase)||m.config.humans.includes(acting(m)))
          reject('Only the host can advance a computer turn.',403);
        if(m.rev!==rev)reject('The turn has changed.',409);
        if(m.phase==='world')worldOrder(m,W.choose(m.world));
        else battleOrder(m,AI.choose(m.state));
        return snapshot(side);
      }
      if(op==='recruit') {
        if(m.phase!=='recruiting'||m.sealed[side]) reject('This army was already submitted.',409);
        const faction=m.config.factions?.[side]??(side%2);
        if(!legalArmy(faction,req.army)) reject('These troops exceed your building or gold limits.');
        const purchases=Match.muster(faction,req.army,req.plan);
        if(req.plan!==undefined&&!purchases)reject('Invalid town purchases.');
        m.muster??=[null,null];m.muster[side]=purchases;
        m.sealed[side]=req.army.slice();
        if(m.sealed.every(Boolean)) startBattle();
        bump();
      } else if(op==='world') {
        if(m.phase!=='world'||m.rev!==rev) reject('The map changed. Synchronizing your turn.',409);
        if(m.world.side!==side) reject('Wait for your turn.',403);
        if(req.command?.type==='rest') reject('Choose a map order.');
        worldOrder(m,req.command);
      } else if(op==='return') {
        if((m.phase==='world'||m.phase==='finished')&&rev===m.rev-1)return snapshot(side);
        if(m.phase!=='report'||m.rev!==rev||!W.leaveBattle(m.world))reject('The battle report has changed.',409);
        m.state=null;m.phase=m.world.winner===null?'world':'finished';bump();
      } else if(op==='command') {
        if(m.phase!=='battle'||m.rev!==rev)reject('The battlefield changed. Synchronizing your turn.',409);
        if(acting(m)!==side)reject('Wait for your turn.',403);
        battleOrder(m,req.command);
      } else if(op==='concede'){
        if(!['world','battle'].includes(m.phase)||m.rev!==rev) reject('The match has changed. Refresh and try again.',409);
        if(m.world&&m.world.players[side].defeated)reject('This banner has already fallen.',409);
        if(m.state){
          const flank=[0,1].find(i=>W.battleSeat(m.state,i)===side);
          if(flank===undefined||m.state.neutral===flank&&m.guests.length>2)reject('Wait for this battle to finish.',409);
          m.state.winner=1-flank;m.state.reason='concede';m.state.queue=[];m.state.steps=0;
          m.state.actions++;
          if(m.world&&m.guests.length>2){
            W.settle(m.world,m.state);
            // A decided match keeps its final field: the encounter stays resolved.
            if(m.world.winner===null&&W.leaveBattle(m.world))m.state=null;
          }
        }
        if(m.world){
          if(m.world.encounter&&m.guests.length===2){
            Match.settle(m.world,m.state);
            m.world.encounter.resolved=true;
          }
          if(m.world.winner===null&&!m.world.players[side].defeated)W.concede(m.world,side);
        }
        m.phase=m.world&&m.world.winner===null?'world':'finished';bump();
      } else if(op==='rematch'){
        if(m.phase!=='finished') reject('Finish the battle first.',409);
        if(!m.agreed[side]){
          m.agreed[side]=true;
          rematch(m);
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
