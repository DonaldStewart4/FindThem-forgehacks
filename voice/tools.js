// voice/tools.js: what the voice can do in the app. Each action the AI asks for (the list is in
// proxy/converse.js TOOLS) is carried out here, on the phone, through the same functions the
// buttons use. `app` is the small set of functions app.js hands over (see voiceApp there).
//
// Results go back to the AI as plain data:
//   { ok: true, done: true }        it's done and visible; nothing more needs saying
//   { ok: true, ...facts }          facts the AI should tell the person
//   { ok: false, problem: '...' }   why it didn't work, and what to ask
//   { proposal: {...} }             changes the search, so the person must say yes first

import { readPlace, readFeaturePlace } from '../quickread.js';
import { plain } from './agent.js';

export const LETTERS = ['A', 'B', 'C'];
const SURE = { unsure: 0.3, probably: 0.6, certain: 0.9 };
const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const MAX_PLACE_M = 12000;  // during a search, a place farther than this from the last-seen point is a mix-up
const NAMED_WITHIN_M = 150; // a point this close to a named street is called by that street's name
const MESSAGES_TOLD = 5;
const CORNER_M = 45;        // streets whose points come this close together cross here
const LONG_STREET_M = 500;  // "on Main Street" doesn't say where, if Main Street is longer than this

const no = (problem) => ({ ok: false, problem });
const done = (extra = {}) => ({ ok: true, done: true, ...extra });
const isPoint = (p) => Boolean(p) && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const minutesSince = (at, now) => Math.max(0, Math.round((now - at) / 60000));

// "Paseo Padre and Stevenson" → the two sides, or null when it isn't two names.
const BETWEEN = /\s+(?:and|at|by|near|y|con|et|und|x)\s+|\s*[&\/和与跟と]\s*/i;
const LEAD_IN = /^(?:the\s+)?(?:corner|intersection|crossing|esquina|cruce|coin|angle|croisement)\s+(?:of|de|du|entre)\s+/i;
export function twoStreets(text) {
  const sides = String(text).replace(LEAD_IN, '').split(BETWEEN).map(plain).filter(Boolean);
  return sides.length === 2 ? sides : null;
}

// Where two streets cross. points = every point of every named street: { name, lat, lng }.
// Returns { lat, lng, name }, { apart: true } if both streets exist here but don't meet (or
// meet in several places), or null if either name isn't a street around here.
export function findCorner(text, points, distance) {
  const sides = twoStreets(text);
  if (!sides) return null;
  const names = [...new Set(points.map((p) => p.name))];
  // "stevenson" fits "Stevenson Boulevard" and "Stevenson Place": which one is meant is
  // settled by which of them really meets the other street.
  const fits = (side) => new Set(names.filter((n) => { const full = ` ${plain(n)} `; return full.includes(` ${side} `) || ` ${side} `.includes(full); }));
  const [a, b] = sides.map(fits);
  if (!a.size || !b.size) return null;
  const onB = points.filter((p) => b.has(p.name));
  const meets = [];
  for (const p of points) {
    if (!a.has(p.name)) continue;
    for (const q of onB) {
      if (q.name === p.name || Math.abs(p.lat - q.lat) > 0.0006) continue;
      const m = distance(p, q);
      if (m <= CORNER_M) meets.push({ m, lat: (p.lat + q.lat) / 2, lng: (p.lng + q.lng) / 2, name: `${p.name} & ${q.name}` });
    }
  }
  if (!meets.length) return { apart: true };
  const best = meets.reduce((x, y) => (y.m < x.m ? y : x));
  // Big roads have two sides, so several points of one corner. Far apart means two corners.
  if (meets.some((x) => distance(x, best) > 150)) return { apart: true };
  return { lat: best.lat, lng: best.lng, name: best.name };
}

export function createTools(app) {
  const { state, t } = app;
  const metres = (m) => app.formatDistance(m);

  // ---- Places ------------------------------------------------------------------------------

  // The street a point is on (or nearly on), or ''.
  function streetNear(point) {
    let best = '';
    let bestM = NAMED_WITHIN_M;
    for (const p of app.streetPoints()) {
      // A quick check first: the exact distance is only worked out for points close by.
      if (Math.abs(p.lat - point.lat) > 0.003 || Math.abs(p.lng - point.lng) > 0.004) continue;
      const m = app.distance(point, p);
      if (m < bestM) { bestM = m; best = p.name; }
    }
    return best;
  }

  const named = (point, label) => {
    const street = streetNear(point);
    return { lat: point.lat, lng: point.lng, label: street ? t('vpNear', { what: label, street }) : label };
  };

  // Turns the person's words for a place into a point: { lat, lng, label } or { problem }.
  async function findPlace(words) {
    const text = String(words || '').trim();
    const key = text.toLowerCase();
    if (!text) return { problem: 'no place given: ask where' };
    if (key === 'my location') return isPoint(state.myPos) ? named(state.myPos, t('vpHere')) : { problem: 'their location is off or not known yet: ask for a street or place name, or use ask_for_tap' };
    if (key === 'tapped point') return isPoint(state.voiceTap) ? named(state.voiceTap, t('vpTapped')) : { problem: 'they have not tapped the map yet: use ask_for_tap' };
    if (key === 'last seen point') return isPoint(state.lastSeen) ? named(state.lastSeen, t('vpLastSeen')) : { problem: 'the last-seen point is not set yet' };
    if (key === 'map center') return named(app.mapCenter(), t('vpCenter'));

    const same = (state.familiarPlaces || []).find((p) => p.label && p.label.toLowerCase() === key);
    if (same) return { lat: same.lat, lng: same.lng, label: same.label };

    // Streets, corners, parks and creeks already on this phone: instant, and works with no signal.
    const points = app.streetPoints();
    const corner = findCorner(text, points, app.distance);
    if (corner && corner.apart) return { problem: 'those two streets don\'t meet at one clear corner near this search: ask for another cross street, or use ask_for_tap' };
    if (corner) return { lat: corner.lat, lng: corner.lng, label: corner.name };
    // A house number needs a real address search, and so do two names when only one is known
    // here (taking just the known one would put the point in the wrong place).
    const simple = !/\d/.test(text) && !twoStreets(text);
    const places = simple ? app.nearbyPlaces() : [];
    const near = simple ? readPlace(text, places) || readFeaturePlace(text, places) : null;
    if (near && isPoint(near)) return { lat: near.lat, lng: near.lng, label: near.name, long: streetLength(near.name) > LONG_STREET_M };

    let found;
    try { found = await app.searchPlaces(text); } catch (err) { return { problem: err.offline ? 'no internet, so places can\'t be looked up: ask them to tap the map (ask_for_tap)' : 'the place search did not answer: try again or use ask_for_tap' }; }
    const hit = found.find((r) => !state.prediction || app.distance(state.lastSeen, r) <= MAX_PLACE_M);
    if (!hit) return { problem: found.length ? 'the only match is far away from this search: ask for a nearer street or landmark' : 'no place by that name was found: ask for a street, corner or landmark, or use ask_for_tap' };
    return { lat: hit.lat, lng: hit.lng, label: hit.label, long: Boolean(hit.street) };
  }

  // Corner to corner of the box around a street, in metres.
  function streetLength(name) {
    const on = app.streetPoints().filter((p) => p.name === name);
    if (on.length < 2) return 0;
    const lats = on.map((p) => p.lat);
    const lngs = on.map((p) => p.lng);
    return app.distance({ lat: Math.min(...lats), lng: Math.min(...lngs) }, { lat: Math.max(...lats), lng: Math.max(...lngs) });
  }

  // For anything that puts a pin down: a whole street isn't a place.
  async function findExactPlace(words) {
    const p = await findPlace(words);
    return p.long ? { problem: `${p.label} is a long street: ask which cross street or house number it was near, or use ask_for_tap` } : p;
  }

  // ---- What is on the screen, for the AI ----------------------------------------------------

  const routes = () => app.routes().map((o, i) => ({ option: o, letter: LETTERS[i] })).filter((r) => r.letter);
  const heldRoute = () => {
    const option = app.heldRoute();
    if (!option) return null;
    const listed = routes().find((r) => r.option.taskId === option.taskId);
    return { option, letter: listed ? listed.letter : '' };
  };
  const warningsOf = (option) => ((option.danger && option.danger.warnings) || []).map((code) => app.warningText(code)).filter(Boolean);
  const danger = (spot) => {
    if (spot.hazard) return t('hazard');
    if (spot.hazardNearby) return t('spotHazardNear', { dist: metres(spot.hazardNearby.distanceM) });
    if (spot.woodsNearby) return t('spotWoodsNear', { dist: metres(spot.woodsNearby.distanceM) });
    return undefined;
  };

  // At the start of a search the map already waits for a tap on where they were last seen.
  const waitingForLastSeen = () => state.mode === 'voice' && state.voiceTapFor === 'last_seen';

  function summary() {
    const now = Date.now();
    const c = app.caseForm();
    const events = app.events();
    const out = {
      emergency_number: state.emergencyNumber,
      signal: app.online(),
      case: {
        last_seen: isPoint(state.lastSeen) ? streetNear(state.lastSeen) || 'set' : 'not set',
        minutes_since_seen: c.minutes || 'not set',
        direction: c.direction ? t(`dir_${c.direction}`) : 'unknown',
        walks: c.mobility,
        familiar_places: (state.familiarPlaces || []).map((p) => p.label || 'unnamed'),
      },
      map_ready: Boolean(state.prediction),
      making_map: app.busy(),
      practice_demo: Boolean(state.fromDemo),
      my_location_known: isPoint(state.myPos),
    };
    if (state.voiceTap) out.tapped_point = streetNear(state.voiceTap) || 'set';
    if (state.mode) out.waiting_for_map_tap = waitingForLastSeen() ? 'where they were last seen' : true;
    if (app.pendingText()) out.waiting_for_yes = app.pendingText();
    if (!state.prediction) return out;

    out.first_places_to_check = state.lastSpots.slice(0, 5).map((spot, i) => ({
      number: i + 1, what: app.spotTitle(spot), chance: app.formatPercent(spot.probability), danger: danger(spot),
    }));
    const held = heldRoute();
    if (held) out.searching_now = { what: app.taskTitle(held.option), letter: held.letter || undefined };
    out.routes = routes().map(({ option, letter }) => ({
      letter, what: app.taskTitle(option), chance: app.formatPercent(option.posGain),
      walk_there_min: Math.round(option.travelMin), search_min: Math.round(option.searchMin),
      warnings: warningsOf(option),
    }));
    out.sightings = events.filter((e) => e.type === 'sighting').slice(-5).map((e) => ({
      near: streetNear(e) || undefined, seen_min_ago: minutesSince(e.at, now) + (e.minutesSince || 0), note: e.note || undefined, reported_by: e.by || undefined,
    }));
    out.shared_with_others = Boolean(state.searchId);
    out.my_name = state.myName || 'not set';
    out.other_searchers = app.searchers().map((p) => ({ name: p.name || 'no name', near: streetNear(p) || undefined, seen_min_ago: minutesSince(p.at, now) }));
    out.latest_messages = events.filter((e) => e.type === 'message').sort((a, b) => a.at - b.at).slice(-MESSAGES_TOLD)
      .map((e) => ({ from: e.by || 'someone', text: String(e.text).slice(0, 200), min_ago: minutesSince(e.at, now) }));
    if (state.found) out.FOUND = { near: streetNear(state.found) || undefined, by: state.found.by || undefined, min_ago: minutesSince(state.found.at, now) };
    out.nearby_names = app.nearbyPlaces().slice(0, 25).map((p) => p.name);
    return out;
  }

  // ---- The actions --------------------------------------------------------------------------

  const needMap = () => (state.prediction ? null : no('there is no map yet: it needs the last-seen point and the minutes, then make_map'));

  // Makes (or redoes) the map without holding up the conversation: a new area can take a minute.
  function startMap({ demo = false } = {}) {
    if (app.busy()) return done({ note: 'the map is already being made' });
    app.showMap();
    const work = demo ? app.runDemo() : app.makeMap();
    Promise.resolve(work).then(
      () => app.tell(state.prediction && !app.problem()
        ? 'the map is ready. In one or two sentences, tell them the first place to check with its danger warning if it has one, and offer to show it or pick a route.'
        : `the map could not be made. The app says: "${app.problem() || 'unknown problem'}". Tell them simply, and what to try.`),
      () => app.tell('the map could not be made. Suggest trying again.'),
    );
    return done({ note: 'the map is being made; the app will tell you when it is ready' });
  }

  const actions = {
    async show_on_map({ target, number, letter, place }) {
      app.showMap();
      if (target === 'my_location') {
        if (!isPoint(state.myPos)) return no('their location is off or not known yet');
        app.goTo(state.myPos, t('vpHere'));
        return done();
      }
      if (target === 'last_seen') {
        if (!isPoint(state.lastSeen)) return no('the last-seen point is not set yet');
        app.goTo(state.lastSeen, t('vpLastSeen'));
        return done();
      }
      if (target === 'place') {
        const p = await findPlace(place);
        if (p.problem) return no(p.problem);
        app.goTo(p, p.label);
        const extra = state.prediction ? { from_last_seen: metres(app.distance(state.lastSeen, p)) } : {};
        return done({ shown: p.label, ...extra });
      }
      const missing = needMap();
      if (missing) return missing;
      if (target === 'spot') {
        const spot = state.lastSpots[(number || 1) - 1];
        if (!spot) return no(`there are only ${state.lastSpots.length} places`);
        const walk = app.showSpot(spot, number || 1);
        return { ok: true, number: number || 1, what: app.spotTitle(spot), chance: app.formatPercent(spot.probability), danger: danger(spot),
          walk: walk ? { distance: metres(walk.meters), about_min: walk.minutes, from: isPoint(state.myPos) ? 'where they are' : 'the last-seen point' } : 'no walking path found' };
      }
      if (target === 'route') {
        const r = routes().find((x) => x.letter === letter) || routes()[0];
        if (!r) return no('there are no routes right now');
        app.showRoute(r.option);
        return { ok: true, letter: r.letter, what: app.taskTitle(r.option), walk_there_min: Math.round(r.option.travelMin), search_min: Math.round(r.option.searchMin), warnings: warningsOf(r.option) };
      }
      const groups = {
        likely_area: state.lastSpots.slice(0, 5),
        searchers: app.searchers(),
        sightings: app.events().filter((e) => e.type === 'sighting'),
        familiar_places: state.familiarPlaces || [],
      };
      const points = groups[target];
      if (!points) return no('that can\'t be shown');
      if (!points.length) return no(`there are no ${target.replace('_', ' ')} to show`);
      app.goToAll(points);
      return done({ count: points.length });
    },

    move_map({ how }) { app.showMap(); app.moveMap(how); return done(); },

    map_layer({ layer, on }) {
      const missing = needMap();
      if (missing) return missing;
      app.showMap();
      app.setLayer(layer, on !== false);
      return done();
    },

    ask_for_tap() {
      app.showMap();
      if (waitingForLastSeen()) return { ok: true, note: 'the map is already waiting: their tap sets where the person was last seen' };
      app.waitForTap((point) => {
        state.voiceTap = point;
        app.tell(`they tapped the map${streetNear(point) ? ` near ${streetNear(point)}` : ''}. Use the place "tapped point" and carry on with what they wanted.`);
      });
      return { ok: true, note: 'the map is waiting for their tap; if you haven\'t yet, ask them to tap the spot' };
    },

    async set_last_seen({ place }) {
      const p = await findExactPlace(place);
      if (p.problem) return no(p.problem);
      app.goTo(p, p.label);
      return { proposal: {
        say: t(state.prediction ? 'vrLastSeenNew' : 'vrLastSeen', { place: p.label }),
        point: p,
        apply() {
          app.setLastSeen(p, p.label);
          if (!app.caseForm().minutes) return { say: t('vdHowLong') };
          startMap();
          return { say: t('vdMaking') };
        },
      } };
    },

    set_details(args) {
      const change = {};
      if (Number.isFinite(args.minutes_since_seen)) change.minutes = Math.min(1440, Math.max(1, Math.round(args.minutes_since_seen)));
      if (DIRECTIONS.includes(args.direction)) change.direction = args.direction;
      else if (args.direction_unknown) change.direction = '';
      if (['normal', 'slow', 'walker'].includes(args.walks)) change.mobility = args.walks;
      if (!Object.keys(change).length) return no('nothing to change: say what to set');
      if (!state.prediction) {
        app.setDetails(change);
        return { ok: true, saved: change, still_needed: isPoint(state.lastSeen) ? 'nothing: call make_map' : 'where they were last seen' };
      }
      const what = [
        change.minutes && t('vcMinutes', { n: change.minutes }),
        change.direction !== undefined && t('vcDirection', { direction: change.direction ? t(`dir_${change.direction}`) : t('dirUnknown') }),
        change.mobility && t('vcWalks', { how: t(`mob_${change.mobility}`) }),
      ].filter(Boolean).join(', ');
      return { proposal: { say: t('vrDetails', { what }), apply() { app.setDetails(change); startMap(); return { say: t('vdMaking') }; } } };
    },

    async add_familiar_place({ place, label }) {
      if ((state.familiarPlaces || []).length >= 3) return no('there are already 3 familiar places');
      const p = await findExactPlace(place);
      if (p.problem) return no(p.problem);
      const name = String(label || p.label).slice(0, 60);
      app.goTo(p, name);
      return { proposal: { say: t('vrFamiliar', { name, place: p.label }), point: p, apply() {
        app.addFamiliar(p, name);
        if (!state.prediction) return { say: t('vdSaved'), note: 'the familiar place is saved. If something needed for the map is still missing, ask for it; otherwise call make_map.' };
        startMap();
        return { say: t('vdMaking') };
      } } };
    },

    make_map() {
      if (!isPoint(state.lastSeen)) return no('ask where the person was last seen');
      if (!app.caseForm().minutes) return no('ask how many minutes ago they were last seen');
      return startMap();
    },

    start_demo() {
      if (!state.prediction && !state.lastSeen) return startMap({ demo: true });
      return { proposal: { say: t('vrDemo'), apply() { startMap({ demo: true }); return { say: t('vdMaking') }; } } };
    },

    async report_sighting({ place, minutes_ago: ago, direction, sure }) {
      const missing = needMap();
      if (missing) return missing;
      if (state.found) return no('the person has already been found: the search is over');
      const p = await findExactPlace(place);
      if (p.problem) return no(p.problem);
      if (!Number.isFinite(ago)) return no('ask how many minutes ago they were seen');
      const minutes = Math.min(1440, Math.max(0, Math.round(ago)));
      const dir = DIRECTIONS.includes(direction) ? direction : null;
      app.goTo(p, p.label);
      const parts = [minutes < 1 ? t('vrJustNow') : t('vrMinutesAgo', { n: minutes })];
      if (dir) parts.push(t('vrHeading', { direction: t(`dir_${dir}`) }));
      if (SURE[sure] && sure !== 'probably') parts.push(t(sure === 'certain' ? 'vrCertain' : 'vrUnsure'));
      // The note is the person's own words, never the AI's.
      const note = app.lastWords().slice(0, 200);
      return { proposal: { say: t('vrSighting', { place: p.label, details: parts.join(', ') }), point: p, apply() {
        const ok = app.record({ type: 'sighting', lat: p.lat, lng: p.lng, direction: dir, minutesSince: minutes, reliability: SURE[sure] || SURE.probably, note });
        return ok ? { say: t('vdSighting') } : { say: t('vdRefused') };
      } } };
    },

    take_route({ letter }) {
      const missing = needMap();
      if (missing) return missing;
      if (heldRoute()) return no(`they are already searching "${app.taskTitle(heldRoute().option)}": finish that one first`);
      const r = routes().find((x) => x.letter === letter);
      if (!r) return no(`the routes are ${routes().map((x) => x.letter).join(', ') || 'not ready yet'}`);
      app.showRoute(r.option);
      return { proposal: { say: t('vrTake', { letter: r.letter, what: app.taskTitle(r.option) }), apply() {
        app.takeRoute(r.option);
        return { say: [t('vdTake', { min: Math.max(1, Math.round(r.option.travelMin)) }), ...warningsOf(r.option).slice(0, 2)].join(' ') };
      } } };
    },

    finish_route({ result }) {
      const held = heldRoute();
      if (!held) return no('they have not taken a route yet');
      const searched = result === 'searched_nobody_found';
      return { proposal: { say: t(searched ? 'vrDone' : 'vrStop', { what: app.taskTitle(held.option) }), apply() {
        app.finishRoute(held.option, searched);
        return { say: t(searched ? 'vdDone' : 'vdStop') };
      } } };
    },

    async report_found({ place }) {
      const missing = needMap();
      if (missing) return missing;
      if (state.found) return no('they were already reported found');
      const p = await findExactPlace(place);
      if (p.problem) return no(p.problem);
      app.goTo(p, p.label);
      return { proposal: { say: t('vrFound', { place: p.label }), point: p, apply() {
        return app.record({ type: 'found', lat: p.lat, lng: p.lng }) ? { say: t('vdFound', { number: state.emergencyNumber }) } : { say: t('vdRefused') };
      } } };
    },

    send_message({ text }) {
      const missing = needMap();
      if (missing) return missing;
      const words = String(text || '').trim().slice(0, 300);
      if (!words) return no('ask what the message should say');
      return { proposal: { say: t('vrMessage', { text: words }), apply() {
        if (!app.record({ type: 'message', text: words })) return { say: t('vdRefused') };
        return { say: t(state.searchId ? 'vdMessage' : 'vdMessageLocal') };
      } } };
    },

    share_search() {
      const missing = needMap();
      if (missing) return missing;
      return { proposal: { say: t('vrShare'), async apply() {
        const live = await app.startSharing();
        app.offerShareLink();
        return { say: t(live ? 'vdShare' : 'vdShareOffline') };
      } } };
    },

    set_name({ name }) {
      const clean = String(name || '').trim().slice(0, 40);
      if (!clean) return no('ask for their name');
      app.setName(clean);
      return done();
    },

    open_screen({ screen }) {
      if (screen === 'map') { app.showMap(); return done(); }
      if (screen !== 'details' && screen !== 'home_area') {
        const missing = needMap();
        if (missing) return missing;
      }
      app.openScreen(screen);
      return done();
    },

    show_emergency_call() { app.showCall(); return done(); },

    async save_home_area({ place }) {
      const p = await findExactPlace(place);
      if (p.problem) return no(p.problem);
      app.goTo(p, p.label);
      return { proposal: { say: t('vrHome', { place: p.label }), point: p, apply() {
        app.saveHome(p).then((ok) => app.tell(ok ? 'the home area is saved and works with no signal' : 'the home area could not be saved: suggest trying again with a good connection'));
        return { say: t('vdHome') };
      } } };
    },

    change_setting({ language, units }) {
      if (language) app.setLanguage(language);
      if (units) app.setUnits(units === 'kilometers' ? 'metric' : 'imperial');
      return language ? { ok: true, note: 'reply in the new language from now on, and say it is changed' } : done();
    },

    end_conversation() { app.endVoice(); return done(); },
  };

  return {
    state: summary,
    findPlace,
    async run(name, args) {
      const action = Object.hasOwn(actions, name) ? actions[name] : null;
      if (!action) return no('there is no such action');
      return action(args && typeof args === 'object' ? args : {});
    },
    names: Object.keys(actions),
  };
}
