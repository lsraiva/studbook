# Release 0.67.0 — foundation for the token: a blind live race, and rooms that wait

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `dc7641b86cfeacef44013001f9aa5795be485784`. Pre-deploy backup `20261130T021729Z` (SHA256 `17aca065…f61e`, matched on the machine), restore tested: 22 accounts, 735 horses, 0 problems. One CI browser job failed on the old exhibition ride test (a first order refused while cooling, clicked once); the test now asks again, and CI was green on the next commit.

First release of stage 1 of `docs/MONETIZATION-PLAN.md` (approved by the owner on 2026-11-29). Before anything with value can be won in a race, two things had to stop being true.

## 1. A screen no longer knows how the race ends

Until now, every answer of the official live race carried the whole run of the race with the orders given so far: every frame to the finish, the placings, the hash. A fair client only played it; a modified one could read where each runner would finish and decide its orders with that knowledge.

Now the server still runs the whole race each time an order is taken, but tells a screen only **a window**: the frames up to three seconds (of real time) ahead of now, the runners that are already home, and the receipts of orders already due. No finish, no hash, no photo. When the last runner is home, the whole race is given (`complete: true`), with where the viewer's runner would have finished with no rider (`autoPlace`).

- `assets/race/live.js`: `liveWindow(race, until)`.
- `server/index.mjs`: `liveAnswer` sends the window; `LIVE_AHEAD_MS` (default 3000); an order cannot be stamped further ahead than a screen is shown.
- `assets/race/scene.js`: plays a race whose end is not known yet (`open`); the result is shown when the complete race arrives.
- `assets/ui.js`: every poll brings the next seconds of the race.

What a client can still see: three seconds ahead, which the picture needs to play without stalling between polls. It cannot be used to try alternatives: an order once given stays given, and nothing shows what another order would have done.

## 2. A solo room waits for its player

A room with one human ran for as long as the machine was awake, whether or not anybody was looking. In the production backup of 2026-11-29, solo rooms were past **season 150**, and **8 of 19** human stables had an empty bank: horses aged, were retired and were sold to pay upkeep nobody saw.

Now a solo room stops when its player has asked for nothing in `ROOM_IDLE_MS` (default 15 minutes), and gets a whole meeting clock when they come back. A race that went to post with the player waiting is still run to its finish. Rooms with several humans keep their appointments.

- `server/index.mjs`: `lastSeen`, `touch`, `soloIdle`; `tick` skips idle solo rooms.
- Consequence for "Enquanto você esteve fora" (0.59): it can now report at most the meetings of the first 15 minutes of an absence. That is the point: the stable is as the player left it.

## Also

- `docs/MONETIZATION-PLAN.md`: the approved plan.

## Tests

- `tests/live.test.mjs`: 7 checks on the window (frames up to now, nobody home who is not, nothing that tells the end, the whole race at the end, the race itself unchanged); server: before the off and mid-race the answer stops a moment ahead; the finished race is complete with `autoPlace`; an idle solo room stops, the returning player finds a whole clock, the room runs again.
- `tests/browser/official-live.spec.mjs`: the live race played from windows, offline and against the real server.

## Not done in this release (rest of stage 1)

- The double-entry ledger is still not wired; mint state is still in memory.
- Accounts are still unverified (no e-mail provider).
- No metrics; no legal pages.

## Rollback

Deploy the previous revision; nothing to migrate.
