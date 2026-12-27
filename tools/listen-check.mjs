// tools/listen-check.mjs: does the real Deepgram understand us, and how fast? The James voice
// says each line (through the local proxy) and the app's own listening code (voice/audio.js)
// hears it. Needs the keys in proxy/.dev.vars and `node tools/dev-proxy.mjs` running.
// The key is used directly, on this computer only. The app itself uses short-lived passes.
// EAGER=0.4 EOT=0.7 tries other settings for "has the person finished?".
//   node tools/listen-check.mjs [en | word]   only that language, or the lines with that word
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Ears } from '../voice/audio.js';

const key = parseEnv(readFileSync(new URL('../proxy/.dev.vars', import.meta.url), 'utf8')).DEEPGRAM_API_KEY;
const Real = globalThis.WebSocket;
globalThis.WebSocket = class extends Real { 
  constructor(url) {
    const u = new URL(url);
    if (process.env.EAGER) u.searchParams.set('eager_eot_threshold', process.env.EAGER);
    if (process.env.EOT) u.searchParams.set('eot_threshold', process.env.EOT);
    super(u, ['token', key]);
  }
 };

const NAMES = ['Placer Way', 'Fremont Boulevard', 'Stevenson Boulevard', 'Paseo Padre Parkway', 'Lake Elizabeth'];
const LINES = [
  ['en', 'Yes.'],
  ['en', 'No, that is wrong.'],
  ['en', 'Someone saw her near Paseo Padre and Stevenson ten minutes ago.'],
  ['en', 'My mom was last seen at Lake Elizabeth about forty minutes ago. She uses a walker.'],
  ['es', 'Sí. Alguien la vio cerca del parque hace diez minutos.'],
  ['fr', 'Oui. Quelqu’un l’a vue près du parc il y a dix minutes.'],
  ['zh', '是的。十分钟前有人在公园附近看到她。'],
  ['ja', 'はい。十分前に公園の近くで見かけた人がいます。'],
];
const PIECE = 1280;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The voice's 24 kHz sound → the 16 kHz the microphone would give.
async function say(text, lang) {
  const res = await fetch('http://localhost:9100/live-speak', { method: 'POST', body: JSON.stringify({ text, lang }), headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error(`voice ${res.status}`);
  const b = Buffer.from(await res.arrayBuffer());
  const from = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 2)));
  const out = new Int16Array(Math.floor(from.length / 1.5));
  for (let i = 0; i < out.length; i++) { const x = i * 1.5; const k = Math.floor(x); out[i] = from[k] + ((from[k + 1] ?? from[k]) - from[k]) * (x - k); }
  let end = out.length; // where the talking really stops
  while (end > 0 && Math.abs(out[end - 1]) < 300) end--;
  return { pcm: out, end };
}

async function listen([lang, text]) {
  const { pcm, end } = await say(text, lang);
  const seen = { eager: 0, final: 0, first: 0, resumed: 0, turns: [] };
  let ended = Infinity;
  const on = {
    ready() {}, level() {}, lost(code) { seen.lost = code; },
    partial() { seen.first ||= performance.now(); }, resumed() { seen.resumed += 1; },
    eager() { seen.eager = performance.now(); }, final(t) { seen.turns.push(t); seen.final = performance.now(); },
  };
  const ears = new Ears({ getToken: async () => 'unused', lang, keyterms: NAMES, on });
  await ears.connect();
  const started = performance.now();
  // At the speed of real speech, then silence until the turn is over.
  for (let at = 0, n = 0; at < pcm.length + 16000 * 5; at += PIECE, n++) {
    const piece = new Int16Array(PIECE);
    piece.set(pcm.subarray(at, at + PIECE));
    ears.hearPiece({ pcm: piece.buffer, level: 0 });
    if (at <= end && end < at + PIECE) ended = performance.now();
    if (seen.final > ended && performance.now() - seen.final > 700) break;
    await wait(Math.max(0, started + (n + 1) * 80 - performance.now()));
  }
  ears.close();
  const after = (t) => (t ? `${Math.round(t - ended)} ms` : 'never');
  return `${lang}  said:  ${text}\n    heard: ${seen.turns.join(' | ') || '(nothing)'}\n    after the last sound: probably finished ${after(seen.eager)}, finished ${after(seen.final)}${seen.resumed ? `, changed its mind ${seen.resumed}x` : ''}${seen.lost ? `, LOST ${seen.lost}` : ''}`;
}

const results = [];
const wanted = LINES.filter((l) => !process.argv[2] || (process.argv[2].length === 2 ? l[0] === process.argv[2] : l[1].includes(process.argv[2])));
for (let i = 0; i < wanted.length; i += 4) results.push(...await Promise.all(wanted.slice(i, i + 4).map((l) => listen(l).catch((e) => `${l[0]}  ${l[1]}\n    FAILED: ${e.message}`))));
console.log(results.join('\n'));
process.exit();
