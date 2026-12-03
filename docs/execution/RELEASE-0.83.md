# Release 0.83.0 — the League's panel for the operator

State: **deployed** 2026-12-03 to the app `studbook` (gru), revision `3ac19de` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261203T171447Z` (SHA256 `1bf7ff88…66fd`, matched on the machine), restore tested: 36 accounts, 1,184 horses, 0 problems; the 0.83 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the panel answers on the machine: the day book is empty, as expected on its first day, and the all-time line reads 10 accounts that moved $STUD. The world's audit is true.

The last piece of phase 1 that measures the others. Until now the League kept its last 24 meetings and nothing else: whether it worked could not be told. Nothing a player sees changes.

## The day book

The League now writes, for each day (UTC, the day a meeting was due to start), what was asked of it and what it gave:

- meetings run, meetings called off with horses entered, meetings nobody entered;
- starts that ran, and starts that did not (their meeting was called off, or the horse was scratched);
- entry fees and prizes;
- for each player who ran: her starts, the fees she paid and the prizes she received. A leased horse's fee and prize are counted to who paid and who received each part. The month's prize is counted on the day it is paid.

Sixty days are kept. The book is in `world.json`, beside the League's meetings. It moves no token: the world's audit is unchanged.

## What the operator reads

`/api/metrics`, which answers on the machine only, has a new `league` section: today, the last 7 days and the last 30, each with

- players who ran;
- starts asked and run, and the rate;
- meetings run, called off and empty, and the rate of those called off;
- players to a race;
- per player, entry fees and prizes only: mean spent, mean prize, mean result, and the share who ended ahead;

and, since the beginning and counting everything (registry, stalls, services, fees, prizes, rent received, haras bought) except what the test faucet gave: how many accounts moved $STUD, their mean result and the share ahead.

A rate with nothing to divide by is `null`, never zero.

`tools/league-report.mjs` prints it in Portuguese, with the plan's two tests for leaving phase 1 (starts run above 95% of those asked; fewer than 20% of meetings called off):

```
fly ssh console -a studbook -C "wget -qO- http://127.0.0.1:8080/api/metrics" | node tools/league-report.mjs
```

## What it cannot tell yet

- **Nothing before this release.** The book starts empty: the first days read "sem dados".
- Entries refused because a meeting was full are not counted (with divisions a class takes 64 entries in a slot).
- "Players active" are those who ran a race in the League, not those who opened the game; the latter is in `accounts`.

## Safety for the data in production

A world written before this release has no day book and is read as it is. Probed on a copy of the production backup of 2026-12-03: the server starts, the panel reads, and the all-time figures come from the books that were already there.

## Tests

- `tests/league.test.mjs`: a meeting run, one called off with horses entered, a horse scratched and a meeting left empty give the counts and rates; each player's fees and prizes are what her balance says; a fee that came back is not counted as spent; the window of days; sixty days kept; the world still adds up; the panel in words; and the real server answering after a race.
