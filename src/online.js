/* The same order queue serves private HTTP links and WebRTC data channels.
 * The player key lives in browser storage, never in the invitation. */
(function(root) {
  'use strict';
  const address=new URL(location.href);
  const params=new URLSearchParams(address.hash.slice(1));
  const valid=v=>typeof v==='string' && /^[a-f0-9]{48}$/.test(v);
  const served=/^https?:$/.test(address.protocol) && /^\/play\/[a-f0-9]{48}\/$/.test(address.pathname);
  const marker='bf-private-'+address.pathname;
  function read() {
    try{return JSON.parse(localStorage.getItem(marker))||{};}catch{return {};}
  }
  function write(data) {
    try{localStorage.setItem(marker,JSON.stringify(data));}catch{/* session continues in memory */}
  }
  function freshKey(){
    const bytes=new Uint8Array(24);
    crypto.getRandomValues(bytes);
    return Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
  }
  const saved=served?read():{};
  const owner=valid(params.get('host'))?params.get('host'):!params.has('join') && saved.owner?saved.key:null;
  const invite=valid(params.get('join'))?params.get('join'):saved.invite;
  const key=served ? owner || (valid(saved.key)&&!saved.owner?saved.key:freshKey()) : '';
  let current=null, handlers=null, timer=null, generation=0, active=false;
  let directOptions=served?null:root.BannerDirect.restore(),direct=null;
  let chain=Promise.resolve();
  function available(){return Boolean(directOptions||served && (owner || valid(invite) || valid(saved.key)));}
  function isHost(){return directOptions?directOptions.host:Boolean(owner);}
  function isDirect(){return !!directOptions;}
  function useCode(code){
    if(/^https?:\/\//i.test(code)) {
      let fragment;
      try{fragment=new URLSearchParams(new URL(code).hash.slice(1)).get('match');}catch{/* invalid */}
      if(!fragment) throw new Error('Use a Bannerfall invite link or a code starting with BF1-.');
      code=fragment;
    }
    directOptions=root.BannerDirect.setup(code);
  }
  function inviteURL(value){
    if(!isDirect())return value;
    const page=address.protocol==='https:'&&!served ? address.origin+address.pathname :
      'https://llamaswithbacon.github.io/Bannerfall/';
    return page+'#match='+value;
  }
  function landingCode(){return !served&&params.get('match');}
  function remember() {
    if (!served) return;
    write({key,owner:Boolean(owner),invite:idForRefresh()});
    if(read().key===key) history.replaceState(null,'',location.pathname);
  }
  function idForRefresh() {return owner?null:invite;}

  async function request(body) {
    if(direct) return direct.request(body);
    const ac=new AbortController();
    const timeout=setTimeout(()=>ac.abort(),8500);
    try {
      const response=await fetch('api',{method:'POST',cache:'no-store',signal:ac.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({protocol:1,key,...body})});
      const reply=await response.json();
      if(!response.ok) throw Object.assign(new Error(reply.error||'The match host declined this request.'),{status:response.status});
      return reply;
    } catch(error) {
      if(error.status) throw error;
      throw new Error('Cannot reach the host. Keep the hosting window open and check your connection.');
    } finally {clearTimeout(timeout);}
  }
  // Commands and refreshes share one queue. A late poll can never overwrite
  // a newer command or move our local board back a turn.
  function enqueue(task) {
    const mine=generation;
    const run=chain.then(()=>mine===generation?task(mine):undefined);
    chain=run.catch(()=>{});
    return run;
  }
  function schedule() {
    clearTimeout(timer);
    if(!active || !current?.id || current.phase==='invite') return;
    timer=setTimeout(()=>sync().catch(()=>{}),document.hidden?4500:direct?450:950);
  }
  async function deliver(reply,mine) {
    if(mine!==generation) return;
    handlers.onStatus(true,reply.peer,reply.seats);
    if(!reply.unchanged){
      current=reply;
      await handlers.onPacket(reply);
    }
    if(mine===generation) schedule();
  }
  function sync(force=false) {
    if(!active||!current?.id||current.phase==='invite') return Promise.resolve();
    return enqueue(async mine=>{
      if(!current?.id||!active) return;
      try{
        const reply=await request({op:'sync',id:current.id,rev:force?-1:current.rev});
        await deliver(reply,mine);
      }catch(error){
        if(mine!==generation) return;
        if(error.status===403 || error.status===410) {
          active=false;handlers.onClosed();return;
        }
        handlers.onStatus(false);
        schedule();
      }
    });
  }
  function disconnect(keep=false){
    active=false;current=null;generation++;clearTimeout(timer);
    direct?.close(!keep);direct=null;
    if(!keep && directOptions){root.BannerDirect.forget();directOptions=null;}
  }
  function connect(listeners,config) {
    disconnect(true);handlers=listeners;active=true;
    return enqueue(async mine=>{
      if(directOptions){
        direct=root.BannerDirect.create(directOptions,()=>{if(mine===generation)handlers.onClosed();});
        await direct.open();
        if(mine!==generation)return;
      }
      remember();
      const reply=await request(config?{op:'create',config}:isHost()?{op:'sync'}:{op:'invitation',invite:directOptions?.invite||invite});
      await deliver(reply,mine);
    });
  }
  function create(config) {
    if(!isHost()) return Promise.reject(new Error('Open the match from the host window.'));
    active=true;
    return enqueue(async mine=>{
      await deliver(await request({op:'create',config}),mine);
    });
  }
  function join(seat) {
    return enqueue(async mine=>{
      const reply=await request({op:'join',invite:directOptions?.invite||invite,id:current.id,seat});
      remember();await deliver(reply,mine);
    });
  }
  function send(op,payload={}) {
    if(!active||!current?.id) return Promise.reject(new Error('This match is closed.'));
    const id=current.id, rev=current.rev;
    return enqueue(async mine=>{
      clearTimeout(timer);
      try{
        const reply=await request({op,id,rev,...payload});
        await deliver(reply,mine);
      } catch(e) {
        if(mine===generation) {
          if(!e.status) handlers.onStatus(false);
          // A dropped reply may follow a successful command. Always ask for
          // the authoritative position instead of repeating an order.
          queueMicrotask(()=>sync(true).catch(()=>{}));
        }
        throw e;
      }
    });
  }
  async function replaceGuest(seat) {
    await send('replace',{seat});
    return current.url;
  }
  document.addEventListener('visibilitychange',()=>{
    if(active && !document.hidden) {clearTimeout(timer);sync().catch(()=>{});}
  });
  window.addEventListener('pagehide',()=>direct?.close());
  root.BannerOnline={available,isHost,isDirect,useCode,inviteURL,landingCode,connect,disconnect,create,join,send,replaceGuest};
})(globalThis);
