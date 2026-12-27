// voice/agent.js: the conversation in voice mode. No sound and no page elements in here, so
// tests/voice-mode.test.js can check all of it.
//
// One exchange:
//   the person's words → is it a "yes" or "no" to something we read back? (decided here, by
//   simple word rules, never by the AI) → otherwise ask the AI (proxy/converse.js) → each
//   finished sentence is checked, then spoken → each app action is carried out (voice/tools.js).

import { numbersIn, bannedReason, templateReply } from '../replies.js';
import { readSignals } from '../quickread.js';

export const MAX_ROUNDS = 4;        // the AI may act, look at the answer, and act again this many times
export const HISTORY_MESSAGES = 18; // how much of the conversation the AI is reminded of
export const YES_WAIT_MS = 500;     // a "yes" this soon after the read-back starts answers something else

// ---- "Yes", "no" and "stop" -----------------------------------------------------------------

// A yes counts only if the WHOLE reply is yes-words: "yes, please" does, "right by the lake"
// and "okay, so where do I go" don't, because a yes puts something on everyone's map.
const YES = {
  en: ["yes", "yeah", "yep", "yup", "correct", "right", "that's right", "that's correct", "that's it", "it's correct", "it's right", "exactly", "sure", "ok", "okay", "please do", "do it", "go ahead", "confirm", "confirmed", "add it", "send it", "it is", "uh huh", "uh-huh", "mm hmm", "mm-hmm", "absolutely", "sounds good", "i am", "of course", "perfect"],
  es: ["si", "correcto", "exacto", "eso es", "asi es", "claro", "claro que si", "vale", "de acuerdo", "adelante", "confirmo", "hazlo", "hagalo", "envialo", "esta bien", "perfecto", "agregalo"],
  fr: ["oui", "ouais", "correct", "exact", "exactement", "c'est ca", "c'est bien ca", "c'est exact", "c'est correct", "d'accord", "vas-y", "allez-y", "confirme", "je confirme", "envoie", "bien sur", "tout a fait", "parfait", "ajoutez"],
  zh: ["是", "是的", "对", "对的", "对对", "没错", "正确", "好", "好的", "可以", "行", "确认", "嗯", "发吧", "发送", "当然"],
  ja: ["はい", "うん", "ええ", "そう", "そうです", "その通り", "その通りです", "正しい", "正しいです", "合ってます", "合っています", "お願いします", "オーケー", "大丈夫です", "確認しました"],
};
const NO = {
  en: ["no", "nope", "nah", "wrong", "incorrect", "cancel", "cancel it", "cancel that", "don't", "do not", "not right", "that's not right", "that isn't right", "it's not", "it isn't", "never mind", "nevermind", "forget it", "forget that", "that's wrong", "don't do it", "don't do that", "don't add it", "don't send it", "it's wrong", "not correct", "that's not correct", "that's incorrect", "that's not it"],
  es: ["no", "incorrecto", "cancela", "cancelar", "cancelalo", "olvidalo", "esta mal", "mejor no", "no es correcto", "no lo hagas", "no es asi", "eso esta mal", "eso no es correcto"],
  fr: ["non", "incorrect", "annule", "annulez", "annuler", "laisse tomber", "laissez tomber", "c'est faux", "pas du tout", "ce n'est pas ca", "ce n'est pas correct", "c'est pas ca", "c'est pas correct"],
  zh: ["不", "不是", "不对", "错", "错了", "取消", "算了", "不要", "别"],
  ja: ["いいえ", "いや", "違う", "違います", "ちがう", "ちがいます", "キャンセル", "やめて", "やめてください", "だめ", "取り消し", "取り消して"],
};
const STOP = {
  en: ["stop", "wait", "hold on", "hang on", "quiet", "be quiet", "pause", "shut up", "one second", "one moment", "stop talking"],
  es: ["para", "espera", "espere", "alto", "silencio", "calla", "un momento", "un segundo"],
  fr: ["stop", "arrete", "arretez", "attends", "attendez", "silence", "un moment", "une seconde"],
  zh: ["停", "停下", "等一下", "等等", "安静", "闭嘴"],
  ja: ["止めて", "とめて", "ストップ", "待って", "ちょっと待って", "静かに", "静かにして"],
};
// Words that may stand next to any of them.
const FILLER = {
  en: ["please", "thanks", "thank you", "um", "uh", "oh", "well", "now"],
  es: ["por favor", "gracias", "eh"],
  fr: ["s'il vous plait", "s'il te plait", "merci", "euh"],
  zh: ["谢谢", "请", "吧", "啊", "呃", "了"],
  ja: ["ありがとう", "ください", "あの", "えっと", "です", "ね"],
};

export function plain(text) {
  return String(text || '').normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
    .replace(/[’`]/g, "'").replace(/[.,!?¡¿;:"“”。、！？，]+/g, ' ').replace(/\s+/g, ' ').trim();
}
// "that's wrong" and "that is wrong" are the same answer (speech services write either).
const longForm = (words) => words.replace(/\b(that|it)'s\b/g, '$1 is').replace(/\b(is|do)n't\b/g, '$1 not');
const isCjk = (lang) => lang === 'zh' || lang === 'ja';

// What is left of `words` once every phrase of `lists` has been taken off its front.
function strip(words, phrases, spaced) {
  let rest = words;
  for (let again = true; again && rest;) {
    again = false;
    for (const p of phrases) {
      if (rest === p) return '';
      if (rest.startsWith(spaced ? `${p} ` : p)) { rest = rest.slice(p.length).trim(); again = true; break; }
    }
  }
  return rest;
}

// 'yes', 'no', 'stop' or null. Anything longer than a clear answer ("yes, but it was 20 minutes
// ago") is null and goes to the AI, which can then change the proposal. English is always
// understood too, whatever the app's language.
export function classifyAnswer(text, lang = 'en') {
  const words = plain(text);
  if (!words) return null;
  for (const l of new Set([lang, 'en'])) {
    if (!YES[l]) continue;
    const spaced = !isCjk(l);
    const tidy = l === 'en' ? longForm : (x) => x;
    const rest = strip(tidy(words), FILLER[l], spaced);
    if (!rest) continue; // "thank you" on its own is no answer
    for (const [answer, list] of [['no', NO[l]], ['yes', YES[l]], ['stop', STOP[l]]]) {
      // Longest first, so "that's right" isn't left half read.
      const phrases = [...list, ...FILLER[l]].map(tidy).sort((a, b) => b.length - a.length);
      if (!strip(rest, phrases, spaced)) return answer;
    }
  }
  return null;
}

// ---- Echo: the phone's microphone can hear the app's own voice --------------------------------

// true if what was "heard" is just our own words coming back from the speaker.
// ended: we have stopped talking, so only the END of what we said can still come back. That
// way a quick "no" counts, even though there was a "no" earlier in our own sentence.
export function isEcho(heard, speaking, { ended = false } = {}) {
  const a = plain(heard);
  const b = plain(speaking);
  if (!a || !b) return false;
  // Chinese and Japanese have no spaces. Elsewhere only whole words count ("no" is not in "Northeast").
  const [x, y] = /[\u3040-\u30ff\u3400-\u9fff]/.test(a) ? [a, b].map((s) => s.replace(/\s/g, '')) : [` ${a} `, ` ${b} `];
  const words = a.split(' ');
  if (ended && words.length < 3 && x.trim().length < 12) return y.endsWith(x);
  if (y.includes(x)) return true;
  if (words.length < 3) return false;
  const said = new Set(b.split(' '));
  return words.filter((w) => said.has(w)).length / words.length >= 0.8;
}

// ---- Sentences ------------------------------------------------------------------------------

// Collects the AI's words as they arrive and hands back each sentence once it is complete, so
// the first one can be spoken while the rest is still being written.
export class SentenceSplitter {
  constructor() { this.buffer = ''; }
  push(words) {
    this.buffer += words;
    const out = [];
    for (;;) {
      // An end mark followed by a space (so "1.2 miles" and "St." mid-name stay whole), or a
      // Chinese/Japanese end mark, which has no space after it.
      const m = /[。！？]+|(?<!\b(?:St|Ave|Dr|Blvd|Mt|Mr|Mrs|Ms|Rd|Ln|Ct))[.!?…]+["”']?(?=\s)|\n+/.exec(this.buffer);
      if (!m) return out;
      const end = m.index + m[0].length;
      const sentence = this.buffer.slice(0, end).trim();
      this.buffer = this.buffer.slice(end);
      if (sentence) out.push(sentence);
    }
  }
  flush() {
    const last = this.buffer.trim();
    this.buffer = '';
    return last ? [last] : [];
  }
}

// Takes out marks that would be read aloud ("**", "- ", emoji).
export function cleanSpeech(sentence) {
  return String(sentence).replace(/\[[^\]]*\]/g, '').replace(/[*_#`>|~]+/g, '').replace(/^\s*[-•]\s+/, '').replace(/\p{Extended_Pictographic}|\uFE0F/gu, '')
    .replace(/\s+/g, ' ').trim();
}

// Statements about where the person IS. The app only knows where to look first.
const WHERE_RULES = { only: ['whereTheyAre'] };
const PROMISE_RULES = { only: ['promise', 'medical'] };
const SMALL = new Set([0, 1, 2, 3, 911, 112]); // "one step at a time", "place 2", emergency numbers

// How to handle someone who is hurt: that is for the emergency operator, never for an AI.
const FIRST_AID = [
  /\b(move|lift|turn|sit|lay|stand|roll|shake|wake|warm|cover)\s+(him|her|them)\b/i,
  /\b(put|apply|keep)\s+(firm\s+|direct\s+)?pressure\b|\bpress (on|down)\b|\bbandag|\btourniquet|\bstop the bleeding\b/i,
  /\bno (lo|la|le) (mueva|muevas|levante|levantes)\b|\b(presione|presiona|vendaje|torniquete)\b/i,
  /\bne (le|la) (deplacez|bougez|relevez|deplace|bouge)\b|\b(appuyez|bandage|garrot)\b/i,
  /(不要(移动|挪动|搬动)|别动(他|她)|按压|包扎|止血)/, /(動かさない|圧迫|止血|包帯)/,
];

// The AI thinking out loud: talking about "the person" or using names from the code. Notes, not speech.
const INNER_NOTES = /\bthe (person|user|caller) (says?|said|is|has|wants?|asked|asks|needs?|finished|reports?|told|just)\b|\bapp state\b|\bthe app (says|shows)\b|\bper the rules\b|\bthe state (shows?|says)\b|\bI should (call|use)\b|\b(tool|function) call\b|\b[a-z]+_[a-z_]+\b/i;

// "It's marked as finished": only the app's fixed sentences may say that, after the person's yes.
const CLAIMS_DONE = [
  /\b(is|are|was|has been|have been|it's|that's|i've|i have)\s+(now\s+|already\s+|been\s+)?(marked|recorded|saved|logged|added|sent|shared|reported)\b/i,
  /\b(esta|ha sido|he|queda)\s+(marcad[oa]|registrad[oa]|guardad[oa]|anadid[oa]|enviad[oa]|marcado|registrado)\b/i,
  /\b(est|a ete|j'ai|c'est)\s+(bien\s+)?(marquee?|enregistree?|sauvegardee?|ajoutee?|envoyee?|note)\b/i,
  /已(经)?(标记|记录|保存|添加|发送)/, /(記録|保存|追加|送信|登録)(しました|済み|されました)/,
];

// May this sentence be spoken? facts = everything the AI was given (the screen summary, the
// action results, what the person said). null = fine, otherwise the reason it is left out:
//   'number'  → a number that is nowhere in the facts (a made-up distance or time)
//   'promise' → "we'll find her", "don't worry", or medical advice (also first aid)
//   'notes'   → the AI's own notes ("The person says…, so I should call finish_route")
//   'done'    → "it's marked as finished", when only the person's yes can do that
//   'where'   → "she is at the lake" (unless the person said it: then it's their own report)
export function guardSentence(sentence, facts, { allowedNumbers = [] } = {}) {
  if (INNER_NOTES.test(sentence)) return 'notes';
  if (CLAIMS_DONE.some((re) => re.test(plain(sentence)) || re.test(sentence))) return 'done';
  const known = new Set([...numbersIn(facts), ...allowedNumbers].map(Number));
  for (const n of numbersIn(sentence)) {
    if (typeof n !== 'number') continue; // Chinese numerals: the template check covers digits only
    if (!known.has(n) && !SMALL.has(n)) return 'number';
  }
  if (bannedReason(sentence, { ...PROMISE_RULES }) || FIRST_AID.some((re) => re.test(plain(sentence)))) return 'promise';
  if (!sentence.trim().endsWith('?') && bannedReason(sentence, { ...WHERE_RULES, allowedText: facts })) return 'where';
  return null;
}

// ---- Reading the proxy's stream -----------------------------------------------------------------

const STALL_MS = 12000; // nothing for this long: the line is dead, so say so instead of waiting for ever

// The promise's answer, or an error if it takes longer than `ms`.
export function within(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('stalled')), ms); })]).finally(() => clearTimeout(timer));
}

export async function* readEvents(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await within(reader.read(), STALL_MS);
      if (value) buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      for (const line of lines) {
        if (!line.trim()) continue;
        try { yield JSON.parse(line); } catch { /* a broken line: skip it */ }
      }
      if (done) return;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
}

// ---- The conversation ------------------------------------------------------------------------

// ask(messages, state, signal) → the proxy's stream (a ReadableStream)
// tools: { run(name, args) → result, state() → summary of the screen }
//   A result is { ok, done?, ... }. done: nothing in it needs saying. { proposal } = something
//   that needs the person's yes: { say, point?, apply() → { say?, note? } }.
// say(sentence) queues a sentence to be spoken. show(proposal | null) puts the yes/no card up.
// words: { cancelled, sorry, tellMe } fixed sentences, already in the app's language.
export class Agent {
  constructor({ ask, tools, say, show = () => {}, onEmergency = () => {}, onState = () => {}, words, lang = () => 'en', emergencyNumber = '911', now = () => Date.now() }) {
    Object.assign(this, { ask, tools, say, show, onEmergency, onState, words, lang, emergencyNumber, now });
    this.history = [];
    this.pending = null;   // { proposal, readAt }
    this.current = null;   // { stopper, keep() } of the exchange in progress
    this.serial = 0;
  }

  // Stops whatever is being worked out (the person started talking again). What was already
  // said and done stays in the history.
  interrupt() {
    const { current } = this;
    this.current = null;
    if (!current) return;
    current.stopper.abort();
    current.keep();
    this.onState('idle');
  }

  // asked: true only while the read-back is the last question the person actually heard. Any
  // other talk in between switches it off, so a "yes" to something else can never count for it.
  setPending(proposal) {
    this.pending = proposal ? { proposal, asked: false, readAt: 0 } : null;
    this.show(proposal || null);
  }

  // The app has begun to say this sentence out loud.
  started(sentence) {
    if (!this.pending) return;
    this.pending.asked = sentence === this.pending.proposal.say;
    this.pending.readAt = this.now();
  }

  remember(role, content) {
    if (content) this.history.push({ role, content });
  }

  // The person said (or typed) something. `held` is for starting early: a promise that says
  // whether these really were their final words. Nothing is spoken or done until it says true.
  async hear(text, { held = Promise.resolve(true), at = this.now(), typed = false } = {}) {
    const words = String(text || '').trim();
    if (!words) return;
    const lang = this.lang();

    // 1. A yes or no to what we just read back. This never goes to the AI.
    if (this.pending) {
      const answer = classifyAnswer(words, lang);
      const clear = this.pending.asked && (typed || at - this.pending.readAt >= YES_WAIT_MS);
      if ((answer === 'yes' && clear) || answer === 'no') {
        if (!(await held)) return;
        this.interrupt();
        await this.answer(answer === 'yes', words);
        return;
      }
    }
    if (classifyAnswer(words, lang) === 'stop' && !this.pending) {
      if (await held) this.interrupt();
      return;
    }

    // 2. Danger words ("he fell", "in the water"): the fixed emergency line, at once, whatever
    //    the AI goes on to say.
    let note = '';
    const { flags } = readSignals(words, [], { lang });
    if (flags.includes('emergency')) {
      if (!(await held)) return;
      this.onEmergency();
      this.setPending(null); // whatever the app was asking can wait: don't ask it again now
      const line = templateReply('emergency', { number: this.emergencyNumber }, lang);
      this.say(line);
      note = `\n(app: it already told them "${line}" and put the call button on screen. Don't repeat that, and give no first aid. In one short sentence, ask where they are if you don't know.)`;
    }
    await this.exchange(words + note, held);
  }

  // Something happened in the app that the person should hear about ("the map is ready").
  async notify(what) {
    await this.exchange(`(app: ${what})`, Promise.resolve(true));
  }

  // The person answered the read-back, by voice or by tapping Yes / No.
  async answer(yes, words = '') {
    if (!this.pending) return;
    const { proposal } = this.pending;
    this.setPending(null);
    this.remember('user', words || (yes ? 'Yes.' : 'No.'));
    if (!yes) {
      this.say(this.words().cancelled);
      this.remember('assistant', this.words().cancelled);
      return;
    }
    let result;
    try { result = (await proposal.apply()) || {}; } catch (err) { console.warn('Voice action failed', err); result = { say: this.words().sorry }; }
    if (result.say) this.say(result.say);
    this.remember('assistant', result.say || 'Done.');
    if (result.note) await this.notify(result.note);
  }

  async exchange(content, held) {
    this.interrupt();
    const waiting = this.pending;
    const serial = ++this.serial;
    const stopper = new AbortController();
    const live = () => serial === this.serial && !stopper.signal.aborted;
    const added = [{ role: 'user', content }]; // joins the history once it really happened
    const spoken = [];
    let saidNow = [];
    let real = false;  // true once we know these were the person's final words
    let kept = false;
    held.then((ok) => { real = ok; if (ok && waiting) waiting.asked = false; });
    // Adds this exchange to the history, once. Cut off half way, it keeps what was really said,
    // and leaves out app actions that never got their answer (the AI service refuses those).
    const keep = () => {
      if (kept || !real) return;
      kept = true;
      const answered = new Set(added.filter((m) => m.role === 'tool').map((m) => m.tool_call_id));
      const whole = added.filter((m) => !m.tool_calls || m.tool_calls.every((c) => answered.has(c.id)));
      const ids = new Set(whole.flatMap((m) => (m.tool_calls || []).map((c) => c.id)));
      this.history.push(...whole.filter((m) => m.role !== 'tool' || ids.has(m.tool_call_id)));
      if (saidNow.length) this.history.push({ role: 'assistant', content: saidNow.join(' ') });
    };
    this.current = { stopper, keep };
    let proposed = null;
    this.onState('thinking');
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const state = this.tools.state();
        const messages = [...this.recent(), ...added];
        const stream = await this.ask(messages, state, stopper.signal);
        const splitter = new SentenceSplitter();
        const calls = [];
        saidNow = [];
        // Everything the AI could know. A number that isn't in here was made up.
        const facts = JSON.stringify(state) + messages.map((m) => (m.role === 'assistant' ? '' : m.content)).join('\n');
        const speak = async (sentences) => {
          for (const raw of sentences) {
            const sentence = cleanSpeech(raw);
            if (!sentence) continue;
            if (!(await held) || !live()) return;
            const why = guardSentence(sentence, facts, { allowedNumbers: [Number(this.emergencyNumber)] });
            if (why) { console.info(`Voice: left out a sentence (${why})`); continue; }
            this.say(sentence);
            saidNow.push(sentence);
          }
        };
        for await (const ev of readEvents(stream)) {
          if (!live()) return;
          if (ev.error) throw new Error(ev.error);
          if (ev.t) await speak(splitter.push(ev.t));
          if (ev.call) calls.push(ev.call);
        }
        await speak(splitter.flush());
        if (!(await held) || !live()) return;
        spoken.push(...saidNow);

        const message = { role: 'assistant', content: saidNow.join(' ') };
        if (calls.length) message.tool_calls = calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } }));
        if (message.content || calls.length) added.push(message);
        saidNow = [];
        if (!calls.length) break;

        let quiet = true; // no action gave an answer the AI needs to talk about
        for (const call of calls) {
          if (!live()) return;
          let result;
          try { result = await this.tools.run(call.name, call.args); } catch (err) { console.warn('Voice action failed', call.name, err); result = { ok: false, problem: 'the app could not do that' }; }
          if (result.proposal) {
            // One question at a time: a second proposal in the same breath waits its turn.
            if (proposed) result = { ok: false, problem: 'one thing at a time: ask for this again after they answer the first' };
            else { proposed = result.proposal; result = { ok: true, waiting_for_yes: proposed.say }; }
          } else if (!result.done) quiet = false;
          added.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
        }
        if (proposed) break;             // the app reads it back now
        if (quiet && spoken.length) break; // all done, and it already said so
      }
      if (!live()) return;
      if (proposed) {
        this.setPending(proposed); // before saying it, so that started() finds it
        this.say(proposed.say);
        spoken.push(proposed.say);
        added.push({ role: 'assistant', content: proposed.say });
      } else if (this.pending) {
        // Still waiting for an answer: ask again, so the question is the last thing they hear.
        this.say(this.pending.proposal.say);
      } else if (!spoken.length) {
        // Every sentence was left out, or it said nothing at all.
        this.say(this.words().tellMe);
        added.push({ role: 'assistant', content: this.words().tellMe });
      }
    } catch (err) {
      if (stopper.signal.aborted || !live()) return;
      if (!(await held)) return;
      console.warn('Voice exchange failed:', err.message);
      this.say(err.message === 'offline' ? this.words().offline : this.words().sorry);
    } finally {
      if (await held) { real = true; keep(); }
      if (this.current && this.current.stopper === stopper) { this.current = null; this.onState('idle'); }
    }
  }

  // The last part of the conversation, starting at something the person said (an action's
  // answer must never be sent without the action it belongs to).
  recent() {
    const list = this.history.slice(-HISTORY_MESSAGES);
    while (list.length && list[0].role !== 'user') list.shift();
    return list;
  }
}
