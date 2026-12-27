# FindThem

**Live site:** https://donaldstewart4.github.io/FindThem-forge-hacks/

**If someone is missing, call emergency services first (911 in the US).** FindThem helps a search get organized. It does not replace the police or search-and-rescue.

FindThem is a phone app (a website you can install) for **the first hour after a person with dementia goes missing**. It shows the family and neighbors where to look first, gives each of them their own route, and keeps everyone on one live map.

**New for ForgeHacks: you can run the whole search by talking to it.** Your eyes stay on the street and your hands stay free. You say "I saw her near Paseo Padre and Stevenson five minutes ago", it moves the map to that corner, reads the report back, and adds it when you say yes.

Made by BenStew and Nathan.

## What we made before ForgeHacks, and what is new

FindThem began at EvoHacks II (Nov 21–22, 2026), where it won 2nd place. **The map engine, the route planner, live sharing, the report box and offline mode are from then.** This repo's first commit is that version, unchanged, tagged `evohacks-baseline`. The old documents are in [`old-work/`](old-work/START-HERE.md), and the original repo is [DonaldStewart4/FindThem](https://github.com/DonaldStewart4/FindThem).

Made for ForgeHacks (`git diff evohacks-baseline` shows every line):

| New | What it does | Where |
|---|---|---|
| **Voice mode** | A live conversation that can use every part of the app: set up a search, move the map, pick and finish routes, report a sighting, send messages, change the language | `voice/`, `proxy/converse.js`, `proxy/voice.js` |
| **A spoken yes** | Anything that changes the search is read back first. Only a clear "yes" or a tap adds it | `voice/agent.js` |
| **Checked speech** | Every sentence is checked on the phone before it is spoken: no made-up numbers, no promises, no medical advice, no claims about where the person is | `voice/agent.js` |
| **Where you've been** | A green line on the map shows where you have walked, so you don't search the same street twice. It stays on your phone | `trail.js`, `app.js` |
| **Hold to say "found"** | Ending the search for everyone asks once more, and the button has to be held for 3 seconds | `app.js`, `index.html` |
| **A calmer screen** | Three tabs (Search, Team, Details) instead of one long page, and one small map key instead of three floating boxes | `index.html`, `app.js`, `style.css` |
| **A map you can read** | Muted street map, likely areas drawn like a highlighter so street names show through, smooth edges, one route at a time, routes lettered A, B, C | `app.js`, `style.css` |

## Run it

```bash
git clone https://github.com/DonaldStewart4/FindThem-forge-hacks.git
cd FindThem-forge-hacks
python3 -m http.server 8000
```

Open http://localhost:8000 and tap **Demo**. There is nothing to install or build. The Demo works with no keys and no signal.

**With voice mode**, you need three keys: [OpenRouter](https://openrouter.ai) (the AI), [Deepgram](https://deepgram.com) (listening) and [ElevenLabs](https://elevenlabs.io) (speaking). Copy `proxy/.dev.vars.example` to `proxy/.dev.vars` (git ignores it), put them in, and run this in a second terminal (Node 22 or newer):

```bash
node tools/dev-proxy.mjs
```

Then open http://localhost:8000/?proxy=http://localhost:9100 and tap **Talk**.

**Tests:** `node --test`. `tools/browser/voice-check.mjs` also drives a whole spoken conversation in a real browser, with a stand-in microphone and services, so it costs nothing to run.

## How voice mode works

1. **Listening.** The microphone streams to Deepgram, which sends back the words as they are said and tells a pause for thought from the end of a turn. It is given the names of nearby streets, so it spells them right.
2. **Thinking.** The words, plus a short summary of what is on the screen, go to a language model through OpenRouter. It answers with a few words and with *actions* such as "show place 1". It starts when the person has probably finished, and the answer is held back until they really have.
3. **Doing.** The phone carries the actions out with the same functions the buttons use.
4. **Speaking.** Each sentence is checked, then spoken by ElevenLabs while the next one is still being written. Talk over it and it stops.

**What keeps it safe:**
- The AI has no way to confirm anything. Code on the phone decides what counts as "yes", and "okay, so where do I go?" does not.
- The app ignores its own voice coming back through the speaker.
- "Two streets" always means their corner. If they don't meet, it asks again instead of guessing.
- If you mention an emergency, the call button appears at once, whatever the AI is doing.
- The AI never touches the probabilities. The map is worked out on the phone.
- No microphone? Type to it. No speech service? The phone's own voice takes over. No signal? The map and every button still work.

More in [`docs/VOICE.md`](docs/VOICE.md).

## How the map works

Published statistics on lost people with dementia, laid over the real streets, water and buildings around the last-seen point, plus 5,000 simulated walkers. Searched areas fade, sightings move the map, and time spreads it. On 6,000 simulated cases it needed 0.99 km² of searching before reaching the person, against 1.30 km² for plain distance rings. Those cases are drawn from the same kind of statistics the map is built on, so this is not proof from real searches. All the results, and what each one can't show, are in [`old-work/README.md`](old-work/README.md#results); the design is in [`docs/PRIOR-V2.md`](docs/PRIOR-V2.md) and [`docs/PLANNER.md`](docs/PLANNER.md).

## Limits

- It has never been used in a real search.
- Voice mode needs signal, and speech recognition makes mistakes outdoors. That is why it reads everything back.
- Your voice goes to Deepgram, which we ask not to train on it. What the app says goes to ElevenLabs. The text, with the street names, first names and messages on your screen, goes to an AI model through OpenRouter, which we ask to use only providers that don't train on it. FindThem keeps no recordings.
- The green line needs the app open: a web page gets no GPS while the phone is locked, and those stretches stay empty. The line is never sent anywhere, and points older than 12 hours are dropped.
- Anyone with a search link can see that search and add to it.
- The Spanish, French, Chinese and Japanese text was written by AI and has not been checked by native speakers.
- Volunteers should not go into water, woods or dense brush. The app marks those and leaves them to professionals.

## References and credits

**AI models and AI services**
- [Claude Code](https://claude.com/claude-code) (Anthropic) wrote much of the code and documents, with us directing, testing and deciding.
- Claude Haiku 5.5 by [Anthropic](https://www.anthropic.com), through [OpenRouter](https://openrouter.ai): the language model in voice mode.
- [Deepgram](https://deepgram.com) Flux: speech to text in voice mode, and when a person has finished talking.
- [ElevenLabs](https://elevenlabs.io): the voice, "James" from its [voice library](https://elevenlabs.io/voice-library).
- Jev by [TypeSafe AI](https://typesafe.ai): reads the typed report box (from EvoHacks).

**Data and services**
- Map data and tiles © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, through the [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API) and [Nominatim](https://nominatim.org/).
- [Firebase Realtime Database](https://firebase.google.com/docs/database) (sharing), [Cloudflare Workers](https://workers.cloudflare.com/) (holds the keys), [GitHub Pages](https://pages.github.com/) (hosting).

**Code**
- [Leaflet](https://leafletjs.com/), the map library. Nothing else is bundled.

**Research**
- Robert Koester, *Lost Person Behavior*, dementia chapter (ISRID statistics): https://www.dbs-sar.com/LPB/Dementia.pdf
- Toots et al. (2019), walking speed with cognitive impairment, *J Alzheimers Dis* 71(s1)
- Rowe et al. (2011), people with dementia missing in the community, [*BMC Geriatrics* 11:28](https://doi.org/10.1186/1471-2318-11-28)
- Sava, Twardy, Koester, Sonwalkar (2016), "Evaluating Lost Person Behavior Models", *Transactions in GIS* 20(1)
- Koester, Cooper, Frost, Robe (2004), "Sweep Width Estimation for Ground Search and Rescue"; B. O. Koopman's search theory
- 161 public news, police and coroner reports, used only as a check: `docs/research/cases-public.csv`

## Files

| Path | What it is |
|---|---|
| `index.html`, `style.css`, `app.js`, `i18n.js` | The page, how it looks, what it does, and every word in five languages |
| `voice/` | Voice mode: `mode.js` (the bar on screen), `agent.js` (the conversation and its safety rules), `tools.js` (what it can do), `audio.js` + `worklet.js` (microphone and voice) |
| `proxy/` | The small Cloudflare Worker that holds the keys. Setup: `proxy/README.md` |
| `engine/` | The map and the route planner. They run on the phone |
| `data.js`, `sync.js`, `report.js`, `quickread.js`, `replies.js`, `trail.js` | Streets and address search, live sharing, the typed report box, the green line of where you've been |
| `tests/`, `bench/`, `tools/` | Tests, measurements, helpers |
| `docs/`, `INTERFACES.md` | Design notes |
| `old-work/` | The EvoHacks documents |
