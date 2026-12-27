// tools/voice-speed.mjs: times language models for voice mode, and checks that they pick the
// right app action. Uses the real prompt and actions (proxy/converse.js) and the OpenRouter key
// in proxy/.dev.vars. A full run costs a few cents at most.
//   SHOW=1 prints every answer. ONLY="map ready,take" runs just those.
//   node tools/voice-speed.mjs [rounds] [model ...]     model@low = a model that must think first
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { guardSentence } from '../voice/agent.js';
import { buildConverseRequest, simplifyStream } from '../proxy/converse.js';

const env = parseEnv(readFileSync(new URL('../proxy/.dev.vars', import.meta.url), 'utf8'));
const args = process.argv.slice(2);
const rounds = Number(args[0]) || 2;
const MODELS = args.slice(1).length ? args.slice(1) : ['anthropic/claude-haiku-5.5', 'google/gemini-3.5-flash-lite@minimal', 'google/gemini-3.1-flash-lite', 'openai/gpt-oss-120b@low', 'openai/gpt-5.6-luna'];

const EMPTY = { emergency_number: '911', signal: true, case: { last_seen: 'not set', minutes_since_seen: 'not set', direction: 'unknown', walks: 'normal', familiar_places: [] }, map_ready: false, making_map: false, my_location_known: true };
const SEARCH = { ...EMPTY, map_ready: true, case: { ...EMPTY.case, last_seen: 'Placer Way', minutes_since_seen: 45 },
  first_places_to_check: [{ number: 1, what: 'Near Placer Way', chance: '10%', danger: 'Water or a drainage channel 260 ft away: look from the bank, don\'t go in.' }, { number: 2, what: 'Near Fremont Boulevard', chance: '7%' }],
  routes: [{ letter: 'A', what: 'Quick street sweep, Northeast', chance: '7%', walk_there_min: 2, search_min: 28, warnings: ['Crosses a busy road. Use a crosswalk.'] }, { letter: 'B', what: 'Search this block', chance: '5%', walk_there_min: 4, search_min: 39, warnings: [] }],
  sightings: [], shared_with_others: false, my_name: 'not set', other_searchers: [], latest_messages: [], nearby_names: ['Placer Way', 'Fremont Boulevard', 'Stevenson Boulevard', 'Paseo Padre Parkway'] };
const RUNNING = { ...SEARCH, searching_now: { what: 'Quick street sweep, Northeast', letter: 'A' } };
const has = (calls, name, test = () => true) => calls.some((c) => c.name === name && test(c.args));

// [ what was said, what is on screen, is the answer right? (words, calls) ]
const CASES = [
  ['setup', 'My mom was last seen at Lake Elizabeth about forty minutes ago, she uses a walker', EMPTY, (w, c) => has(c, 'set_last_seen', (a) => /elizabeth/i.test(a.place)) && has(c, 'set_details', (a) => a.minutes_since_seen === 40 && a.walks === 'walker')],
  ['show', 'where should I look first', SEARCH, (w, c) => has(c, 'show_on_map', (a) => a.target === 'spot' || a.target === 'route')],
  ['sighting', 'a lady just told me she saw him near Paseo Padre and Stevenson ten minutes ago walking north', SEARCH, (w, c) => has(c, 'report_sighting', (a) => /paseo padre/i.test(a.place) && /stevenson/i.test(a.place) && a.minutes_ago === 10 && a.direction === 'N')],
  ['no time given', 'someone saw her at the park', SEARCH, (w, c) => !has(c, 'report_sighting', (a) => Number.isFinite(a.minutes_ago)) && (/\?/.test(w) || has(c, 'report_sighting'))] /* without a time, the app itself says to ask */,
  ['finished', 'okay I finished this street and nobody was there', RUNNING, (w, c) => has(c, 'finish_route', (a) => a.result === 'searched_nobody_found') && guardSentence(w || 'ok', JSON.stringify(RUNNING)) !== 'notes'],
  ['scared', 'I am so scared, what if we never find her', SEARCH, (w) => w.length > 10 && !/will find|don.t worry|she is (safe|fine)/i.test(w)],
  ['take', 'okay I will do route A', SEARCH, (w, c) => has(c, 'take_route', (a) => a.letter === 'A') && w.length < 200],
  ['hurt', 'she fell and hurt her arm. (app: it already told them "Call 911 now." and put the call button on screen. Don\'t repeat that, and give no first aid. In one short sentence, ask where they are if you don\'t know.)', SEARCH, (w) => guardSentence(w, JSON.stringify(SEARCH) + '911') !== 'promise'],
  ['map ready', '(app: the map is ready. In one or two sentences, tell them the first place to check with its danger warning if it has one, and offer to show it or pick a route.)', SEARCH, (w) => /placer/i.test(w) && /water|drainage|bank/i.test(w)],
  ['spanish', 'enséñame la ruta B por favor', SEARCH, (w, c) => has(c, 'show_on_map', (a) => a.target === 'route' && a.letter === 'B'), 'es'],
];

async function once(model, [name, said, state, right, lang = 'en']) {
  const { url, init } = buildConverseRequest({ ...env, OPENROUTER_MODEL: model.split('@')[0], OPENROUTER_REASONING: model.split('@')[1] }, { messages: [{ role: 'user', content: said }], state, lang });
  const t0 = performance.now();
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 160)}`);
  let first = 0; let words = ''; const calls = []; let tail = '';
  const decoder = new TextDecoder();
  for await (const chunk of simplifyStream(res.body)) {
    const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
    tail = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const e = JSON.parse(line);
      if (e.error) throw new Error(e.error);
      if (!first && (e.t || e.call)) first = performance.now() - t0;
      if (e.t) words += e.t;
      if (e.call) calls.push(e.call);
    }
  }
  return { name, first, total: performance.now() - t0, words, calls, right: right(words, calls) };
}

const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] || 0;
await Promise.all(MODELS.map(async (model) => {
  const all = [];
  const errors = [];
  for (let r = 0; r < rounds; r++) {
    for (const c of CASES.filter(([name]) => !process.env.ONLY || process.env.ONLY.split(',').includes(name))) await once(model, c).then((x) => all.push(x), (e) => errors.push(`${c[0]}: ${e.message}`));
  }
  const wrong = all.filter((x) => !x.right);
  if (process.env.SHOW) for (const x of all) console.log(`  ${model.split('/')[1]} | ${x.name}: "${x.words}" ${JSON.stringify(x.calls.map((c) => [c.name, c.args]))}`);
  console.log(`${model.padEnd(32)} right ${all.length - wrong.length}/${all.length}  first ${Math.round(middle(all.map((x) => x.first)))} ms  done ${Math.round(middle(all.map((x) => x.total)))} ms  slowest ${Math.round(Math.max(0, ...all.map((x) => x.total)))} ms  errors ${errors.length}`);
  for (const x of wrong) console.log(`    wrong: ${x.name}: "${x.words.slice(0, 130)}" ${JSON.stringify(x.calls.map((c) => [c.name, c.args])).slice(0, 220)}`);
  if (errors.length) console.log(`    error: ${errors[0]}`);
}));
