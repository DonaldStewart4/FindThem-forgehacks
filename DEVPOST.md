# Devpost draft

Lines in [brackets] are for BenStew and Nathan to fill in. Read it all once before pasting.

**Title:** FindThem

**Tagline:** Talk to a map that helps you find a missing person with dementia.

## Inspiration
When a person with dementia walks away, the first hour is run by family and neighbors, not professionals. They are frightened, they are outside, and they are looking at the street, not at a screen. A good map doesn't help much if you have to stop walking to use it. [Why this matters to you, in one or two sentences.]

## What it does
FindThem shows where to look first and gives each volunteer their own route. For ForgeHacks we made it something you can talk to.

You say "She was last seen at the library, about forty minutes ago." It finds the library on the map, reads it back, and when you say yes, it works out the likely areas. You ask "Where do I go?" and it draws the walk and tells you about the busy road on the way. You say "I saw her near Paseo Padre and Stevenson", and after your yes every other phone knows.

It speaks calmly, one step at a time. It says "you're doing the right things". It never says "we'll find her", because it can't know that.

## How we built it
- **Listening:** Deepgram Flux, which also tells when a person has finished talking.
- **Speaking:** ElevenLabs. Both are streamed, so the app can be interrupted.
- **Thinking:** a small, fast language model through OpenRouter that answers with words and with actions in the app.
- **Acting:** the phone carries out the actions with the same code the buttons use.
- **The map:** published statistics on lost people with dementia and 5,000 simulated walkers, on real OpenStreetMap streets. It runs on the phone.
- Plain HTML, CSS and JavaScript, one small Cloudflare Worker for the keys, Firebase for sharing.

## Challenges
- **What is a yes?** "Okay" can be a yes, or the start of "okay, so where do I go?". The app now needs the whole reply to be a yes, right after it asked.
- **Hearing itself.** The microphone picks up the speaker, so the app could answer its own question. It recognises its own words, and its questions never contain a full "yes".
- **Half a corner.** "Paseo Padre and Stevenson" first gave a point on Paseo Padre, streets away from the corner. A wrong pin sends people to the wrong place, so two street names now give their corner or a question back.

## What we're proud of
The AI can use every part of the app, and it still can't change a search by itself. [Yours.]

## What we learned
[One or two honest sentences each.]

## What's next
Trying it with a real search-and-rescue group. Translations checked by native speakers.

## Work from before ForgeHacks
FindThem started at EvoHacks II (Nov 21–22, 2026), where it won 2nd place. The map engine, route planner, live sharing, report box and offline mode were made then. **Voice mode, the new screen layout and the new map drawing were made for ForgeHacks.** The first commit of our repo is the old version, tagged `evohacks-baseline`, so every new line can be seen. The original repo: https://github.com/DonaldStewart4/FindThem

## Credits
Paste "References and credits" from `README.md`.

**Built with:** javascript, html, css, leaflet, openstreetmap, elevenlabs, openrouter, claude, cloudflare-workers, firebase

---

# Video, about 2 minutes 30

| Time | On screen | Say |
|---|---|---|
| 0:00 | A person outside, phone in hand | "When someone with dementia goes missing, the first hour is up to family and neighbors." |
| 0:15 | Tap Talk | "FindThem already showed where to look. Now you can just talk to it." |
| 0:25 | "She was last seen at …, forty minutes ago." The ring lands, it reads back, "Yes." | Let the app talk |
| 0:50 | The map appears and the app speaks first | "Red is where one in four people like her would be." |
| 1:05 | "Where do I go?", then "Take route A", "Yes" | Let the app talk |
| 1:25 | A second phone shows the same map | "Every phone sees it." |
| 1:35 | "I'm scared." | Let the app answer |
| 1:50 | "Okay, so where do I go?" while it waits for a yes | "It can use the whole app, but only your own yes changes the search." |
| 2:05 | The README table | "The map engine is from an earlier hackathon. The voice, the new screen and the new map are from this one." |
| 2:20 | The call button | "Call 911 first. Then talk to FindThem." |
