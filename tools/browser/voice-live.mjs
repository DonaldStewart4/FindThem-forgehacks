// A whole spoken conversation with the REAL services: Deepgram hears, the AI answers, James talks.
// The James voice also plays the person, straight into a pretend microphone. Costs a few cents.
//   Start: python3 -m http.server 8000, node tools/dev-proxy.mjs (keys in proxy/.dev.vars) and a
//   headless Chrome:  --headless=new --remote-debugging-port=9337 --autoplay-policy=no-user-gesture-required
//   Run:   SAY='Take route A.|Yes.' node tools/browser/voice-live.mjs 8000 9100 9337    (a line starting with ! talks over the app)
import { Tab, sleep, closeAllTabs } from './cdp.mjs';
const [web = 8000, proxy = 9100, chrome = 9337] = process.argv.slice(2).map(Number);
// SITE and WORKER: test the published site instead of the one on this computer.
const SITE = process.env.SITE || `http://localhost:${web}/?db=&proxy=http://localhost:${proxy}`;
const WORKER = process.env.WORKER || `http://localhost:${proxy}`;
const tab = await Tab.open(chrome);
await tab.send('Network.enable');
await tab.send('Network.setCacheDisabled', { cacheDisabled: true }); // always the newest files
await tab.send('Network.setBypassServiceWorker', { bypass: true });
await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  let mic, out; window.t = { sound: 0, closes: [] };
  navigator.mediaDevices.getUserMedia = async () => { mic = new AudioContext(); out = mic.createMediaStreamDestination(); const quiet = mic.createConstantSource(); quiet.offset.value = 0; quiet.connect(out); quiet.start(); return out.stream; };
  // When does the app's own voice start?
  const begin = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { if (!this.person && !t.sound) t.sound = performance.now(); return begin.apply(this, a); };
  const Real = WebSocket; window.WebSocket = class extends Real { constructor(u, p) { super(u, p); if (String(u).includes('deepgram')) { t.socket = this; this.addEventListener('close', (e) => t.closes.push(e.code + ' ' + e.reason)); this.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.transcript) t.first ||= performance.now(); if (m.event === 'EndOfTurn') { t.heard = m.transcript; t.final = performance.now(); } }); } } };
  // Loads a line first, then plays it into the microphone. Resolves when the talking is over.
  window.person = async (text) => {
    const res = await fetch('${WORKER}/live-speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, lang: 'en' }) });
    const pcm = new Int16Array((await res.arrayBuffer()).slice(0)); let end = pcm.length; while (end > 0 && Math.abs(pcm[end - 1]) < 300) end--;
    const b = mic.createBuffer(1, end, 24000); const d = b.getChannelData(0); for (let i = 0; i < end; i++) d[i] = pcm[i] / 32768;
    const s = mic.createBufferSource(); s.person = true; s.buffer = b; s.connect(out);
    t.sound = 0; t.heard = ''; t.final = 0; t.hush = 0; t.first = 0; t.began = performance.now(); s.start(); const spy = setInterval(() => { if (look().look !== 'speaking') { t.hush ||= performance.now(); clearInterval(spy); } }, 20); await new Promise((r) => { s.onended = r; }); t.ended = performance.now();
  };
  window.look = () => { const $ = (id) => document.getElementById(id); return { look: $('voice').dataset.look, caption: $('voice-caption').textContent, who: $('voice-caption').dataset.who, card: $('voice-card').hidden ? null : $('voice-card-text').textContent, call: $('voice-action').textContent }; };` });
await tab.go(SITE);
await tab.waitFor("!document.getElementById('start-talk').hidden", 12000, 'the Talk button');
await tab.eval("document.getElementById('start-talk').click()");
// The app has finished talking and has been listening for a moment.
const quiet = async (ms = 15000) => { const t0 = Date.now(); let since = 0; while (Date.now() - t0 < ms) { if ((await tab.eval('look().look')) === 'listening') { since ||= Date.now(); if (Date.now() - since > 500) return true; } else since = 0; await sleep(60); } return false; };
const greeted = await quiet();
console.log('greeting:', (await tab.eval('look()')).caption, greeted ? '' : `(NOT LISTENING: ${JSON.stringify(await tab.eval('look()'))})`, '| line to Deepgram open:', await tab.eval('Boolean(t.socket && t.socket.readyState === 1)'));
// A line that starts with ! talks over the app.
const say = async (line) => {
  const text = line.replace(/^!/, '');
  await tab.eval(`person(${JSON.stringify(text)})`);
  if (line !== text) console.log(`\n(talking over James: he stopped ${await tab.eval('t.hush ? Math.round(t.hush - t.began) : "NEVER"')}${' ms after I started'}; Deepgram's first word came after ${await tab.eval('Math.round(t.first - t.began)')} ms)`);
  await tab.waitFor('t.sound > t.ended || t.sound && t.final', 9000, 'an answer').catch(() => {});
  await quiet();
  const r = await tab.eval('({ ...look(), heard: t.heard, words: Math.round(t.final - t.ended), sound: Math.round(t.sound - t.ended) })');
  console.log(`\n> ${text}\n  heard: ${r.heard}  [finished ${r.words} ms, James starts ${r.sound} ms]\n  ${r.caption}${r.card ? `\n  CARD: ${r.card}` : ''}${r.call ? `\n  BUTTON: ${r.call}` : ''}`);
};
await say('Start the practice demo.');
await tab.waitFor("document.querySelectorAll('#areas .area-letter').length > 0", 20000, 'the map');
await tab.waitFor('/map is ready|first place/i.test(look().caption) && look().look === "speaking"', 12000, 'the map news');
await sleep(1500);
if (!/^!/.test(process.env.SAY || '')) await quiet();
console.log('\n(app speaks up)', (await tab.eval('look()')).caption);
for (const line of process.env.SAY ? process.env.SAY.split('|') : ['Take route A.', 'Yes.', 'Someone saw her near Paseo Padre and Stevenson ten minutes ago.', 'Yes.']) await say(line);
console.log('\nsightings on the map:', await tab.eval("document.querySelectorAll('.map-sighting').length"), '| line closed:', await tab.eval('t.closes'), '| page errors:', tab.errors.filter((e) => !/404|\/voice/.test(e)), tab.console.filter((x) => /warn|error/i.test(x)));
await closeAllTabs(chrome).catch(() => {});
process.exit();
