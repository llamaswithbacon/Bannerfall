'use strict';
// The Windows launcher starts two local processes for the duration of play.
// Hosts running a reverse proxy can provide their own HTTPS origin instead.
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {createHost} = require('./server.cjs');

function tunnel(local, executable, onExit) {
  return new Promise((resolve,reject)=>{
    let domain, connected=false, ready=false;
    const lines=[];
    const child=spawn(executable,['tunnel','--no-autoupdate','--metrics','127.0.0.1:0','--url',local],
      {stdio:['ignore','pipe','pipe'],windowsHide:true});
    const timer=setTimeout(()=>{
      child.kill();
      reject(new Error('Cloudflare did not connect in time. Check your network and try again.'));
    },75000);
    child.once('error',error=>{clearTimeout(timer);reject(error);});
    child.once('exit',()=>{
      clearTimeout(timer);
      if(ready) onExit();
      else if(lines.some(line=>line.includes('status 429'))) reject(new Error('Cloudflare is busy. Try again later or open index.html and choose Private match, then Host with code.'));
      else reject(new Error('The private connection stopped. '+lines.slice(-2).join(' ')));
    });
    for(const stream of [child.stdout,child.stderr]) {
      let pending='';
      stream.setEncoding('utf8');
      stream.on('data',data=>{
        pending+=data;
        const rows=pending.split(/\r?\n/);pending=rows.pop();
        for(const line of rows){
          if(/ERR|error|failed|status 429/i.test(line)) { lines.push(line.slice(0,240)); if(lines.length>3) lines.shift(); }
          const match=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/i);
          if(match) domain=match[0];
          if(/Registered tunnel connection/i.test(line)) connected=true;
          if(domain && connected && !ready){
            clearTimeout(timer);ready=true;resolve({domain,child});
          }
        }
      });
    }
  });
}
async function start(options={}) {
  const {server,session}=createHost();
  const port=Number(options.port||0);
  server.listen(port,options.bind||'127.0.0.1');
  await once(server,'listening');
  const local='http://127.0.0.1:'+server.address().port;
  let stopped=false;
  let child;
  const close=()=>{
    if(stopped)return;
    stopped=true;
    if(child && child.exitCode===null) child.kill();
    server.close();
    server.closeAllConnections();
  };
  try {
    let origin=options.local?local:options.publicOrigin;
    if(!origin) {
      const onExit=()=>{
        if(!stopped) console.error('The internet connection closed. Restart the host to play again.');
        close();
      };
      const link=await tunnel(local,options.tunnel||'cloudflared',onExit);
      child=link.child;
      origin=link.domain;
    }
    session.setPublicOrigin(origin);
    return {hostURL:local+session.route+'#host='+session.owner,origin,close,server};
  }catch(error){close();throw error;}
}
module.exports={start};
if(require.main===module){
  const local=process.argv.includes('--local');
  console.log(local?'  Opening a loopback test room…':'  Opening the private match host…');
  start({local,port:process.env.BANNERFALL_PORT,publicOrigin:process.env.BANNERFALL_ORIGIN,
    tunnel:process.env.BANNERFALL_TUNNEL}).then(host=>{
    for(const signal of ['SIGINT','SIGTERM','SIGHUP']) process.once(signal,host.close);
    console.log('\n  Ready. Keep this window open while you play.');
    console.log('  Choose Create invite in the browser, then copy the guest link.');
    console.log('\n  Your own local host link is below. Keep it private.\n  '+host.hostURL);
    console.log('\n  Press Ctrl+C to end this session.\n');
    if(process.platform==='win32' && !process.argv.includes('--no-open')) {
      spawn('rundll32.exe',['url.dll,FileProtocolHandler',host.hostURL],{stdio:'ignore',windowsHide:true})
        .on('error',()=>console.log('  Paste your host link into your browser.'));
    }
  }).catch(e=>{console.error('\n  '+e.message);process.exitCode=1;});
}
