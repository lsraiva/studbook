# Release 0.72.0 — leasing a horse for the league

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `d6fd3655df38e51c4f0c9cb3b2a6c48eeb45ad16`. Pre-deploy backup `20261130T183735Z` (SHA256 `3139f1d7…666e`, matched on the machine), restore tested: 24 accounts, 807 horses, 0 problems; the restored `world.json` loaded with the new rules and its audit passed. After the deploy the supply is as before it (20,000 minted, 1,367 burned, 12 horses registered, audit true); 150 $STUD held as entry fees went back to players, the restart having called off the meetings that were open, as designed. `/api/world/lease/*` asks for a sign-in. Not yet used by a person in production.

Fourth release of stage 2 of `docs/MONETIZATION-PLAN.md`: the way into the league for a player with no registered horse, and a way for an owner to have more horses run than she has time to ride. Part of the world, so it exists only on a server started with `STUDBOOK_WORLD=test`, and it is played in the test token.

## The rules

- **The owner offers** a registered horse of racing age with a stall of its own, naming the rider's share of its prizes: between 20% and 70%, in whole percent. An offer costs nothing and stays until it is taken or taken back.
- **Another player takes it**, for 7 days, at no charge. An account rides at most 2 leased horses. A horse with a lapsed stall, or entered in a meeting by its owner, cannot be taken.
- **While it is leased the rider enters it** in meetings of its class, pays the entry fee and rides it live. The owner cannot enter it. The horse stays in its owner's yard and stall; the owner goes on paying the rent, and if the stall lapses the horse cannot be entered.
- **Each prize is split** at the share fixed when the horse was entered: the rider's part rounded down, the rest to the owner. The month's points go to the rider; the league record stays with the horse.
- **Either side ends it** at any time, except while the horse is entered in a meeting that has not been run. After 7 days it ends by itself. A horse that is sold or lost takes its lease with it.
- On the market a horse is told by its name, its owner's stable, its haras, class, age, sex and league record. Nothing else of the owner's yard is shown, and no account.

Nothing is minted and nothing new is charged: leasing only decides who receives a prize that the league already pays out of entry fees. The token's accounts still sum to zero.

## What changed

- `server/lease.mjs` (new, pure): `offer`, `take`, `end`, `sweep`, `leaseView`.
- `server/league.mjs`: `enter` lets the rider of a leased horse enter it and refuses its owner; the entry carries the owner and the share; `settle` splits the prize (`leasePrize` in the owner's books).
- `server/world.mjs`: `forget` drops the lease of a horse that is gone. `world.leases` is optional, so the `world.json` in production loads as it is.
- `server/index.mjs`: `POST /api/world/lease/offer|take|end`; a leased runner is found in its owner's yard and runs under its rider's name; expired leases are swept on the league's tick; the world's payload carries the leases and the class of each horse the player rides.
- `assets/ui.js`, `assets/styles.css`, `assets/i18n.js`: the "Arrendamento" section of the league panel (what you ride, your own horses on offer or leased out, the offer form, the market); leased horses in the entry forms of the card; the rider's part in a result.

## Tests

- `tests/lease.test.mjs` (new, in `npm test`): the rules (every refusal, the band, the limit of two, the split and its rounding, the books, points and record, ending, the week running out, a horse that is gone, a world saved before leasing, no account in any view) and, against the real server, an owner offers, a rider takes, enters, rides the live race, and the prize is split between the two balances.
- `tests/browser/lease.spec.mjs` (new): the same from the panel in two browsers, and the section on a phone.

## Not in this release

- A price to take a lease, longer terms, and renewing without ending first.
- The month's prize, trophies, yearling preparation and certification as haras services: still to come in stage 2.
- Still a test token: nothing here has value, and mainnet or real money still need the audit and a new authorisation.
