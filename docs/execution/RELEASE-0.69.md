# Release 0.69.0 — the world above the rooms: test token, haras, registered horses

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `ae193553720db616b0ad70f6c556a64e23bfed7b`, **with the world switched off** (`STUDBOOK_WORLD` is not set there: `/api/world` answers 404 and no `world.json` exists). Pre-deploy backup `20261130T133011Z` (SHA256 `d6fd46ec…b0a1`, matched on the machine), restore tested: 22 accounts, 746 horses, 0 problems. CI needed three rounds for one phone-width check: a select as wide as its longest option, then a button label that did not wrap, then a measurement taken before the fonts were in.

First release of stage 2 of `docs/MONETIZATION-PLAN.md`. A room is one player's game; this adds what players share. **Off by default**: it exists only on a server started with `STUDBOOK_WORLD=test`.

## What is in it

- **$STUD de teste.** A test token with no value, kept on the server (not on a chain). Each account draws 5,000 once from a faucet.
- **Haras.** The house's own (12 stalls, rent at the top of the band) and a first lot of twelve small ones (6 stalls) for sale at 3,000. The buyer's payment goes 80% to the company account and 20% to the prize pool. At most three per account.
- **The owner's business.** The owner names the haras and sets the weekly rent of a stall, between 20 and 200. The owner sees who is in the stalls (by stable name) and how much rent has come in.
- **Registering a horse for the league.** A fee of 100 is burned, and the first week of a stall is paid in the haras the player picks. At most six per account. A stall can be renewed (up to four weeks ahead) and a horse moved to another haras.
- **Every rent is split:** 70% owner, 15% treasury, 10% burned, 5% prize pool. In the house's haras the owner's share goes to the treasury. An owner stabling their own horse pays only what is not theirs.
- A horse that is sold or lost gives up its stall.

## How it is kept honest

- `server/world.mjs` is a pure module: every function takes the world and returns the next one, or refuses. Tokens only move between named accounts (a player, or `faucet`, `burned`, `treasury`, `prizes`, `company`), so all balances always sum to zero; `audit` checks it, and the server refuses to save a world that does not add up.
- Changes are applied one at a time and written to `world.json` before they are acknowledged.
- A player's view carries their own balance and books, every haras with its free stalls and its owner's stable name, and nobody's account id or balance.
- `/api/metrics` (machine only) now reports the token's supply, what was burned, the treasury, the prize pool, and whether it adds up.

## On the screen

A panel on the Ledger screen, **Liga Oficial · teste**: balance and faucet, the player's registered horses, the form to register one, every haras as a card (buy, or for the owner: price, name, tenants), the player's own movements in the token, and the supply. Marked as a test throughout.

## What it does not do yet

- **There is no league to run in.** A registered horse with a stall has nowhere to race until the official meetings exist (next release). That is why this one ships switched off.
- No services in a haras yet (breeding care, foal prep), no leasing, no monthly league, no trophies.
- The token is a number in a file. The contracts, a real wallet and a chain come with stage 3.

## Tests

- `tests/world.test.mjs` (53 checks): every rule above; the accounts add up after every step; limits; rounding in whole tokens; the view leaks no id or balance; a forged world is found; the server with and without the switch, a burst of simultaneous requests, a sold horse, a restart.
- `tests/browser/world.spec.mjs`: against the real server, a player draws tokens, buys a haras, sets price and name, is paid by another player's horse, and registers her own; the panel on a phone; no panel offline.

## Rollback

Deploy the previous revision, or start without `STUDBOOK_WORLD`. `world.json` is ignored by older code.
