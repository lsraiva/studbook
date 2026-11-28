# Release 0.62.0 — ambient sound

State: **deployed** 2026-11-28 to `studbook-luann` (gru), revision `3aebb718b83a2fd7a53076883b500bc4e2a3289c`. Pre-deploy backup `20261128T164617Z` (SHA256 `9cfbc99e…9a0b`, matched on the machine), restore tested: 14 accounts, 496 horses, 0 problems. Not yet listened to by a person.

The last item of the gameplay roadmap: the place is heard.

## The change

- **`assets/ambience.js`**, a synthesised ambience (WebAudio; no samples, no downloads, no credits spent):
  - **yard by day** (Yard, Breeding): a light wind and birds, now and then, left or right;
  - **yard after dark** (17h to 6h, the same clock as the living stable; `?pasture=day|dusk` pins it): a lower wind, crickets, a far owl;
  - **the course** (Racing, Race cards): the murmur of a crowd, lifting for a moment now and then;
  - **silence** on the markets, the tack room, the ranking and the ledger.
- It is quiet by design (master level about 5%), fades between scenes, and:
  - follows the game's existing **sound switch** (and its remembered choice);
  - starts only after the player's first touch or key (browsers forbid sound before that; no AudioContext exists until then);
  - stops while the tab is hidden;
  - steps aside (to 12%) while a race or a birth is on stage, which have their own sound.

## What did not change

No rule, no balance, no saved data, no server behaviour. One new public file (`/assets/ambience.js`).

## Tests

- `tests/ambience.test.mjs` (unit): scene per screen; no audio file fetched; allowlisted.
- `tests/browser/ambience.spec.mjs`: silence before a gesture; yard, course, silence, breeding; ducking; the switch and its memory; dusk.

## Not verified

- **How it sounds.** The tests prove what plays and when, not that it is pleasant: it has to be listened to by a person, on speakers and on a phone, before or right after deploy. Levels and timbres are one-line changes in `ambience.js`.
- iOS Safari (its audio unlock rules are stricter) was not tested.

## Rollback

Deploy the previous revision; nothing to migrate. A player can also turn it off with the sound switch.
