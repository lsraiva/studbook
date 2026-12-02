# Release 0.80.0 — the month's prize for everybody who scored, and a leased horse's entry fee shared

State: **deployed** 2026-12-02 to `studbook-luann` (gru), revision `15b8e06` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261202T151236Z` (SHA256 `f27fbf4d…feef`, matched on the machine), restore tested: 32 accounts, 1,091 horses, 0 problems; no entry was held at the time, and calling off every open meeting on the restored world returned every fee and passed the audit. Two leases were taken in production (a QA round): their next entries are shared. December had six stables on the table; under the new rule all six would be paid.

Third release of phase 1 of the app's plan. Two rules the economy study found unfair to the player who is not at the top. Test token only.

## The month's prize

- **Every stable that scored in the month shares the prize**, in proportion to its points. Until now only the first ten did: with a thousand players, a whole month's burn would have gone to ten accounts.
- The pool is as before: the smaller of the cap and what was burned in the month. The same tokens are emitted; they reach more people.
- **The first three still keep the month's trophy.**
- **The test cap goes from 10,000 to 500,000 $STUD a month.** At 10,000 it was reached with about 33 players, and from there the test economy destroyed tokens every month, which is not what it is there to show. The real schedule is not decided by this release.
- A long list of winners is kept whole and told in part: the first twenty, and the viewer's own line.

With everybody paid, an account that scores a single point gets something. Before any real value, that needs verified accounts, or one person with many accounts collects many small prizes. It is on the plan, in phase 3.

## Leasing

- **The entry fee of a leased horse is shared as its prize is.** A rider who takes 40% of the prize pays 40% of the fee (rounded up); the owner pays the rest. Until now the rider paid the whole fee for a part of the prize: at average skill an entry of 50 returned 20.
- If the owner cannot pay her part, the entry is refused and nothing is charged.
- An entry taken out, scratched or called off goes back to whoever paid each part.
- A lease already taken in production keeps its share; from this release its entries are shared.

An owner who offers a horse now agrees to pay her part of each entry its rider makes. She ends the lease whenever she wants, except while the horse is entered.

## What changed

- `server/league.mjs`: `MONTH_PLACES` no longer limits the winners, `MONTH_PODIUM`, `MONTH_CAP`; an entry's `parts` (who paid how much) and its refund; the last month's winners told in part.
- `assets/ui.js`, `assets/i18n.js`: the texts of the month's prize and of leasing.
- `docs/ECONOMIA-DO-ECOSSISTEMA.md`: the two rules, and the problems of section 11 that 0.78, 0.79 and this release solved.
- `tools/economy-sim.mjs`: the study's comparison of "ten" against "all" keeps its own ten.

## Tests

- `tests/league.test.mjs`: fourteen stables all paid, in proportion; twenty-five paid and three trophies; a long list told in part.
- `tests/lease.test.mjs`: the fee shared 40 / 60, each part back when the entry is taken out or the meeting called off, an owner without balance stopping the entry, rider and owner ending a race with the same return; and against the real server.
- `tests/browser/lease.spec.mjs`, `league.spec.mjs`: the texts.
