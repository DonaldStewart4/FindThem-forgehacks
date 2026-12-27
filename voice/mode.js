// voice/mode.js: voice mode on the screen. Connects the ears and mouth (audio.js), the
// conversation (agent.js) and the app's actions (tools.js), and runs the bar at the bottom of
// the map: the orb, the words being said, and the Yes / No card.
//
// The map stays visible the whole time, because the voice moves it.

import { Agent, isEcho, plain, classifyAnswer } from './agent.js';
import { Ears, PhoneEars, Mouth } from './audio.js';
import { createTools } from './tools.js';

const QUIET_END_MS = 4 * 60 * 1000; // nobody has spoken for this long: stop listening (battery, cost)
const ECHO_TAIL_MS = 1200;          // our own last words can still come back this long after
const STILL_TALKING_MS = 1500;      // words heard this recently: the person is mid-sentence

export function createVoiceMode(app, els) {
  const { t } = app;
  let proxy = '';
  let session = null;       // everything of the conversation that is running, or null
  let available = false;
  const tools = createTools({
    ...app,
    pendingText: () => (session && session.agent.pending ? session.agent.pending.proposal.say : ''),
    lastWords: () => (session ? session.lastWords : ''),
    tell: (what) => tell(what),
    showCall: () => showCall(),
    offerShareLink: () => showAction({ label: t('shareSearch'), onTap: app.share }),
    endVoice: () => { if (session) session.ending = true; },
    setLanguage(lang) { app.setLanguage(lang); if (session && session.ears && session.ears.changeLanguage) session.ears.changeLanguage(lang); },
  });

  // Does the proxy have the keys? (No answer = no: the old report box is used instead.)
  async function check(url) {
    proxy = url;
    if (!url) return false;
    try {
      const res = await fetch(`${url}/live`, { signal: AbortSignal.timeout(6000) });
      available = res.ok && (await res.json()).live === true;
    } catch { available = false; }
    return available;
  }

  // ---- The screen --------------------------------------------------------------------------

  // 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'typing' (no microphone)
  function setLook(look) {
    els.dock.dataset.look = look;
    els.state.textContent = t(`voice_${look}`);
    els.orb.setAttribute('aria-label', t(look === 'speaking' ? 'voiceInterrupt' : look === 'muted' ? 'voiceUnmute' : 'voiceMute'));
  }
  function refreshLook() {
    if (!session) return;
    if (session.connecting) setLook('connecting');
    else if (session.mouth.playing) setLook('speaking');
    else if (session.thinking) setLook('thinking');
    else if (!session.ears) setLook('typing');
    else setLook(session.muted ? 'muted' : 'listening');
  }
  function caption(text, who) {
    els.caption.textContent = text;
    els.caption.dataset.who = who;
  }

  // The app's own words: sentences said one after another build up into one caption.
  function showSpoken(s, text) {
    s.saying = els.caption.dataset.who === 'app' && s.saying ? `${s.saying} ${text}` : text;
    caption(s.saying, 'app');
    els.caption.scrollTop = els.caption.scrollHeight;
  }

  function showProposal(proposal) {
    els.card.hidden = !proposal;
    if (!proposal) { app.clearMark(); return; }
    els.cardText.textContent = proposal.say;
    els.cardYes.textContent = t('voiceYes');
    els.cardNo.textContent = t('voiceNo');
    if (proposal.point) app.mark(proposal.point);
  }

  // One big button above the bar: call for help, or share the link (both need a real tap).
  function showAction({ label, href = null, onTap = null, urgent = false }) {
    const button = document.createElement(href ? 'a' : 'button');
    if (href) button.href = href; else button.type = 'button';
    button.className = urgent ? 'voice-action urgent' : 'voice-action';
    button.textContent = label;
    button.addEventListener('click', () => { if (onTap) onTap(); if (!urgent) els.action.replaceChildren(); });
    els.action.replaceChildren(button);
  }
  function showCall() {
    showAction({ label: t('call911Title', { number: app.state.emergencyNumber }), href: `tel:${app.state.emergencyNumber}`, urgent: true });
  }

  // ---- Talking to the proxy -------------------------------------------------------------------

  async function post(path, body, signal) {
    let res;
    try {
      res = await fetch(`${proxy}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new Error('offline');
    }
    if (!res.ok) throw new Error(`${path} ${res.status}`);
    return res;
  }

  // ---- A conversation --------------------------------------------------------------------------

  async function start() {
    if (session) return;
    const s = { connecting: true, muted: false, thinking: false, heardAt: Date.now(), partialAt: 0, lastWords: '', spokenNow: '', spokenUntil: 0, notes: [], draft: null };
    session = s;
    // Made during the tap itself: phones only allow sound that a tap has started.
    s.context = new (window.AudioContext || window.webkitAudioContext)();
    s.context.resume().catch(() => {});

    s.mouth = new Mouth({
      context: s.context, lang: app.lang,
      fetchSpeech: async (text, before, signal) => (await post('/live-speak', { text, before, lang: app.lang() }, signal)).body,
      on: {
        start(text) { s.agent.started(text); s.spokenNow = `${s.spokenNow} ${text}`.slice(-600); showSpoken(s, text); if (s.ears && s.ears.pause) s.ears.pause(true); refreshLook(); },
        idle() {
          s.spokenUntil = Date.now();
          s.saying = '';
          if (s.ears && s.ears.pause) s.ears.pause(false);
          refreshLook();
          if (s.ending) stop(); else nextNote();
        },
      },
    });
    s.agent = new Agent({
      ask: async (messages, state, signal) => (await post('/converse', { messages, state, lang: app.lang() }, signal)).body,
      tools, lang: app.lang, emergencyNumber: app.state.emergencyNumber,
      say(text) { if (session === s) s.mouth.say(text); },
      show: showProposal,
      onEmergency: showCall,
      onState(what) { s.thinking = what === 'thinking'; refreshLook(); if (!s.thinking) { if (s.ending && !s.mouth.playing) stop(); else nextNote(); } },
      words: () => ({ cancelled: t('vdCancelled'), sorry: t('voiceSorry'), offline: t('voiceNoNet'), tellMe: t('voiceTellMe') }),
    });

    document.body.classList.add('voice-on');
    els.dock.hidden = false;
    els.action.replaceChildren();
    caption(t('voicePrivacy'), 'app'); // on screen while it connects, before anything is sent
    showProposal(null);
    refreshLook();
    app.voiceStarted();
    if (!app.state.lastSeen && !app.state.prediction) app.waitForLastSeen(() => lastSeenTapped(s));
    s.frame = requestAnimationFrame(animate);
    s.quietTimer = setInterval(() => {
      if (Date.now() - s.heardAt < QUIET_END_MS || s.mouth.playing || s.thinking) return;
      s.heardAt = Date.now();
      s.ending = true;
      s.mouth.say(t('voiceIdle'));
    }, 5000);
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then((lock) => { if (session === s) s.lock = lock; else lock.release(); }).catch(() => {});

    await listen(s);
    if (session !== s) return;
    s.connecting = false;
    refreshLook();
    if (!s.agent.history.length) {
      const { found, prediction, lastSeen, emergencyNumber } = app.state;
      // A new search: call for help first, then tap where they were last seen. If that spot is
      // already on the map, it goes on to the direction and the time.
      const greeting = found ? t('voiceGreetFound') : prediction ? t('voiceGreetMap')
        : `${t('voiceGreet', { number: emergencyNumber })} ${t(lastSeen ? 'vdHowLong' : 'voiceTapWhere')}`;
      s.agent.remember('user', '(app: voice mode started)');
      s.agent.remember('assistant', greeting);
      s.mouth.say(greeting);
    }
  }

  // They tapped where the person was last seen. The next step is always the same, so it is said
  // at once, without asking the AI.
  function lastSeenTapped(s) {
    if (session !== s || s.connecting) return; // tapped before the greeting: that says it
    s.heardAt = Date.now();
    s.mouth.stop();
    s.agent.interrupt();
    s.agent.setPending(null); // a place being read back is replaced by the tap
    if (app.caseForm().minutes) { tell('they tapped where the person was last seen, and the minutes are already set. Call make_map'); return; }
    s.agent.remember('user', '(app: they tapped the map: the last-seen point is set)');
    s.agent.remember('assistant', t('vdHowLong'));
    s.mouth.say(t('vdHowLong'));
  }

  // Opens the microphone, with Deepgram if it answers, otherwise the phone's own ears.
  async function listen(s) {
    const on = {
      level(v) { s.level = v; },
      ready() {},
      partial(text) { heardPartial(s, text); },
      eager(text) { heardEager(s, text); },
      resumed() { dropDraft(s); s.agent.interrupt(); },
      final(text) { heardFinal(s, text); },
      lost(code) {
        if (session !== s) return;
        if (code === 'line' && s.ears instanceof Ears && usePhoneEars(s, on)) return;
        s.ears = null;
        caption(t(code === 'mic_denied' ? 'voiceMicOff' : 'voiceNoNet'), 'app');
        openTyping();
        refreshLook();
      },
    };
    const ears = new Ears({ context: s.context, lang: app.lang(), keyterms: app.keyterms(), on, getToken: async () => (await (await post('/live-token', {})).json()).token });
    s.ears = ears;
    try {
      await ears.open();
    } catch (err) {
      if (session !== s) { ears.close(); return; }
      console.warn('Live listening unavailable:', err.message);
      ears.close();
      if (err.message !== 'mic_denied' && err.message !== 'no_mic' && usePhoneEars(s, on)) return;
      s.ears = null;
      s.micProblem = true;
      openTyping();
    }
  }
  function usePhoneEars(s, on) {
    if (!PhoneEars.supported()) return false;
    if (s.ears) s.ears.close();
    s.ears = new PhoneEars({ lang: app.lang(), on });
    s.ears.muted = s.muted;
    s.ears.start();
    return true;
  }

  // ---- What the person says ------------------------------------------------------------------

  const ownVoice = (s, text) => (s.mouth.playing || Date.now() - s.spokenUntil < ECHO_TAIL_MS) && isEcho(text, s.spokenNow, { ended: !s.mouth.playing });

  function heardPartial(s, text) {
    if (session !== s || s.muted || ownVoice(s, text)) return;
    s.heardAt = Date.now();
    s.partialAt = Date.now();
    // Talking over the app: it gets quieter at the first word, then stops and listens. One stray
    // word isn't enough to stop it, unless it's an answer.
    if (s.mouth.playing) {
      const enough = plain(text).replace(/\s/g, '').length >= 6 || classifyAnswer(text, app.lang());
      if (!enough) { s.mouth.soften(); return; }
      s.mouth.stop();
      s.agent.interrupt();
      s.spokenUntil = Date.now();
    }
    caption(text, 'you');
    refreshLook();
  }

  // Probably finished: start working on the answer, but hold it back until we're sure.
  function heardEager(s, text) {
    if (session !== s || s.muted || ownVoice(s, text)) return;
    dropDraft(s);
    const draft = { text };
    draft.held = new Promise((resolve) => { draft.decide = resolve; });
    s.draft = draft;
    const before = s.lastWords;
    s.lastWords = text;
    s.agent.hear(text, { held: draft.held });
    draft.undo = () => { s.lastWords = before; };
  }
  function dropDraft(s) {
    if (!s.draft) return;
    s.draft.decide(false);
    s.draft.undo();
    s.draft = null;
  }

  function heardFinal(s, text) {
    if (session !== s || s.muted) return;
    if (ownVoice(s, text)) { dropDraft(s); return; }
    s.partialAt = 0;
    s.heardAt = Date.now();
    s.spokenNow = '';
    caption(text, 'you');
    if (s.draft && plain(s.draft.text) === plain(text)) {
      s.draft.decide(true); // we guessed right: the answer is already on its way
      s.draft = null;
      return;
    }
    dropDraft(s);
    s.lastWords = text;
    s.agent.hear(text);
  }

  // The app has news ("the map is ready"). It waits until nobody is talking.
  function tell(what) {
    if (!session) return;
    if (/map is ready/.test(what) && session.ears && session.ears.listenFor) session.ears.listenFor(app.keyterms());
    session.notes.push(what);
    nextNote();
  }
  function nextNote() {
    const s = session;
    if (!s || !s.notes.length || s.connecting || s.thinking || s.mouth.playing || s.agent.pending) return;
    const wait = STILL_TALKING_MS - (Date.now() - s.partialAt);
    if (wait > 0 || s.draft) { clearTimeout(s.noteTimer); s.noteTimer = setTimeout(nextNote, Math.max(200, wait)); return; }
    s.agent.notify(s.notes.splice(0).join(' Also: '));
  }

  // ---- Buttons ---------------------------------------------------------------------------------

  function stop() {
    const s = session;
    if (!s) return;
    session = null;
    s.agent.interrupt();
    s.mouth.stop();
    if (s.ears) s.ears.close();
    clearInterval(s.quietTimer);
    clearTimeout(s.noteTimer);
    cancelAnimationFrame(s.frame);
    if (s.lock) s.lock.release().catch(() => {});
    s.context.close().catch(() => {});
    showProposal(null);
    els.action.replaceChildren();
    els.typeForm.hidden = true;
    els.dock.hidden = true;
    document.body.classList.remove('voice-on');
    app.voiceStopped();
  }

  // The orb: interrupts while the app talks, otherwise mutes and unmutes.
  function tapOrb() {
    const s = session;
    if (!s || s.connecting) return;
    if (s.mouth.playing || s.thinking) { s.mouth.stop(); s.agent.interrupt(); s.spokenUntil = Date.now(); if (s.ears && s.ears.pause) s.ears.pause(false); refreshLook(); return; }
    if (!s.ears) { openTyping(); return; }
    s.muted = !s.muted;
    s.ears.muted = s.muted;
    if (s.ears.pause) s.ears.pause(s.muted);
    s.heardAt = Date.now();
    refreshLook();
  }

  function openTyping() { els.typeForm.hidden = false; }

  function answerByTap(yes) {
    const s = session;
    if (!s || !s.agent.pending) return;
    s.mouth.stop();
    s.heardAt = Date.now();
    s.agent.answer(yes);
  }

  function animate() {
    const s = session;
    if (!s) return;
    const target = s.mouth.playing ? s.mouth.level() : Math.min(1, (s.level || 0) * 7);
    s.shown = (s.shown || 0) + (target - (s.shown || 0)) * 0.3;
    els.orb.style.setProperty('--level', s.shown.toFixed(3));
    s.frame = requestAnimationFrame(animate);
  }

  els.orb.addEventListener('click', tapOrb);
  els.end.addEventListener('click', stop);
  els.keyboard.addEventListener('click', () => { els.typeForm.hidden = !els.typeForm.hidden; if (!els.typeForm.hidden) els.typeInput.focus(); });
  els.cardYes.addEventListener('click', () => answerByTap(true));
  els.cardNo.addEventListener('click', () => answerByTap(false));
  els.typeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.typeInput.value.trim();
    const s = session;
    if (!text || !s) return;
    els.typeInput.value = '';
    s.mouth.stop();
    s.heardAt = Date.now();
    s.lastWords = text;
    caption(text, 'you');
    s.agent.hear(text, { typed: true });
  });

  return { check, start, stop, refresh: refreshLook, isOn: () => Boolean(session), isAvailable: () => available };
}
