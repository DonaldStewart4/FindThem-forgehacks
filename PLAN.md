# Plan: ForgeHacks

**Due:** around midday Pacific on Sunday, Dec 27, 2026 (check the exact time on Devpost).

## Done
- [x] Voice mode that can use the whole app and move the map
- [x] Read-back and a spoken yes for anything that changes the search
- [x] Less clutter: Search / Team / Details, one map key
- [x] Easier map: muted streets, highlighter colors, one route at a time, routes A–C
- [x] Old work in `old-work/`, credits with links
- [x] One button for sightings instead of two
- [x] Voice mode starts with a tap on the map and the direction arrow
- [x] Green line of where you've been
- [x] "They've been found": a window with a button to hold for 3 seconds

## To do
- [x] OpenRouter key in, model chosen (Claude Haiku 5.5)
- [x] ElevenLabs key in, speaking works
- [x] Listening moved to Deepgram
- [x] Listening tested with the real Deepgram, all five languages
- [x] All three keys work; whole spoken conversations with the real services
- [ ] Talk to it with your own voices, with noise around (both)
- [x] Worker `findthem-forge-proxy` is online and the site points to it
- [x] Its three secrets are set, and voice mode answers on the live site
- [ ] A full conversation on the live site over a good connection, on a real phone (both)
- [x] GitHub Pages: https://donaldstewart4.github.io/FindThem-forge-hacks/
- [ ] Try it on a real phone, outside (also the green line)
- [ ] Deploy the Worker again (new voice instructions)
- [ ] Devpost: finish `DEVPOST.md`, record the 2–3 minute video

## Who does what
- **BenStew:** voice mode, screen, hosting, keys. Files: `voice/`, `proxy/`, `app.js`, `index.html`, `style.css`, `i18n.js`.
- **Nathan:** testing on real phones and with real voices; `tests/`, `bench/`, `engine/`. (To confirm with Nathan.)

Two people should not edit the same file at once. Say so before crossing over.
