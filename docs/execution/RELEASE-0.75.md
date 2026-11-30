# Release 0.75.0 — trophies

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `13380dba310e77a27cc87ff3ae13ec043f167a08`. Pre-deploy backup `20261130T220033Z` (SHA256 `4441ebae…781c`, matched on the machine), restore tested: 24 accounts, 806 horses, 0 problems; the restored `world.json` loaded with the new rules, showed no trophy and no haras win, and its audit passed. After the deploy the world is as it was before it (20,000 minted, 0 emitted, 1,612 burned, 10 horses registered, audit true). No trophy has been earned in production yet.

Seventh release of stage 2 of `docs/MONETIZATION-PLAN.md`, and its last piece: marks of what was done in the league, kept for good. Part of the world (`STUDBOOK_WORLD=test`). **A trophy moves no token and changes no horse.**

## The trophies

| Trophy | Earned by |
|---|---|
| Primeira vitória na Liga | a horse's first win in a league meeting |
| Cinco vitórias na Liga | its fifth |
| Cria da casa vencedora | the first win of a horse that was born registered (0.71) |
| Campeão / Vice-campeão / Terceiro do mês | the first three stables of a month's table when it closes (0.73) |

- A race trophy belongs to the horse and to whoever entered and rode it. When the horse ran on lease the trophy is the rider's and names the owner, who sees it among her own as her horse's.
- A month's trophy belongs to the stable, with the month and the points. It is given whether or not there was a pool to share.
- **A haras counts the races won by horses stabled in it**, shown on its card: what an owner has to show a tenant.
- Only wins from this release on are counted: nothing is reconstructed for races already run.

## Where they are seen

- On the league panel: "Troféus" lists the player's own, newest first, and "Últimos troféus da Liga" the last ten of everybody, by stable name.
- On a registered horse, a tag with how many it holds; on the lease market, the count beside the horse's record.
- No account is in any of it.

They are also what the horse's token will carry as attributes in stage 3; nothing of that is built here.

## What changed

- `server/league.mjs`: `TROPHIES`, awards in `settle` and `closeMonth`, `trophyView`, `trophiesOf`; `world.league.trophies` (the last 2,000 kept) and `world.league.harasWins`. Both optional: the `world.json` in production loads as it is.
- `server/world.mjs`: `wins` in the view of a haras. `server/lease.mjs`: the count in what the market tells of a horse.
- `assets/ui.js`, `assets/styles.css`: the two lists, the tags and the count on a haras card.

## Tests

- `tests/league.test.mjs`: the first and fifth win and none between, a horse that only places, a homebred winner, a win on lease seen from rider, owner and a third party, the month's podium with and without a pool, a month nobody scored in, no token moved, no account in a view; and against the real server the trophies follow the result of the race that was ridden.
- `tests/browser/league.spec.mjs`: the panel says what earns a trophy, and after the race shows one if the player's horse won.

## Stage 2 after this release

Done: the world and test token (0.69), the league (0.70), breeding care (0.71), leasing (0.72), the month's prize (0.73), certificates (0.74), trophies (0.75). Yearling preparation is not sold for the token (owner's decision, 2026-11-30). What remains before real value is stage 3 (testnet) and stage 4 (audit, then a new authorisation).
