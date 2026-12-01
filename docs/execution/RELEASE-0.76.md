# Release 0.76.0 — the month's prize gives back what was burned

State: **deployed** 2026-12-01 to `studbook-luann` (gru), revision `bbcad45d5ed27e386e867e0c553e418a0c669d61`. Pre-deploy backup `20261201T010210Z` (SHA256 `35ed17b2…c127`, matched on the machine), restore tested: 24 accounts, 808 horses, 0 problems. That backup shows the first month ever closed: November 2026 was closed by 0.75 one second after midnight UTC with 1,647 burned and nobody on the table, so its pool was 0 and nothing was emitted. After the deploy: 20,000 minted, 0 emitted, 1,667 burned, audit true; December is being played at the new ratio.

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
