# Release 0.70.0 — the official league

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `a879af8e4c7d51e4c2f36a260e7f208bf7e87995`, **with the world switched on** (`STUDBOOK_WORLD = 'test'`). Pre-deploy backup `20261130T135950Z` (SHA256 `2b53dc4f…52a5`, matched on the machine), restore tested: 22 accounts, 730 horses, 0 problems. After the deploy: `/api/world` asks for a sign-in instead of not existing, 13 haras (none owned), four meetings on the card, nothing minted yet, the token's audit passes. Not yet played by a person in production.

Second release of stage 2 of `docs/MONETIZATION-PLAN.md`. **This release also switches the world on in production** (`STUDBOOK_WORLD = 'test'` in `fly.toml`), by the owner's decision of 2026-11-30: from here every player sees the league panel on the Ledger screen, with a test token. With 0.69 a horse could be registered and stabled; now it has somewhere to run. Part of the world, so it exists only on a server started with `STUDBOOK_WORLD=test`.

## The rules

- **A meeting every 15 minutes**, one race each, taking turns between three classes (C below value 5, B up to 6.5, A above) and the seven courses. Four meetings are always on the card.
- **Entering** costs 50 $STUD de teste, for a registered horse of the meeting's class whose stall is paid up to the race. One horse per stable in a meeting, a horse in one meeting at a time. Entries close a minute before the off; until then a horse can be taken out and the fee comes back.
- **The field** is the players' horses and, up to eight runners, the house's: rivals from the entrants' own rooms, nearest the class first.
- **The race** is run live on the server's clock with the game's own engine, exactly as a room's official race is (0.63, 0.67): the entrant rides, the answer is a window a few seconds ahead, the result is the race that was ridden.
- **The money.** Of the fees, 80% make the purse, 10% are burned and 10% go to the treasury. The prize pool adds a subsidy: 5% of what it holds, at most 200. The purse pays the first four home 50 / 25 / 15 / 10. What a house horse wins stays in the prize pool.
- **Points** for the month's table: 10, 6, 4, 2. Each horse keeps a league record.
- A meeting nobody entered, or found at the post after a restart, is called off and every fee returned.

So what a player wins was paid in by players (fees, rents, haras), never printed. The token's accounts still sum to zero after every meeting.

## What changed

- `server/league.mjs` (new, pure): the card, entries, post, settlement, the view.
- `server/world.mjs`: a `stakes` account holds entry fees until a meeting is settled.
- `server/index.mjs`: the league's clock in the tick; `GET /api/league/live`, `POST /api/league/live/order`, `POST /api/world/league/enter|withdraw`; the world's payload carries the league and the class of each of the player's horses.
- `assets/race/live.js`: `prepareField`, a live field from horses of any room.
- `assets/ui.js`: the league on the Ledger panel (card with countdowns, entry, the month's table, last results); the waiting room and the live race screen now take a room's race or a league meeting.

## Tests

- `tests/league.test.mjs`: 39 checks on the rules (classes, the card, every refusal, the split of the fees, the purse, house prizes, points, records, a meeting called off, the view leaks no account) and 15 against the real server (a card, the class of each horse, an entry, a full field, the race in windows with no account or seed in it, a ride, a watcher who cannot ride, settlement, the balance, the token's audit).
- `tests/browser/league.spec.mjs`: against the real server, a player enters a meeting, waits for the off, rides, and sees the result and the purse; the card on a phone.

## Known limits

- **Too few players to make a market.** With one human in a field of eight, the purse is mostly the subsidy; that is a test of the mechanism, not of the economy.
- The house's runners come from the entrants' own rooms. A player with unusually strong rivals at home meets them in the league.
- A horse's class is read from its value in its own room, and values are relative to each room's field. Classes across rooms are therefore only roughly comparable. A world-wide rating is needed before anything is at stake.
- Leaving the waiting screen does not withdraw the horse: it runs on its stable's instruction.
- No services in a haras, no leasing, no trophies yet; the month's table has no prize.

## Rollback

Deploy the previous revision, or start without `STUDBOOK_WORLD`. Entry fees held for meetings not yet run stay in `stakes` in `world.json` and would need returning by hand.
