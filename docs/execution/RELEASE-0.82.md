# Release 0.82.0 — the League, the haras and the ledger each on its own screen

State: **deployed** 2026-12-02 to `studbook-luann` (gru), revision `bc73215` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261202T222546Z` (SHA256 `151c9613…75ea`, matched on the machine), restore tested: 32 accounts, 1,103 horses, 0 problems; the 0.82 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the page serves the two new tabs and the balances block, and the world's audit is true. The new screens were not played on production after the deploy.

The first answer to QA round 11 (made on 0.80.0): the ledger screen had seventeen blocks, mixing the wallet, the League, the haras and parts of the everyday game. No rule changes; nothing is charged or paid differently.

## Three screens where there was one

- **Liga** (new tab): the player's registered horses and the form that registers one, the meetings, the last results, the month's table, the trophies, and the horses she rides or may take on lease.
- **Haras** (new tab): her own haras first, with what it earned and the form that sets its prices side by side (they were two blocks apart); the horses she offers on lease; then every haras, where to stable a horse and which are for sale.
- **Carteira**: opens with the two balances side by side, guineas and $STUD, each saying what it is for. Then one statement: the guineas by season as before, and under it the League's movements in $STUD by kind, adding up to the balance.

The two new tabs exist only where the server has the League. Offline, or on a server without it, they are not offered, and a link to one of them lands on the ledger. Old links to `#ledger` keep working.

## Smaller things from the same report

- **The haras for sale that differ in nothing are one lot.** Ten identical cards at 3,000 $STUD are now one card with the count and a button for the next one.
- **The line of the token's supply said three figures that were being added up** (in circulation, burned, prize pool: the pool is part of what circulates). It now reads: minted, burned, in circulation, "of which" in the prize pool.
- **What was the everyday game's and sat in the ledger went where it belongs:** standings and rivals to the ranking, the week's log to the stable, the foals bred to breeding.
- "receipt" in the tokens table is translated.

## What changed

- `index.html`: the two tabs and their sections, the balances block, the blocks moved.
- `assets/ui.js`: `renderWorld` draws two screens (`#world`, `#world-haras`), each only when it changed; `renderWallet` draws the balances and the statement in $STUD, online and offline; the lease is told in two parts (what I ride, what I offer).
- `assets/styles.css`: the styles of the panel answer to `.world-host` instead of one id.

## Not in this release

From round 11: the horses' attributes at the post and during the race, filters in the markets, a menu for phones, account and profile. From round 10: R10-21, R10-24, R10-11.

## Safety for the data in production

Page only. The server is unchanged, and so are balances, horses, genomes and pedigrees.

## Tests

- `tests/browser/world.spec.mjs`: each screen shows its own and hides the others; the lot of identical haras and its count; both balances; the statement in $STUD adding up to the balance; offline, no League tabs and a link to one landing on the ledger; the phone width on the haras screen.
- `tests/browser/lease.spec.mjs`, `league.spec.mjs`: the owner offers from the haras screen, the rider takes and enters from the League's.
