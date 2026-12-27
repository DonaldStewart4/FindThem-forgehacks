# Voice mode: how it is built

Made for ForgeHacks. Read `voice/agent.js` first: it holds the rules.

```
microphone → worklet.js → ElevenLabs Scribe (WebSocket, one-time token)
                              │ partial / probably finished / finished
                              ▼
                           mode.js → agent.js → POST /converse → OpenRouter
                                        │  ▲                        │ words + actions
                                        │  └────────────────────────┘
                       tools.js ◄───────┤ actions: the app's own functions
                                        ▼ checked sentences
                     audio.js Mouth → POST /live-speak → ElevenLabs → speaker
```

## Rules that must stay true

1. **The AI can't confirm.** An action that changes the search returns a `proposal`: a fixed sentence and an `apply()`. Only `Agent.answer()` calls `apply()`, and only `classifyAnswer()` or a tap leads there.
2. **A yes must be the whole reply**, and it must come after the read-back was the last thing the person heard. Other talk in between makes the app ask again.
3. **Read-backs are templates** (`vr…` in `i18n.js`), never the AI's words. They end in a question that is not itself a "yes" (tested in all five languages), because the microphone can hear the speaker.
4. **Every AI sentence goes through `guardSentence()`.** Numbers must be in the facts it was given. Promises, medical advice, "she is at…", the AI's own reasoning, and claims that something is already saved are dropped.
5. **The prompt and the list of actions live in the proxy**, so a visitor can't replace them and use our key for something else. `tests/voice-mode.test.js` checks that the phone's list and the proxy's list match.
6. **Names of places from the AI are the person's own words.** The phone looks them up. A whole long street is not a place for a pin: it asks for a cross street.

## Speed

- The model starts on "probably finished" (`eager_end_of_turn`). Its answer is held by a promise and dropped if the person goes on.
- Sentences are spoken as soon as each is complete. The next one's sound is fetched while the last one plays.
- Sound is played as it arrives, not after the download.
- `OPENROUTER_MODEL` changes the model and `ELEVENLABS_LIVE_MODEL` the voice model, without touching the code.

## Adding an action

1. `proxy/converse.js`: add it to `TOOLS`, with `[asks first]` if it changes the search.
2. `voice/tools.js`: add a function with the same name. Return `{ ok, done }`, facts, a `problem`, or a `proposal`.
3. If it asks first, add a `vr…` and a `vd…` line in all five languages.

## When something is missing

| Missing | What happens |
|---|---|
| Proxy or its keys | The Talk button opens the typed/spoken report box, as before |
| Microphone | The typing box opens. Everything else works the same |
| Listening service | The phone's own speech recognition |
| Voice service | The phone's own voice, or the caption alone |
| Signal | It says so. The map, the routes and all buttons keep working |

It stops listening after 4 minutes without speech, to save battery and money.
