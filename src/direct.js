/* Each guest has a private data channel to the host. The signaling ID
 * locates a browser. It is independent of the per-seat credential.
 * No broker connection or library load occurs during offline play. */
(function(root){
  'use strict';
  const S=root.BannerSession;
  const storageKey='bannerfall-room-v1-'+location.pathname;
  const msg='The other browser could not be reached. Check the connection and keep both tabs open.';
  const fail=(message,status)=>Object.assign(new Error(message),{status});
  const validSecret=key=>typeof key==='string' && /^[0-9a-f]{48}$/.test(key);
  const hostId=route=>'bannerfall-'+route.slice(6,30);
  function encode(route,invite) {
    const raw=route.slice(6,30)+invite;
    return 'BF1-'+btoa(String.fromCharCode(...raw.match(/../g).map(v=>parseInt(v,16))))
      .replaceAll('+','-').replaceAll('/','_');
  }
  function decode(code) {
    const value=String(code).replace(/\s/g,'');
    if(!/^BF1-[a-zA-Z0-9_-]{48}$/.test(value))return null;
    const raw=Array.from(atob(value.slice(4).replaceAll('-','+').replaceAll('_','/')),v=>v.charCodeAt(0).toString(16).padStart(2,'0')).join('');
    return {id:'bannerfall-'+raw.slice(0,24),invite:raw.slice(24)};
  }
  function setup(code){
    if(!code) return {host:true};
    const info=decode(code);
    if(!info)throw fail('Paste the entire code, including BF1- at the start.');
    const keyName='bannerfall-seat-'+info.id;
    let key;
    try{key=localStorage.getItem(keyName);}catch{/* optional */}
    if(!validSecret(key))key=S.secret();
    try{localStorage.setItem(keyName,key);}catch{/* keep it just for this tab */}
    return {host:false,...info,key};
  }
  function restore() {
    try{
      if(performance.getEntriesByType('navigation')[0]?.type!=='reload')return null;
      const data=JSON.parse(sessionStorage.getItem(storageKey));
      if(data?.host && validSecret(data.saved?.owner) && /^\/play\/[0-9a-f]{48}\/$/.test(data.saved.route)
        && data.saved.match) return data;
      if(data?.host===false && validSecret(data.key) && validSecret(data.invite) && /^bannerfall-[0-9a-f]{24}$/.test(data.id))return data;
    }catch{/* No live match in this tab. */}
    return null;
  }
  function forget(){
    try{sessionStorage.removeItem(storageKey);}catch{/* no session storage */}
  }
  function library() {
    if(root.Peer)return Promise.resolve();
    if(!root.RTCPeerConnection) return Promise.reject(fail('This browser does not support direct matches. Use the Windows invite link instead.'));
    return new Promise((resolve,reject)=>{
      const js=document.createElement('script');
      js.src='src/vendor/peerjs.min.js';
      js.onload=resolve;
      js.onerror=()=>reject(fail('Could not load the multiplayer library. Extract the whole game folder first.'));
      document.head.append(js);
    });
  }
  function create(options,notify){
    const host=options.host;
    const session=host?S.createSession(Date.now,{inviteCode:encode,restore:options.saved}):null;
    const id=host?hostId(session.route):options.id;
    const key=host?session.owner:options.key;
    const links=new Set(),waiting=new Map();
    let peer,channel,connecting,closed=false,seq=0,reconnectTimer,savedRev=-1;

    function persist(result){
      if(result.phase==='closed') {forget();return;}
      if(result.unchanged || result.phase==='lobby'||result.phase==='invite'||savedRev===result.rev)return;
      savedRev=result.rev;
      if(host)options.saved=session.checkpoint();
      try{sessionStorage.setItem(storageKey,JSON.stringify(options));}catch{/* Play can continue without refresh recovery. */}
    }
    function run(body){
      const reply=session.rpc(body);
      persist(reply);
      // Keep the host UI as isolated from the authoritative object as a guest.
      return structuredClone(reply);
    }
    function receive(c) {
      if(!host || links.size>=16 || c.label!=='bannerfall-v1'){c.close();return;}
      links.add(c);
      const drop=()=>links.delete(c);
      c.on('close',drop);c.on('error',drop);
      c.on('data',raw=>{
        if(closed||typeof raw!=='string'||raw.length>4200){c.close();return;}
        let seq,reply;
        try{
          const packet=JSON.parse(raw);
          if(!Number.isSafeInteger(packet.seq)||!packet.body || typeof packet.body!=='object')return;
          seq=packet.seq;
          const body=packet.body;
          if(body.key===key||['create','replace','start','bot','computer'].includes(body.op))throw fail('Only the host can do that.',403);
          reply={seq,value:run(body)};
        }catch(e){
          reply={seq,error:e.status?e.message:'Invalid order.',status:e.status||400};
        }
        if(c.open)c.send(JSON.stringify(reply));
      });
    }
    function startPeer() {
      return new Promise((resolve,reject)=>{
        let opening=true;
        const opts={secure:true,debug:0};
        const client=peer=host?new root.Peer(id,opts):new root.Peer(opts);
        const timer=setTimeout(()=>reject(fail('The match service did not respond. Check your internet connection.')),18000);
        client.on('open',()=>{opening=false;clearTimeout(timer);resolve();});
        client.on('connection',receive);
        client.on('call',call=>call.close());
        client.on('error',error=>{
          if(opening){
            clearTimeout(timer);
            reject(fail(error.type==='unavailable-id'?'This host seat is still reconnecting. Try again in a moment.':
              'Could not open the match service. Check your connection and retry.'));
          }else if(error.type==='peer-unavailable' && channel && !channel.open){
            channel.close();
          }
        });
        client.on('disconnected',()=>{
          if(closed||client.destroyed||client!==peer) return;
          clearTimeout(reconnectTimer);
          reconnectTimer=setTimeout(()=>{
            if(!closed && client.disconnected && !client.destroyed) {
              try{client.reconnect();}catch{/* Existing data channels can still play. */}
            }
          },2000);
        });
      });
    }
    async function open(){
      await library();
      if(closed)throw fail(msg);
      await startPeer();
    }
    function link(){
      if(channel?.open)return Promise.resolve(channel);
      if(connecting)return connecting;
      connecting=new Promise((resolve,reject)=>{
        const c=channel=peer.connect(id,{label:'bannerfall-v1',reliable:true,serialization:'binary'});
        if(!c)return reject(fail(msg));
        const timer=setTimeout(()=>{reject(fail(msg));c.close();},16500);
        const drop=()=>{
          clearTimeout(timer);
          reject(fail(msg));
          if(c!==channel)return;
          channel=null;
          for(const waiter of waiting.values()) waiter.reject(fail(msg));
          waiting.clear();
        };
        c.on('open',()=>{clearTimeout(timer);resolve(c);});
        c.on('close',drop);c.on('error',drop);
        c.on('data',raw=>{
          if(closed||c!==channel||typeof raw!=='string'||raw.length>240000)return;
          let reply;
          try{reply=JSON.parse(raw);}catch{return;}
          if(reply.closed){notify();return;}
          const waiter=waiting.get(reply.seq);
          if(!waiter)return;
          waiting.delete(reply.seq);
          if(reply.error)waiter.reject(fail(reply.error,reply.status));
          else if(reply.value){persist(reply.value);waiter.resolve(reply.value);}
          else waiter.reject(fail(msg));
        });
      }).finally(()=>{connecting=null;});
      return connecting;
    }
    async function request(body) {
      if(closed) throw fail(msg);
      const request={protocol:1,key,...body};
      if(host)return run(request);
      const c=await link();
      return new Promise((resolve,reject)=>{
        const token=++seq;
        const timer=setTimeout(()=>{
          waiting.delete(token);reject(fail(msg));c.close();
        },9000);
        waiting.set(token,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
        c.send(JSON.stringify({seq:token,body:request}));
      });
    }
    function close(ended=false) {
      if(closed)return;
      closed=true;clearTimeout(reconnectTimer);
      if(ended && host)for(const c of links)if(c.open)c.send(JSON.stringify({closed:true}));
      for(const waiter of waiting.values())waiter.reject(fail(msg));
      waiting.clear();
      if(ended && host)setTimeout(()=>peer?.destroy(),160);
      else peer?.destroy();
    }
    return {open,request,close};
  }
  root.BannerDirect={create,setup,restore,forget,encode,decode};
})(globalThis);
