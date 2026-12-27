// voice/audio.js: the ears and the mouth of voice mode.
//   Ears:  the microphone streams straight to Deepgram (Flux), which sends back the words as
//          they are heard and says when the person has finished their turn.
//   Mouth: each sentence is fetched from our proxy and played while it is still arriving.
// If either service can't be reached, the phone's own speech recognition and voice take over.

import { within } from './agent.js';

const SOUND_STALL_MS = 6000; // no sound for this long: use the phone's own voice
const STT_URL = 'wss://api.deepgram.com/v2/listen';
const STT_OPTIONS = {
  encoding: 'linear16',
  sample_rate: '16000',
  eager_eot_threshold: '0.4',   // ASSUMPTION, tried with tools/listen-check.mjs: "probably finished", so we start on the answer early
  eot_threshold: '0.7',         // Deepgram's default: surely finished. Lower is quicker but cuts into pauses
  eot_timeout_ms: '3000',       // ASSUMPTION: this long without a word always ends the turn
  mip_opt_out: 'true',          // Deepgram may not keep these recordings to train on
};
// The app's language → Deepgram's model and language. English has its own model.
const STT_MODELS = {
  en: { model: 'flux-general-en' },
  es: { model: 'flux-general-multi-v1.5', language_hint: 'es' },
  fr: { model: 'flux-general-multi-v1.5', language_hint: 'fr' },
  zh: { model: 'flux-general-multi-v1.5', language_hint: 'zh-CN' },
  ja: { model: 'flux-general-multi-v1.5', language_hint: 'ja' },
};
const MAX_KEYTERMS = 50;
const MAX_WAITING_PIECES = 100;          // sound kept while connecting (8 s), so the first words aren't lost
const SPEECH_RATE = 24000;               // must match LIVE_TTS_FORMAT in proxy/voice.js
const VOICE_LANGS = { en: 'en-US', es: 'es-ES', fr: 'fr-FR', zh: 'zh-CN', ja: 'ja-JP' };

// ---- Ears -------------------------------------------------------------------------------------

// on: { partial(text), eager(text), resumed(), final(text), level(0..1), ready(), lost(code) }
export class Ears {
  constructor({ context, getToken, lang, keyterms = [], on }) {
    Object.assign(this, { context, getToken, lang, keyterms, on });
    this.muted = false;
    this.closed = false;
    this.waiting = [];
    this.retries = 0;
  }

  // Microphone and speech service. Side by side if the microphone is already allowed; otherwise
  // one after the other, because the service hangs up while a person thinks about the question.
  async open() {
    let allowed = false;
    try { allowed = (await navigator.permissions.query({ name: 'microphone' })).state === 'granted'; } catch { /* the browser can't say */ }
    if (allowed) { await Promise.all([this.openMic(), this.connect()]); return; }
    await this.openMic();
    await this.connect();
  }

  // Asks for the microphone. Throws 'mic_denied' or 'no_mic'.
  async openMic() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no_mic');
    try {
      // Echo cancellation keeps the app from hearing its own voice.
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (err) {
      throw new Error(err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? 'mic_denied' : 'no_mic');
    }
    if (this.closed) { this.close(); return; }
    // A sound system that has failed never answers, so don't wait for ever.
    await Promise.race([
      this.context.audioWorklet.addModule(new URL('./worklet.js', import.meta.url)),
      new Promise((_, reject) => setTimeout(() => reject(new Error('audio_stuck')), 5000)),
    ]);
    if (this.closed) { this.close(); return; }
    const mic = this.context.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.context, 'mic-to-pcm', { numberOfOutputs: 1 });
    this.node.port.onmessage = ({ data }) => this.hearPiece(data);
    mic.connect(this.node);
    // Some browsers only run the worklet if it leads somewhere. It outputs silence.
    this.node.connect(this.context.destination);
    this.mic = mic;
  }

  hearPiece({ pcm, level }) {
    if (this.closed) return;
    this.on.level(this.muted ? 0 : level);
    // Muted: send silence (the service hangs up if nothing arrives).
    const piece = this.muted ? new ArrayBuffer(pcm.byteLength) : pcm;
    if (this.socket && this.socket.readyState === WebSocket.OPEN && this.started) this.send(piece);
    else { this.waiting.push(piece); if (this.waiting.length > MAX_WAITING_PIECES) this.waiting.shift(); }
  }

  // Sound goes as plain bytes, orders as text.
  send(piece) { this.socket.send(piece); }

  // Connects to the live speech service. Throws if it can't.
  async connect() {
    const token = await this.getToken();
    if (this.closed) return;
    const params = new URLSearchParams({ ...STT_OPTIONS, ...(STT_MODELS[this.lang] || STT_MODELS.en) });
    for (const term of this.terms()) params.append('keyterm', term);
    this.started = false;
    const socket = new WebSocket(`${STT_URL}?${params}`, ['bearer', token]); // the token travels outside the address
    this.socket = socket;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('timeout')); socket.close(); }, 8000);
      socket.onmessage = ({ data }) => {
        let m;
        try { m = JSON.parse(data); } catch { return; }
        if (m.type === 'Connected') {
          clearTimeout(timer);
          this.started = true;
          this.waiting.splice(0).forEach((piece) => this.send(piece));
          this.on.ready();
          resolve();
        } else if (m.type === 'TurnInfo') this.hearTurn(m.event, (m.transcript || '').trim());
        else if (/Error|Warning|ConfigureFailure/.test(m.type || '')) console.warn('Listening:', m.type, m.code || '', m.description || '');
      };
      socket.onclose = () => {
        clearTimeout(timer);
        reject(new Error('closed'));
        if (this.started && this.socket === socket) this.lost();
      };
      socket.onerror = () => {};
    });
  }

  // What Deepgram says about the person's turn, with all the words of the turn so far.
  hearTurn(event, text) {
    if (event === 'TurnResumed') { this.on.resumed(); return; } // they weren't finished after all
    if (!text) return;
    this.retries = 0;
    if (event === 'EndOfTurn') this.on.final(text);
    else if (event === 'EagerEndOfTurn') this.on.eager(text);
    else this.on.partial(text); // Update, StartOfTurn
  }

  // Street and place names to listen for, so they are spelled right.
  terms() { return this.keyterms.slice(0, MAX_KEYTERMS).map((x) => x.slice(0, 48)); }

  // New names to listen for (the map has just been made).
  listenFor(keyterms) {
    this.keyterms = keyterms;
    if (this.started && this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'Configure', keyterms: this.terms() }));
  }

  // The app's language changed: connect again, listening for the new one.
  changeLanguage(lang) {
    this.lang = lang;
    if (this.started) this.socket.close();
  }

  // The line dropped in the middle of a conversation: connect again, a few times.
  async lost() {
    this.started = false;
    if (this.closed) return;
    if (this.retries >= 3) { this.on.lost('line'); return; }
    this.retries += 1;
    await new Promise((r) => setTimeout(r, 400 * this.retries));
    if (this.closed) return;
    try { await this.connect(); } catch { if (!this.closed) this.lost(); }
  }

  close() {
    this.closed = true;
    if (this.socket) { this.socket.onclose = null; this.socket.close(); }
    if (this.node) { this.node.port.onmessage = null; this.node.disconnect(); }
    if (this.mic) this.mic.disconnect();
    if (this.stream) this.stream.getTracks().forEach((track) => track.stop()); // the microphone light goes off
  }
}

// The phone's own speech recognition, restarted after every sentence. Slower, and it can't
// hear while the app talks, but it needs no service of ours.
export class PhoneEars {
  static supported() { return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition); }
  constructor({ lang, on }) { this.lang = lang; this.on = on; this.muted = false; this.closed = false; this.failures = 0; }
  start() {
    if (this.closed || this.running || this.muted) return;
    const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
    rec.lang = VOICE_LANGS[this.lang] || 'en-US';
    rec.interimResults = true;
    rec.onresult = (e) => {
      let text = '';
      let final = true;
      for (const r of e.results) { text += r[0].transcript; if (!r.isFinal) final = false; }
      this.failures = 0;
      if (final) this.on.final(text.trim()); else this.on.partial(text.trim());
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { this.close(); this.on.lost('mic_denied'); }
      else if (e.error !== 'no-speech' && e.error !== 'aborted') this.failures += 1;
    };
    rec.onend = () => {
      this.running = null;
      if (this.failures >= 3) { this.on.lost('line'); return; }
      if (!this.closed && !this.muted && !this.paused) setTimeout(() => this.start(), 250);
    };
    this.running = rec;
    try { rec.start(); } catch { this.running = null; }
  }
  pause(yes) { this.paused = yes; if (yes) { if (this.running) this.running.abort(); } else this.start(); }
  close() { this.closed = true; if (this.running) this.running.abort(); }
}

// ---- Mouth ------------------------------------------------------------------------------------

// fetchSpeech(text, before, signal) → a stream of 16-bit sound, or throws.
// on: { start(text), idle() }
export class Mouth {
  constructor({ context, fetchSpeech, lang, on }) {
    Object.assign(this, { context, fetchSpeech, lang, on });
    this.meter = context.createAnalyser();
    this.meter.fftSize = 512;
    this.volume = context.createGain();
    this.meter.connect(this.volume);
    this.volume.connect(context.destination);
    this.queue = [];
    this.sources = new Set();
    this.playing = false;
    this.before = '';
    this.phoneVoice = false; // true once ElevenLabs has failed twice in a row: use the phone's own voice
    this.failures = 0;
    this.serial = 0;
  }

  // Queues one sentence. Its sound is asked for right away, so there is no gap between two.
  say(text) {
    const stopper = new AbortController();
    const item = { text, stopper };
    if (!this.phoneVoice) {
      item.sound = this.fetchSpeech(text, this.before, stopper.signal);
      item.sound.catch(() => {}); // looked at when its turn comes
    }
    this.before = text;
    this.queue.push(item);
    if (!this.playing) this.run();
  }

  // Somebody may be starting to talk: quieter for a moment, then back up if it was nothing.
  soften() {
    const now = this.context.currentTime;
    const gain = this.volume.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(0.15, now, 0.04);
    gain.setTargetAtTime(1, now + 1.5, 0.2);
  }

  // Silence, now: the person started talking.
  stop() {
    this.volume.gain.cancelScheduledValues(0);
    this.volume.gain.value = 1;
    this.serial += 1;
    for (const item of this.queue) item.stopper.abort();
    if (this.item) this.item.stopper.abort();
    this.queue = [];
    this.item = null;
    for (const s of this.sources) { try { s.stop(); } catch { /* already over */ } }
    this.sources.clear();
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.before = '';
    this.playing = false;
  }

  async run() {
    const serial = this.serial;
    this.playing = true;
    while (this.queue.length) {
      const item = this.queue.shift();
      this.item = item;
      try {
        if (this.phoneVoice || !item.sound) throw new Error('phone voice');
        await this.play(await within(item.sound, SOUND_STALL_MS), item, serial);
        this.failures = 0;
      } catch (err) {
        if (serial !== this.serial) return;
        if (!this.phoneVoice) { this.failures += 1; console.warn('Speech service failed, using the phone\'s own voice:', err.message); if (this.failures >= 2) this.phoneVoice = true; }
        // Cut off half way: don't start the sentence again from the top.
        if (!item.heard) await this.playPhone(item.text, serial);
      }
      if (serial !== this.serial) return;
    }
    this.item = null;
    this.playing = false;
    this.on.idle();
  }

  // Plays sound as it arrives: each piece is timed to start exactly where the last one ends.
  async play(stream, item, serial) {
    const reader = stream.getReader();
    let at = 0;
    let half = null; // a sample cut in two by the network
    let last = null;
    for (;;) {
      const { done, value } = await within(reader.read(), SOUND_STALL_MS);
      if (serial !== this.serial) { reader.cancel().catch(() => {}); return; }
      if (done) break;
      let bytes = value;
      if (half !== null) { bytes = new Uint8Array(value.length + 1); bytes[0] = half; bytes.set(value, 1); half = null; }
      if (bytes.length % 2) { half = bytes[bytes.length - 1]; bytes = bytes.subarray(0, bytes.length - 1); }
      if (!bytes.length) continue;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const buffer = this.context.createBuffer(1, bytes.length / 2, SPEECH_RATE);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.connect(this.meter);
      if (!at) { item.heard = true; this.on.start(item.text); }
      at = Math.max(at, this.context.currentTime + 0.03);
      source.start(at);
      at += buffer.duration;
      this.sources.add(source);
      source.onended = () => this.sources.delete(source);
      last = source;
    }
    if (!last) throw new Error('no sound');
    // Wait for the end. A timer, so a paused audio system can't leave us waiting for ever.
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, Math.max(0, at - this.context.currentTime) * 1000 + 400);
      last.addEventListener('ended', () => { clearTimeout(timer); resolve(); });
    });
  }

  playPhone(text, serial) {
    this.on.start(text);
    // No voice at all: leave the words on screen long enough to read.
    const reading = 700 + text.length * 45;
    if (typeof speechSynthesis === 'undefined') return new Promise((r) => setTimeout(r, reading));
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = VOICE_LANGS[this.lang()] || 'en-US';
      const timer = setTimeout(resolve, reading * 3);
      const over = () => { clearTimeout(timer); resolve(); };
      u.onend = over;
      u.onerror = () => { clearTimeout(timer); setTimeout(resolve, serial === this.serial ? reading : 0); };
      speechSynthesis.speak(u);
    });
  }

  // How loud the voice is right now, 0 to 1 (moves the orb).
  level() {
    if (!this.playing) return 0;
    const data = new Uint8Array(this.meter.fftSize);
    this.meter.getByteTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += ((v - 128) / 128) ** 2;
    return Math.min(1, Math.sqrt(sum / data.length) * 4);
  }
}
