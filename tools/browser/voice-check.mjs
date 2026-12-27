// Voice mode end to end in a real (headless) Chrome, with a pretend microphone, a pretend
// speech service and a scripted "AI" (tools/mock-voice.mjs). No keys, no cost.
//   Start: python3 -m http.server 8000
//          TOKEN=1 node tools/mock-voice.mjs 9102
//          Chrome as in README.md, plus: --autoplay-policy=no-user-gesture-required --disable-audio-output
//   Run:   node tools/browser/voice-check.mjs [webPort] [mockPort] [chromePort] [screenshotFolder]
import { writeFileSync } from 'node:fs';
import { Tab, closeAllTabs, sleep } from './cdp.mjs';

const [web = 8000, mock = 9102, chrome = 9333, shots = ''] = process.argv.slice(2);
let failed = 0;
const check = (name, ok, extra = '') => { if (!ok) failed += 1; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(extra)}`}`); };

// A broken step ends the run at once, with what the page itself reported.
const giveUp = async (err) => { console.log(`FAIL ${err.message}`); if (typeof tab !== 'undefined') console.log(await tab.eval('look()').catch(() => ''), tab.console.slice(-6), tab.errors.slice(-6)); process.exit(1); };
process.on('uncaughtException', giveUp);
process.on('unhandledRejection', giveUp);

await closeAllTabs(chrome);
const tab = await Tab.open(chrome);
await tab.send('Network.enable');
await tab.send('Network.setBypassServiceWorker', { bypass: true });
await tab.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
// The pretend speech service: counts the sound it gets and "hears" whatever the test says.
await tab.send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const Real = WebSocket;
  // The pretend microphone: a steady tone, so the computer's real one is never asked for.
  navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(); const o = c.createOscillator(); const g = c.createGain(); g.gain.value = 0.05; const out = c.createMediaStreamDestination(); o.connect(g).connect(out); o.start(); return out.stream; };
  window.stt = { chunks: 0, loud: 0, urls: [] };
  window.WebSocket = class extends EventTarget {
    static OPEN = 1;
    constructor(url, passes) { super(); if (!String(url).includes('deepgram')) return new Real(url, passes);
      stt.passes = passes;
      stt.urls.push(String(url)); stt.socket = this; this.readyState = 1;
      setTimeout(() => this.hear({ type: 'Connected' }), 50); }
    hear(m) { this.onmessage && this.onmessage({ data: JSON.stringify(m) }); }
    send(d) { if (typeof d === 'string') { stt.other = JSON.parse(d); return; } stt.chunks++; stt.bytes = d.byteLength; if (new Uint8Array(d).some(Boolean)) stt.loud++; }
    close() { if (this.readyState === 3) return; this.readyState = 3; setTimeout(() => this.onclose && this.onclose({}), 0); }
  };
  window.speak = async (text, { eager = true } = {}) => {
    stt.socket.hear({ type: 'TurnInfo', event: 'Update', transcript: text.slice(0, Math.ceil(text.length / 2)) });
    if (eager) { stt.socket.hear({ type: 'TurnInfo', event: 'EagerEndOfTurn', transcript: text }); await new Promise((r) => setTimeout(r, 120)); }
    stt.socket.hear({ type: 'TurnInfo', event: 'EndOfTurn', transcript: text });
  };
  window.look = () => ({ look: document.getElementById('voice').dataset.look, caption: document.getElementById('voice-caption').textContent, who: document.getElementById('voice-caption').dataset.who, card: document.getElementById('voice-card').hidden ? null : document.getElementById('voice-card-text').textContent });
` });
await tab.go(`http://localhost:${web}/?proxy=http://localhost:${mock}`);
const look = () => tab.eval('look()');
const say = (text, opts = {}) => tab.eval(`speak(${JSON.stringify(text)}, ${JSON.stringify(opts)})`);
const quiet = (label, ms = 15000) => tab.waitFor("look().look === 'listening'", ms, label);
const shot = async (name) => { if (shots) writeFileSync(`${shots}/${name}.png`, Buffer.from((await tab.send('Page.captureScreenshot', {})).data, 'base64')); };

await tab.waitFor("!document.getElementById('start-talk').hidden", 8000, 'the Talk button');
await shot('0-start');
await tab.eval("document.getElementById('start-talk').click()");
await tab.waitFor("look().look === 'speaking'", 8000, 'the greeting');
check('the greeting names the emergency number', /911/.test((await look()).caption), await look());
await shot("0b-greeting");
await quiet('the greeting to end');
await tab.waitFor('stt.chunks > 5', 3000, 'sound from the microphone');
const sound = await tab.eval('({ ...stt, socket: 0 })');
check('the microphone streams 16 kHz sound', sound.chunks > 5 && sound.loud > 0 && sound.bytes === 2560, sound);
check('it asks for turn prediction', /eager_eot_threshold=/.test(sound.urls[0]) && /model=flux-general-en/.test(sound.urls[0]), sound.urls);
check('the pass is not in the address', sound.passes[0] === 'bearer' && !sound.urls[0].includes(sound.passes[1]), sound);

// A new search starts with a tap on the map, then the arrow, then the minutes.
check('the greeting asks for a tap and the direction', /tap on the map/.test((await look()).caption) && /direction/.test((await look()).caption), await look());
const pointer = async (steps) => { for (const [type, x, y] of steps) { await tab.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); await sleep(60); } };
await pointer([['mousePressed', 190, 300], ['mouseReleased', 190, 300]]);
await tab.waitFor("/minutes ago/.test(look().caption)", 8000, 'the next step after the tap');
check('a tap sets the spot, and it asks for the direction and the minutes', await tab.eval("document.querySelectorAll('.dir-arrow').length === 1 && /red arrow/.test(look().caption)"), await look());
await sleep(1500); // the map moves to the spot
const head = await tab.eval("(() => { const b = document.querySelector('.dir-head').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
const hub = await tab.eval("(() => { const b = document.querySelector('.dir-arrow').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()");
await pointer([['mousePressed', head.x, head.y], ['mouseMoved', hub.x + 40, hub.y - 40], ['mouseMoved', hub.x + 70, hub.y], ['mouseReleased', hub.x + 70, hub.y]]);
check('dragging the arrow sets the direction', await tab.eval("document.getElementById('direction').value === 'E'"), await tab.eval("document.getElementById('direction').value"));
await shot('0c-arrow');
await quiet('that to end', 20000);

await say('start the demo');
await tab.waitFor('look().card', 8000, 'the read-back before the demo');
await quiet('that to end', 20000);
await sleep(1300);
await say('yes');
await tab.waitFor("!document.getElementById('legend').hidden", 60000, 'the demo map');
await tab.waitFor("/map is ready/i.test(look().caption)", 20000, 'the map-ready news');
check('the app speaks up by itself when the map is ready', true);
await quiet('that to end');
await shot('1-map');

await say('show me spot 2');
await tab.waitFor("/on the map/.test(look().caption)", 8000, 'spot 2');
check('"show me spot 2" highlights it on the map', await tab.eval("document.querySelectorAll('.voice-mark').length === 1 && document.querySelectorAll('#spots button.focused').length === 1"));
await shot('2-spot');
// Talking over the app
if ((await look()).look !== 'speaking') await tab.waitFor("look().look === 'speaking'", 3000, 'speaking').catch(() => {});
await tab.eval("stt.socket.hear({ type: 'TurnInfo', event: 'Update', transcript: 'wait hold on a second' })");
await sleep(100);
check('talking over the app makes it stop', (await look()).look === 'listening' && (await look()).who === 'you', await look());
await say('wait hold on a second', { eager: false });
await sleep(500); await quiet('the reply');

await say('take route A');
await tab.waitFor('look().card', 8000, 'the read-back');
const before = await tab.eval("document.querySelectorAll('#areas .area-letter.held').length");
await quiet('the read-back to end');
await shot('3-confirm');
await say('okay so where do I go');
await sleep(600); await quiet('the answer');
check('a sentence that only starts with "okay" is not a yes', Boolean((await look()).card) && before === 0, await look());
// Its own voice through the speaker
await tab.eval("stt.socket.hear({ type: 'TurnInfo', event: 'EndOfTurn', transcript: 'is that right' })");
await sleep(300);
check('its own words are not taken for an answer', Boolean((await look()).card), await look());
await sleep(1300);
await say('yes');
await tab.waitFor("document.querySelectorAll('#areas .area-letter.held').length === 1", 8000, 'the route to be taken');
check('"yes" takes the route', true);
await quiet('that to end', 25000);

await say('I saw her near Paseo Padre and Stevenson 5 minutes ago');
await tab.waitFor('look().card', 10000, 'the sighting read-back');
check('two streets give the corner', /Paseo Padre Parkway & Stevenson Boulevard|Stevenson Boulevard & Paseo Padre Parkway/.test((await look()).card), (await look()).card);
await quiet('that to end', 20000);
await shot('4-sighting');
await say('no');
await tab.waitFor('!look().card', 5000, 'the card to go');
check('"no" leaves it out', await tab.eval("document.querySelectorAll('.map-sighting').length === 0"));
await quiet('that to end');

await say("I'm so scared");
await tab.waitFor("/first place together/.test(look().caption)", 15000, 'the comforting answer');
check('promises and made-up numbers are never said', !/will find|1\.7/.test((await look()).caption), (await look()).caption);
await quiet('that to end');

await say('open team and messages');
await sleep(1200);
await shot('5-panel');
check('no errors on the page', tab.errors.filter((e) => !/\/voice|fetch/.test(e)).length === 0, tab.errors);
await tab.eval("document.getElementById('voice-end').click()");
await sleep(300);
check('End closes it and lets go of the microphone', await tab.eval("document.getElementById('voice').hidden && stt.socket.readyState === 3"));
await shot('6-after');
console.log(failed ? `${failed} FAILED` : 'all good');
await closeAllTabs(chrome).catch(() => {});
process.exit(failed ? 1 : 0);
