# Commit history: ForgeHacks

What changed and why, newest first. The log of the EvoHacks weekend is `old-work/CommitHistory.md`.

Every commit adds an entry here, in the same commit: what changed, why, what was decided, how it was checked, and what isn't done.

## Log

### Voice mode: first runs with the real AI model
- **Date:** 2026-12-26
- **What changed:**
  - `tools/voice-speed.mjs` (new): times models on 9 realistic requests and checks that they choose the right app action.
  - `proxy/converse.js`: clearer instructions (finish a route when told so, no words around a read-back, never mention "the app", no first aid), the instructions are cached for Claude models, `OPENROUTER_REASONING` for models that must think first.
  - `voice/agent.js`: first-aid advice is blocked, notes in [brackets] are never spoken. `voice/tools.js`, `app.js`: the route being searched is still known while the route list is being redone.
  - `sw.js`: v51.
- **Why:** in the first real conversation the AI read out "[asks first]", said "do not move her", and thought a route had never been started.
- **Decisions:** Claude Haiku 5.5 stays: 21 of 21 right after the new instructions, first words after about 0.7 s. GPT-5.6 Luna got 8 of 14 and once claimed a route was marked when it wasn't; Gemini 3.1 and 3.5 Flash-Lite and gpt-oss-120b were not quicker here.
- **How it was checked:** `node --test`; the timing script; a typed conversation between the real model and the real app in headless Chrome.
- **Not done:** real listening and speaking (ElevenLabs refused the key as invalid). The network was very slow during part of the timing (up to 9 s to answer a ping), so the speed comparison between models is rough.

### Voice mode, a calmer screen, and the ForgeHacks documents
- **Date:** 2026-12-26
- **What changed:**
  - `voice/` (new): `agent.js` (the conversation, what counts as yes, what may be said), `tools.js` (21 app actions), `audio.js` + `worklet.js` (microphone, listening, speaking), `mode.js` (the bar on the map).
  - `proxy/`: `converse.js` (new: prompt, action list, OpenRouter), `voice.js` and `worker.js` (one-time listening tokens, streamed speech, rate limits), `tools/dev-proxy.mjs` (new: runs the proxy on your computer).
  - `app.js`, `index.html`, `style.css`: Search / Team / Details tabs, a start card, one map key, muted map, smooth highlighter colors, one route drawn at a time, routes lettered A–C, the `voiceApp` functions voice mode uses.
  - `i18n.js`: the new text in five languages. `sw.js`: v50 and the new files.
  - Fixed on the way: two street names never fall back to just one of them. `tools/browser/release-check.mjs` tapped the blue bar instead of the map on a small window; it now taps higher up.
  - The EvoHacks documents moved to `old-work/`; new `README.md`, `docs/VOICE.md`, `DEVPOST.md`, `PLAN.md`, `CLAUDE.md`.
- **Why:** BenStew asked for a voice mode that can use the whole app and the map, a less cluttered screen, a readable map, and a new repo that follows the ForgeHacks rules.
- **Decisions:**
  - Our own voice loop, not ElevenLabs Agents: the phone has to decide what counts as a yes.
  - Anything that changes the search is read back and needs a spoken yes or a tap. Moving the map and opening screens happens at once.
  - A model through OpenRouter chosen for speed and price; it can be changed with one setting.
  - Routes became letters because "place 1" and "route 1" were the same words out loud.
- **How it was checked:** `node --test`; `tools/browser/voice-check.mjs` (a full conversation in headless Chrome with a stand-in microphone and services); `release-check.mjs` and `twotab.mjs` (two phones, a pretend database); screenshots at phone and desktop size.
- **Not done:** no live run yet with the real OpenRouter and ElevenLabs services, on a real phone, or outdoors. The new Worker isn't deployed. Translations not checked by native speakers.

### Starting point: FindThem as built at EvoHacks II (Nov 21-22, 2026)
- **Date:** 2026-12-26
- **What changed:** an exact copy of the EvoHacks repo's files, tagged `evohacks-baseline`, so the older work is easy to tell apart.
