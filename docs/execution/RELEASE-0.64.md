# Release 0.64.0 — the page follows the room clock

State: **in review**, not deployed.

## The problem

Online, the page asked the server for the room only when the player did something. A meeting that closed on the clock (or an official race that was run) showed only after a reload: the countdown reached zero and stayed there. It was always so; official live races (0.63) made it obvious.

## The change

`watchRoom` in `assets/ui.js`: the page now asks by itself (`GET /api/me`, the same request a reload makes):

- about 2.5 s after the meeting's clock runs out;
- every 3 s while a result is due (clock at zero, meeting at the post, race being run);
- at least once a minute otherwise, because the device's clock may be wrong and other rooms move the market;
- at once when the tab becomes visible again; never while it is hidden.

It is quiet: a failed request shows nothing and is tried again; an answer with the same room version redraws nothing (so typing in a field or reading a card is not disturbed); while a race or a birth is on stage it waits.

No rule, saved data or server code changed.

## Tests

- `tests/browser/official-live.spec.mjs`, online against the real server: with nothing clicked, the meeting closes and the page shows the next one.

## Not verified

- The extra load is one small request per open tab per minute (every 3 s only around a meeting's close). Not measured with many players.

## Rollback

Deploy the previous revision; nothing to migrate.
