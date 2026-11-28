# Release 0.63.0 — official races, live

State: **deployed** 2026-11-28 to `studbook-luann` (gru), revision `8173136f39e472608b510c8e2a7ac3c088b33e6c`. Pre-deploy backup `20261128T180118Z` (SHA256 `bff175ee…a524`, matched on the machine), restore tested: 15 accounts, 496 horses, 0 problems. No room was at the post after the deploy. One CI engine job failed on a brittle check of the new test (fixed in the same PR, then green). Not yet ridden by a person in production.

Until now the live race was an exhibition: the same field and the same engine as the official race, but another draw, so a player could win on screen and lose in the result. From this release **every meeting can be ridden for real**: a player with a runner waits for the off, rides the race, and what was ridden is the official result.

## How it works

1. **Waiting for the off.** On the Racing screen (and in the "next step" box) a player with a runner entered sees *Aguardar a largada e montar*. It opens a waiting room with the meeting's clock.
2. **The post.** When the meeting's clock runs out *and a player with a runner is waiting*, the room sends the meeting to post: the seed of its race is drawn from the room's random stream and saved with the room, the field is closed, and a 15 s countdown starts. For the length of the race nothing else in the room moves (entries, tactics, market, sales across rooms are refused with "the race is being run").
3. **The race.** It is run on the **server's clock**, about a minute long. A rider's order is stamped against the tick the server is running: it never takes effect earlier than that (an order that arrives up to three seconds late takes effect now instead of being lost), never more than three seconds ahead, one runner per rider. Runners nobody rides are ridden by their stable's instruction, as always; a ridden runner is ridden by its stable until the rider's first order.
4. **The result.** When the last runner is home the meeting is settled by `runRound` from the same seed with the orders given. The race shown and the result that pays are built by one function (`raceSetup` in `assets/race/official.js`), and the tests compare their hashes. The orders are kept in the result's record (`lastRace.official.rides`), so the race can be run again exactly.
5. **Nobody waiting.** A meeting whose clock runs out with no rider waiting is settled at once, exactly as before. Stables of absent players keep running; the recap still works.

Offline demo: with `?engine=causal`, *Montar esta reunião ao vivo* sends the meeting to post and runs the race in the tab (five seconds at the gate). Leaving mid-race settles the meeting with the orders given so far. On the default form score there is no live meeting and *Run meeting* works as before.

## What changed

- `assets/race/official.js`: `raceSetup`, `cleanInputs`; `officialRace` takes `rides`; the record keeps them.
- `assets/race/live.js` (new): `prepareLive`, `runLive`, `livePace`.
- `assets/engine.js`: `state.post`, `openPost`, `postOf`, `canPost`, `liveField`; action `post` (offline only); `advance` takes `rides` for the player's own runners; every other action is refused at the post; view fields `post` (never the seed) and `liveRace`.
- `server/index.mjs`: `GET /api/race/live` (waiting room and race; asking is what says "I am here"), `POST /api/race/live/order`; the tick posts, runs and settles; a new room is created on the server's race engine; sales across rooms wait for a room at the post.
- `assets/race/scene.js`: official mode (the room's clock, no pause, no 2×, no skip, no second go; "Resultado oficial").
- `assets/ui.js`: the buttons, the waiting room, the online and offline flows.
- **Fix (old bug, in production since the side view became the default):** a refused order threw `this.flash is not a function` in the side view, because the photo-finish flash shadowed the method that shows why an order was refused. The reason now shows on the button.

## Saved data

One new field, `state.post`, present only while a race is being run; old rooms need no migration. If the server restarts during a race, the room is found at the post and settled from the saved seed with no orders (autopilot), at the next tick.

## Tests

- `tests/live.test.mjs`: the rules (16 checks) and the real server over HTTP (19 checks): no post without a waiting rider; countdown; closed field; orders before the off, in the past, far ahead and for another stable's runner are not taken; the saved result has the hash of the race that was ridden.
- `tests/browser/official-live.spec.mjs`: offline ride to the finish; leaving mid-race; no live meeting on the form score; online against the real server: waiting room, post, ride, result, saved hash.

- Probe on the restored production data (backup `20261128T164617Z`, 13 rooms): every room went to post, the live race and the settled result had the same hash in all 13, the field was closed at the post, no view carried a post before it; three plain meetings per room ran without error. One run of a race costs up to about 160 ms of server time, paid once per order given, not per poll.

## Known limits (to decide before real money)

- **The rider sees the whole race as it would end with the orders given so far.** The server sends the full run on every answer (as the exhibition does), so a modified client could read how the race ends if nobody orders anything else. It cannot try alternatives (it has neither the seed nor the traits, and an order once given stays given), but it is an edge a fair client does not have. Sending only a few seconds ahead needs a scene that plays without knowing the finish; it belongs to the audit that real money requires anyway.
- **Offline, a reload during the race restarts it from the gate on the same seed.** The offline demo is a sandbox with no other players.
- **Rooms with several humans keep their 12 h clock.** Whoever is there at the off rides; the others run on autopilot. Fixed race times ("every day at 21h") are a product decision not taken here.
- With several runners of their own, a player rides the first; the others run on their instruction.
- The waiting room must stay open (the page asks every second or two). A phone that sleeps for more than 8 s at the wrong moment misses the off, and the meeting is settled on autopilot.
- The first order can be refused for a moment ("aguarde") while the stable's own last order is cooling: unchanged from the exhibition.

## Rollback

Deploy the previous revision. A room caught at the post by the rollback is settled by the old code with a fresh draw (it ignores `state.post`, which then stays in the file harmlessly until the same meeting number of a later season; to be safe, roll back when no race is on: `room.live` is null in every frame).
