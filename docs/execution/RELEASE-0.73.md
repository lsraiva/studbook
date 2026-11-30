# Release 0.73.0 — the month's prize

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `af4a3c2aa0f340580235200dee47190ffd99088c`. Pre-deploy backup `20261130T192843Z` (SHA256 `950fe4a2…e5c5`, matched on the machine), restore tested: 24 accounts, 809 horses, 0 problems; on the restored `world.json` the calendar was noted without moving a balance and a trial close of November passed the audit. After the deploy: supply unchanged (20,000 minted, 0 emitted, 1,612 burned), audit true, and the world on disk notes `2026-11` as the month being played. No stable had scored a point in November at that moment, so unless one does before midnight UTC the first close emits nothing. The machine stops when idle: a month is closed at the first tick after it wakes.

Fifth release of stage 2 of `docs/MONETIZATION-PLAN.md`: the league's monthly prize, which is the only place the game creates new tokens for play. Everything else a player wins was paid in by players. Part of the world (`STUDBOOK_WORLD=test`), in the test token.

## The rule

- When a month ends (UTC), its table is closed and a **pool** is paid to the stables at the top of it.
- **The pool is the smaller of a cap and 1.5 times what was burned in that month.** So the emission follows the use of the game: a quiet month creates little, no month creates more than the cap, and a month in which nothing was burned, or nobody scored, creates nothing.
- The cap is **10,000 $STUD de teste** a month. That is a test-scale number, chosen against a faucet of 5,000 per account; the real schedule (45 / 75 / 75 / 60 / 45 million a year out of the rewards allocation) is in `docs/MONETIZACAO-PROJETO.md` and is not decided by this release.
- The pool is shared by the **first ten stables** of the month's table, in proportion to their points. Whole tokens; what rounding leaves goes to the leader. A tie is ordered the same way every time.
- Points are scored as before (10 / 6 / 4 / 2 for the first four of a meeting) and belong to whoever entered and rode the horse, so a rider of a leased horse scores for herself.

At 1.5 times the burn the supply grows by half of what a month burned, up to the cap. That ratio is the plan's and is the first number to watch with real play: at 1.0 the prize would only give back what was burned.

## The accounts

- A new system account, `rewards`, is what the prize is emitted from; like the faucet it goes negative by what it gave. The supply reports `emitted` on its own and counts it in `minted`. Every balance together is still zero.
- `world.league.season` notes the month being played and what had been burned when it began; `world.league.closed` keeps the last twelve months closed (burn, pool, who was paid). Both are optional in the file: a world saved before this release loads as it is.
- **First run in production.** The world has scored points since 0.70 with no calendar. The first tick notes November 2026 as the month being played, counting everything burned so far (the world began on 30 November); when the clock reaches December, November is closed and paid. If the release is deployed after the month has turned, November is still noted first and closed at the next tick, not forgotten.

## What changed

- `server/league.mjs`: `monthPool`, `monthShares`, `burnedThisMonth`, `closeMonth`; the view carries the prize so far, what each stable on the table would win today, and last month's prize.
- `server/world.mjs`: the `rewards` mint account, `emitted` in the supply.
- `server/index.mjs`: the league's tick closes the month.
- `assets/ui.js`, `assets/styles.css`: on the league panel, the prize if the month ended now with its rule and a countdown, a "Prêmio hoje" column on the table, last month's prize and who won it; long countdowns are told in days.

## Tests

- `tests/league.test.mjs`: the pool at the edges (nothing burned, the cap, nobody scored), the shares and their rounding, ten places, ties, a month played, closed once and paid, the books, the new month starting from nothing, a clock that goes backwards, points scored before the calendar existed; and against the real server a month that ended while the server was away is closed and paid at its first tick, the operator sees what was emitted, and a player sees the prize with no account in it.
- `tests/browser/league.spec.mjs`: the prize, its rule and countdown on the panel, and the table's prize column.

## Not in this release

- Trophies, yearling preparation and certification as haras services: still to come in stage 2.
- Still a test token: nothing here has value, and mainnet or real money still need the audit and a new authorisation.
