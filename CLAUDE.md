# FindThem (ForgeHacks): notes for AI agents

A phone web app that helps family and neighbors search for a missing person with dementia. This repo is the **ForgeHacks** version. It started as a copy of the EvoHacks II project (first commit, tag `evohacks-baseline`). **Due around midday Pacific, Sun Dec 27, 2026.**

## Read first
1. `README.md`: what it is, what is new, limits, credits.
2. `docs/VOICE.md`: voice mode and the rules that must stay true.
3. `PLAN.md`: what is done and what is left.
4. `INTERFACES.md`: the contract between the screen and the engine. `docs/PRIOR-V2.md` and `docs/PLANNER.md`: the map and the route planner. `docs/AGENT-CONTRACT.md`: the report box.
5. `old-work/` is history from EvoHacks. Don't edit it and don't follow its plans. The old repo and its live site must stay as they are.

## Team
**BenStew** (repo owner, the person in these sessions) and **Nathan**. "Jev" is not a person: it's TypeSafe AI's model behind the typed report box. Who works on which files is in `PLAN.md`.

## ForgeHacks rules
- Clean, respectful, school-appropriate content.
- **Say clearly what was made before ForgeHacks** (README and Devpost), and never present EvoHacks work as new.
- Credit everything that helped, with links, in the README's "References and credits": AI models, data, research, services, code. A new outside thing gets added there in the same commit.
- One Devpost submission.

## Must not be forgotten
- **Only the person's own yes changes a shared search.** The AI proposes, the phone reads it back from a fixed template, and code on the phone judges the answer (`voice/agent.js`). Never give the AI a way to confirm.
- The AI never sets a probability, and no AI sentence is spoken without `guardSentence()`.
- The call-emergency-services bar never leaves the screen.
- **Never call the report box a "chatbot"** in the UI. The report box keeps its rule: nothing is added until the person checks it and taps.
- **Real-case data and privacy.** The files with source links (`cases.csv`, `cases2.csv`, `cases.geojson`, `sources-private.csv`) are git-ignored and must **never** be committed: links often contain the missing person's name and this repo is public. Only `docs/research/cases-public.csv` is public. Use the cases only as a held-out check, never for tuning.
- Demo and tuning area: **Fremont, CA**. Skip `waterway=pressurised` (underground pipes) when finding creeks.

## Every commit
- Add an entry to the top of the Log in `CommitHistory.md` in the same commit: what, why, decisions, how it was checked, what isn't done.
- Tick or add items in `PLAN.md` when something ships.
- Commit locally. **Push only when the user asks.**
- AI use is disclosed openly in the README. Don't add co-author or attribution lines to commits.

## Code rules
- Plain HTML, CSS and vanilla JavaScript. No frameworks, no build step, no npm packages at runtime. Libraries live in `/lib`, never a CDN.
- What is online, and nothing else: Firebase (shared searches, `sync.js`), our Cloudflare Worker (`proxy/`), Deepgram's listening socket (opened by the phone with a short-lived token), and OpenStreetMap's tiles, Overpass and Nominatim. The prediction always runs on the phone.
- **Never put an API key in the website's code** or commit one. Keys are Worker secrets, or in `proxy/.dev.vars` on your own computer (git-ignored). Don't print them.
- Engine code is pure and deterministic, so every phone computes the same map. Every tunable number is labeled **DATA**, **EXPERT** or **ASSUMPTION**. `engine/calibrated.js` is written by `tools/calibrate.js`: don't edit it by hand. If the walkers change, re-run `node tools/calibrate.js`, `node bench/prior-eval.js` and `node bench/prior-report.js`; if the engine's numbers change, `npm run bench` too.
- The repo owner is new to HTML/CSS/JS. Keep code simple, comment it well, and explain changes in plain language.
- All UI text, including what the voice reads back, lives in `i18n.js` in all five languages (en/es/fr/zh/ja).
- New app files go into `SHELL_FILES` in `sw.js`. When app files change, bump the cache version at its top.
- OSM tiles: only cache tiles the user has viewed. Never prefetch.
- Mobile first: big tap targets, high contrast.

## Running it
```bash
python3 -m http.server 8000
```
```bash
node tools/dev-proxy.mjs
```
Open http://localhost:8000/?proxy=http://localhost:9100. Without keys, use `node tools/mock-voice.mjs` and port 9101.

```bash
node --test
```
A whole spoken conversation in headless Chrome: `tools/browser/voice-check.mjs` (its header says what to start first).

Note: the repo owner's global git ignore lists `CLAUDE.md`; it is tracked here because it was added with `git add -f`.
