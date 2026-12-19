'use strict';
// One in-memory match per host. Nothing outside the game's static allowlist
// can be served, and the network peer cannot submit a replacement game state.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const {createSession,legalArmy} = require('../src/session.js');
const MAX_BODY = 4096;
const MIME={
  '.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.html':'text/html; charset=utf-8',
  '.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'
};
function staticFiles() {
  const root=path.resolve(__dirname,'..'), files=new Map();
  function register(name) {
    const file=path.join(root,name);
    const stat=fs.lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()) return;
    files.set(name,{file,size:stat.size,type:MIME[path.extname(name)]});
  }
  for(const name of ['index.html','src/game.js','src/ai.js','src/engine.js','src/art.js','src/field.js',
    'src/data.js','src/game.css','src/panels.css','src/audio.js','src/online.js','src/town.css','src/town.js',
    'src/vision.js','src/match.js','src/casualties.js','src/casualties.css','src/title.js','src/title.css',
    'src/scouting.css','src/strategy.js','src/realms.js','src/world.js','src/session.js','src/direct.js','src/world.css','src/atlas.js','src/map-view.js','src/adventure-ui.js']) register(name);
  for(const folder of ['action','battlefields','fonts','icons','march','portraits','sprites','towns','units','world','castles','buildings','terrain']) {
    const dir='assets/'+folder;
    if(!fs.lstatSync(path.join(root,dir)).isDirectory()) continue;
    for(const file of fs.readdirSync(path.join(root,dir))) {
      if(/^[a-z0-9-]+\.(woff2|webp|svg)$/.test(file)) register(dir+'/'+file);
    }
  }
  files.set('',files.get('index.html'));
  return files;
}
function json(res,result,status=200) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private'});
  res.end(JSON.stringify(result));
}
function createHost(opts={}) {
  const session=createSession(opts.now);
  const files=staticFiles();
  const server=http.createServer({maxHeaderSize:16384,requestTimeout:10000,headersTimeout:8000},(req,res)=>{
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    if(!req.url.startsWith(session.route)) return json(res,{error:'Not found.'},404);
    const url=req.url.slice(session.route.length);
    if(url==='api' && req.method==='POST'){
      if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) return json(res,{error:'Expected JSON.'},415);
      if(req.headers['sec-fetch-site']==='cross-site') return json(res,{error:'Invalid origin.'},403);
      let size=0;
      const chunks=[];
      req.on('data',chunk=>{
        size+=chunk.length;
        if(size<=MAX_BODY) chunks.push(chunk);
      });
      req.on('end',()=>{
        if(size>MAX_BODY) return json(res,{error:'Request too large.'},413);
        try {
          const answer=session.rpc(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          json(res,answer);
        } catch(err) {
          json(res,{error:err.status?err.message:'The order could not be read.'},err.status||400);
        }
      });
      return;
    }
    const entry=files.get(url.replace(/\?v=[a-z0-9-]+$/i,''));
    if(!entry || !['GET','HEAD'].includes(req.method)) return json(res,{error:'Not found.'},404);
    res.writeHead(200,{'Content-Type':entry.type,'Content-Length':entry.size,
      'Cache-Control':url.startsWith('assets/')?'private, max-age=3600':'no-store'});
    if(req.method==='HEAD') return res.end();
    fs.createReadStream(entry.file).on('error',()=>res.destroy()).pipe(res);
  });
  return {session,server};
}

module.exports={createHost,createSession,legalArmy};
