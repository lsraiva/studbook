# Release 0.76.0 — the month's prize gives back what was burned

State: **not deployed** (branch `feat/ratio-and-decisions-20261201`).

A one-number change to 0.73, by the owner's decision of 2026-11-30, and the record of the decisions that open stage 3.

## The change

- **The month's prize is now the smaller of the cap and what was burned in the month** (`MONTH_BURN_RATIO` 1, it was 1.5). Under the cap, what the league emits in a month is exactly what the game burned in it: play no longer grows the supply.
- Why: the project document names "burn ÷ emission below 1 for several months" as a warning sign, and at 1.5 that ratio was 0.67 by construction.
- Nothing else of 0.73 changes: the cap (10,000 test $STUD), ten places, shares in proportion to points, closing at the turn of the month (UTC).
- No month has been closed in production yet, so no prize was ever paid at the old ratio.

## The decisions recorded

`docs/MONETIZACAO-PROJETO.md` section 12 now separates what was decided on 2026-11-30 from what is still open: the token's distribution and the supply of genesis horses and haras as the basis for the testnet contracts, fees set in dollars and paid in $STUD, the ratio above, yearling preparation not sold for the token, and the testnet deployer wallet created and kept by the owner (its key never passes through the assistant or the repository).

## Tests

- `tests/league.test.mjs`: the pool at the new ratio; under the cap the emission equals the burn; the server closing a month pays 400 for 400 burned.

Still a test token: nothing here has value, and mainnet or real money still need the audit and a new authorisation.
