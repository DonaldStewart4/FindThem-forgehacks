# Commit history: ForgeHacks

What changed and why, newest first. The log of the EvoHacks weekend is `old-work/CommitHistory.md`.

Every commit adds an entry here, in the same commit: what changed, why, what was decided, how it was checked, and what isn't done.

## Log

### The repo is now called FindThem-forgehacks
- **Date:** 2026-12-27
- **What changed:** the GitHub repo was renamed from FindThem-forge-hacks, so the live site moved to https://donaldstewart4.github.io/FindThem-forgehacks/. Links in `README.md` and `PLAN.md` updated.
- **Why:** BenStew asked for the name.
- **Decisions:** nothing in the app uses the name, so no app file changed. GitHub forwards the old repo link, but the old site address stops working.

### Tap the map to start, a green trail, and hold to say "found"
- **Date:** 2026-12-27
- **What changed:**
  - Voice mode no longer asks "where were they last seen?". It says to tap the map where they were last seen, and to set the direction if you know it. The map is already waiting for that tap. After it, the red arrow appears on the spot and the app asks for the minutes. Saying a place name still works.
  - `trail.js`: a green line of where this phone has been, with an on/off button in the map key. Kept on the phone for 12 hours, never shared.
  - "They've been found" opens a small window with an X and a button to hold for 3 seconds. Before, it was the browser's own OK/Cancel box.
  - GPS: one dropout used to switch location off for good. Now the phone keeps trying unless the person said no.
  - The privacy line in voice mode did not name Deepgram, where the voice goes since the change of speech service. It does now.
  - With no signal, the two buttons in the red bar slid down over the yellow strip. They stay in place now.
  - Map key: scrolls on a short map, and Talk steps aside while it is open. `sw.js` v59.
- **Why:** BenStew asked for the first three. The GPS problem and the privacy line came up while building and testing them.
- **Decisions:** the tap is the person's own action on a search that doesn't exist yet, so it isn't read back. Stretches the phone did not see are left empty, not joined. The emergency bar stays usable above the "found" window. Reporting "found" by voice still works with the read-back and a spoken yes. `proxy/converse.js` has matching instructions; the app also works with the Worker that is online now.
- **How it was checked:** `node --test`; `voice-check.mjs` with a real tap and arrow drag; a simulated walk, and a reload; short tap, 2.5 s, 3 s by mouse and touch; `release-check.mjs`; `twotab.mjs` ("found" on one phone ends it on the other). `twotab.mjs` still used the old storage name for the searcher id, fixed.
- **Not done:** a real walk with a real phone. The new texts were not read by native speakers. The Worker has to be deployed again to get its new instructions.

### One button for sightings
- **Date:** 2026-12-26
- **What changed:** the Team tab had "Type or say what you saw" and "Report a sighting" next to each other. Now there is one button, "Someone saw them": type or speak, or choose "Tap the map instead" for the empty form with one question at a time. Texts changed in all five languages. `sw.js` v58.
- **Why:** BenStew found the second button useless, and the two looked like the same thing.
- **Decisions:** the form by hand stays, because Talk needs a signal.
- **How it was checked:** on a phone-sized screen: by hand, typed with the AI unreachable, and switching between the two; each sighting reached the map. `node --test` passes.
- **Not done:** the new Spanish, French, Chinese and Japanese texts were not read by native speakers.

### Voice mode is online
- **Date:** 2026-12-26
- **What changed:** BenStew set the Worker's three keys, which turned voice mode on for the live site. `tools/browser/voice-live.mjs` can now test the published site (`SITE`, `WORKER`).
- **How it was checked:** on the live site, in headless Chrome, the app greeted, heard "Start the practice demo" and "Take route A" through Deepgram, answered in the James voice, and read route A back for a yes.
- **Not done:** a spoken "yes" was only tested on this computer, not on the live site: the internet here kept dropping to 1 to 4 second pings and cut all three live runs short. No real phone yet.

### The site points to its own Worker
- **Date:** 2026-12-26
- **What changed:** the Worker `findthem-forge-proxy` is online, and `config.js` uses it instead of the EvoHacks one. `sw.js` v57.
- **Why:** voice mode needs the new routes.
- **How it was checked:** the Worker answers requests from our site and refuses others. `node --test` passes.
- **Not done:** voice mode online starts by itself once the three keys are set in the Worker. Until then Talk opens the report box.

### Ready for GitHub Pages, next to the EvoHacks site
- **Date:** 2026-12-26
- **What changed:** `sw.js` (v56), `data.js`, `sync.js`, `app.js`: everything saved on the phone has "forge" in its name.
- **Why:** both sites live at donaldstewart4.github.io. Browsers share storage between them, and each service worker would have deleted the other site's offline copy.
- **How it was checked:** `node --test`, and the live site after publishing.
- **Not done:** voice mode online. It needs the new Worker and its keys; until then the Talk button opens the typed and spoken report box.

### Whole spoken conversations with the real services
- **Date:** 2026-12-26
- **What changed:**
  - `tools/browser/voice-live.mjs` (new): a spoken conversation through the real app with Deepgram, the AI and the James voice, who also plays the person. It can talk over the app.
  - `voice/audio.js`, `voice/mode.js`: the app's voice gets quieter at the first word a person says, and stops as soon as it is clearly them.
  - `voice/agent.js`: "No, that is wrong" and "Yes, that is right" count like "that's wrong" and "that's right" (the speech service writes the long form). When someone is hurt, the app drops the question it was asking. `sw.js` v55.
- **Why:** in the live runs the app asked about a route again after "No, that is wrong", and even after "She is hurt and bleeding".
- **How it was checked:** seven live conversations in headless Chrome: demo, routes, yes, no, a sighting at two streets, a scared question, an emergency, talking over the app. `node --test` and `voice-check.mjs` pass.
- **Measured:** James stops 0.7 to 0.9 s after a person starts talking (Deepgram's first word takes about 0.5 s of it). His answer starts 0.9 to 4 s after the person's last sound, mostly 1.5 to 3 s; longest when the app has to work something out first. The network was uneven.
- **Not done:** no person has talked to it yet: no real microphone, echo, wind or accents. Only English was spoken through the whole app. Deepgram often writes "root A" for "route A"; the AI understands it, but the caption shows it.

### First runs with the real Deepgram
- **Date:** 2026-12-26
- **What changed:** `tools/listen-check.mjs` (new): the James voice says a line, the app's own listening code hears it through the real Deepgram, and it prints the words and the delay. `voice/audio.js`: it now decides a little sooner that a person has finished talking (0.4 and 0.7, before 0.5 and 0.75). `sw.js` v54.
- **Why:** speed, and to know that the switch to Deepgram works before anyone talks to it.
- **How it was checked:** 8 lines in five languages. English names and minutes came back right, and so did the Spanish and French apart from small spelling and punctuation slips. Japanese had one wrong word ("でもかけた" for "見かけた"), and Chinese wrote "him" for "her" (they sound the same). "Yes" was final after about 0.6 s with the new settings. One or two runs per setting, so the comparison is rough. `node --test` and `voice-check.mjs` pass.
- **Not done:** the short-lived pass. The key in use may listen but may not make passes (403, needs the Member role), so the app itself still falls back to the phone's own speech recognition. A clean computer voice is easier to understand than a person outdoors: not tested.

### Listening moves from ElevenLabs to Deepgram
- **Date:** 2026-12-26
- **What changed:** `voice/audio.js`, `voice/worklet.js`, `proxy/voice.js`, `proxy/worker.js`: voice mode now listens with Deepgram Flux (`flux-general-en` for English, `flux-general-multi-v1.5` for Spanish, French, Chinese and Japanese). The James voice stays on ElevenLabs. Pretend services, tests and documents updated; `sw.js` v53.
- **Why:** BenStew asked for it.
- **Decisions:** the phone gets a 60-second pass from our proxy and never sees the key; the pass is not part of the web address. Deepgram is told not to train on the recordings (`mip_opt_out`). The settings for when a person has finished talking are assumptions, to be tuned with real speech.
- **How it was checked:** `node --test` with two new tests, and `voice-check.mjs` with a pretend Deepgram.
- **Not done:** never run against the real Deepgram: there is no key yet. Until there is one, the phone's own speech recognition does the listening.

### Voice mode: the real voice, and two new speech rules
- **Date:** 2026-12-26
- **What changed:**
  - `voice/agent.js`: `guardSentence()` also drops the AI's own reasoning ("The person says..., so I should call finish_route") and any claim that something is already saved, marked or sent. Tests added in five languages for the second one.
  - `proxy/converse.js`, `voice/tools.js`: the instructions no longer name internal fields, and the "map is ready" news asks for the spot's danger warning.
  - `tools/voice-speed.mjs`: more cases, `SHOW=1`, `ONLY=...`. `tools/dev-proxy.mjs`: try another model without editing the keys file. `sw.js`: v52.
- **Why:** repeated runs showed Haiku speaking its reasoning, and twice saying a street "is marked as finished" before the person had said yes.
- **Decisions:** Claude Haiku 5.5 stays. Gemini 3.5 Flash-Lite never leaked its reasoning and picked actions just as well, but it shows the map silently first, so the first spoken words need a second trip to the AI, and its price per token is 3 to 5 times higher.
- **How it was checked:** `node --test` (273 tests, 0 fail, 1 skipped); `voice-check.mjs` (14 of 14, pretend services); the real model on 10 requests, twice (19 of 20; the miss is a sentence the filter drops); the James voice made speech in all five languages, first sound after 0.2 to 0.35 s.
- **Not done:** real listening (the ElevenLabs key has no Speech to Text permission yet). Nobody has listened to the voice yet. The network came and went during the tests, so times are rough.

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
