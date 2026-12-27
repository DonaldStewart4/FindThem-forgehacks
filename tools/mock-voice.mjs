// tools/mock-voice.mjs: a pretend voice proxy, for testing voice mode without any keys or cost.
// Its "AI" is a few fixed rules and its "voice" is a quiet hum. It is never part of the app.
//   node tools/mock-voice.mjs   → http://localhost:9101
// Open http://localhost:8000/?proxy=http://localhost:9101 , or run tools/browser/voice-check.mjs.
// Set TOKEN=1 to hand out a pretend listening token (voice-check.mjs brings its own pretend socket).
import { createServer } from 'node:http';
const H={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'*'};
let n=0; const log=[];
const call=(name,args={})=>({call:{id:`c${++n}`,name,args}});
function brain(b){
  const m=b.messages.at(-1);
  if(m.role==='tool'){ const r=JSON.parse(m.content); if(r.ok&&r.what) return [{t:`I'm showing it on the map: ${r.what}. The chance is ${r.chance||''}.`}]; return [{t:r.problem?`Sorry. ${r.problem}`:'Okay. '}]; }
  const w=m.content.toLowerCase(); let x;
  if(w.includes('(app:')) return [{t:'The map is ready. Start with the first place on the list. Do you want me to show it?'}];
  if(/last seen (at|near) (.+)/.test(w)) { x=w.match(/last seen (?:at|near) (.+?)(?: about (\d+) minutes.*)?$/); return [{t:'Thank you. '},...(x[2]?[call('set_details',{minutes_since_seen:+x[2]})]:[]),call('set_last_seen',{place:x[1]})]; }
  if(x=w.match(/show (?:me )?spot (\d)/)) return [{t:'Here it is. '},call('show_on_map',{target:'spot',number:+x[1]})];
  if(x=w.match(/show route (\w)/)) return [call('show_on_map',{target:'route',letter:x[1].toUpperCase()})];
  if(x=w.match(/take route (\w)/)) return [call('take_route',{letter:x[1].toUpperCase()})];
  if(w.includes('finished')) return [call('finish_route',{result:'searched_nobody_found'})];
  if(x=w.match(/saw (?:her|him|them) (?:at|near) (.+?) (\d+) minutes/)) return [call('report_sighting',{place:x[1],minutes_ago:+x[2],direction:'NE',sure:'probably'})];
  if(x=w.match(/tell everyone (.+)/)) return [call('send_message',{text:x[1]})];
  if(x=w.match(/open (.+)/)) return [call('open_screen',{screen:x[1].replaceAll(' ','_')})];
  if(w.includes('demo')) return [call('start_demo')];
  if(w.includes('zoom')) return [call('move_map',{how:'zoom_in'})];
  if(w.includes('tap')) return [{t:'Tap the spot on the map. '},call('ask_for_tap')];
  if(w.includes('spanish')) return [call('change_setting',{language:'es'})];
  if(w.includes('found her')) return [call('report_found',{place:'my location'})];
  if(w.includes('scared')) return [{t:"That's a lot to carry, and you're doing the right things. We will find her. "},{t:'She is 1.7 miles away. '},{t:'Shall we look at the first place together?'}];
  return [{t:'I heard you.'}];
}
createServer(async(q,r)=>{
  if(q.method==='OPTIONS'){r.writeHead(204,H);return r.end();}
  let s='';for await(const c of q)s+=c;
  if(q.url==='/live'){r.writeHead(200,H);return r.end('{"live":true}');}
  if(q.url==='/log'){r.writeHead(200,H);return r.end(JSON.stringify(log.slice(-3)));}
  if(q.url==='/live-token'){r.writeHead(process.env.TOKEN?200:503,H);return r.end('{"token":"pretend"}');}
  const b=JSON.parse(s||'{}');
  if(q.url==='/live-speak'){const N=Math.round(24000*Math.min(2.5,b.text.length*0.03));const p=Buffer.alloc(N*2);for(let i=0;i<N;i++)p.writeInt16LE(Math.sin(i/30)*600*(1+Math.sin(i/2500)),i*2);r.writeHead(200,{...H,'Content-Type':'application/octet-stream'});return r.end(p);}
  if(q.url==='/converse'){log.push(b);console.log(JSON.stringify(b.messages.at(-1)).slice(0,300));r.writeHead(200,H);for(const e of brain(b)){r.write(JSON.stringify(e)+'\n');await new Promise(z=>setTimeout(z,60));}r.end('{"end":true}\n');return;}
  r.writeHead(404,H);r.end();
}).listen(Number(process.argv[2])||9101,'127.0.0.1');
