# Release 0.90.0 — the maker of a race chooses how its purse is divided

State: **deployed** 2026-12-04 to the app `studbook` (gru), revision `c32bd6a` (see `/api/health` on the machine for the full hash), after CI passed on both runs. Pre-deploy backup `20261204T142015Z` (SHA256 `3d1da91b…dfdc1`, matched on the machine), restore tested: 39 accounts, 1,320 horses, 0 problems; the 0.90 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. The one players' race in production (P1, run on 0.89) had been settled; none was open. After the deploy the world's audit is true. No race had been made with the new choice in production when this was written.

Asked for by the owner on 2026-12-04, after trying 0.89 in production: a race of two at 100 $STUD paid 120 to the winner and 40 to the loser, because every players' race divided its purse as the League does (50 / 25 / 15 / 10, the winner taking what a short field leaves). With two runners the first should take the whole prize; and whoever makes the race should choose how the prize is divided. Test token only.

## What changed for a player

The form to make a race has one more choice, "Prêmio (com inscrição)":

| Choice | The purse goes |
|---|---|
| **tudo para o vencedor** (what a race has unless she chooses otherwise) | 100% to the winner |
| dois primeiros | 70 / 30 |
| três primeiros | 60 / 30 / 10 |
| quatro primeiros | 50 / 25 / 15 / 10, as in the League |

If fewer horses run than there are places paid, the winner takes the share nobody ran for, as before. The card of a race says how it divides its purse, so whoever joins knows before paying. A friendly race has no purse and the choice does nothing there.

**What did not change:** the purse is still 80% of the fees; 10% are burned and 10% go to the treasury. In a race of two at 100 the winner now takes 160, not 200.

## Data in production

A race keeps its choice in `prize` (`all`, `two`, `three`, `four`). A race made on 0.89, with no choice kept, is shown and paid as the first four, as it was promised when its entrants paid.

## Files

`server/custom.mjs` (`PRIZES`, `PRIZE_DEFAULT`; `create` checks the choice, `settle` pays by it, `view` tells it), `server/index.mjs` (the endpoint passes it), `assets/ui.js` (the field, the card, the note), `assets/i18n.js` (the refusal).

## Tests

- `tests/custom.test.mjs` (85 checks, 11 new): each way with two and with three runners, to the token; the default; a share nobody ran for; a way not on offer refused; every way adds up to the whole purse; an older race with no choice kept. Against the real server the race of two is now made winner-takes-all and pays 160 and 0.
- `tests/browser/player-races.spec.mjs`: the field with its four ways and its default, kept across redraws, and told on the card to its maker and to whoever joins.
