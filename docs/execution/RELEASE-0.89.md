# Release 0.89.0 — races the players make for themselves

State: **deployed** 2026-12-04 to the app `studbook` (gru), revision `b082ab2` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261204T121147Z` (SHA256 `f9c9d4e5…8758`, matched on the machine), restore tested: 38 accounts, 1,274 horses, 0 problems; the 0.89 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the world's audit is true. No players' race had been made in production when this was written.

**Merged before the browser job had finished.** On the first head the browser job failed on both runs in `no-flicker.spec.mjs` (0.88's test): on the loaded runner the cross-fade to the next screen began more than a second after the change, inside the window the test watches, and was counted as animation. The trace of the failed run shows the screen still `yard` a second after the change to `racing`. The test now waits for the screen it changed to and names the animations it sees. The owner, who had checked the game himself, merged without waiting for the second run; engine and contracts had passed on the merged head.

Asked for by the owner on 2026-12-04: a way for players to create races and compete with each other, without it being one of the platform's meetings. Until now two players could hardly race each other: rooms run on their own clocks, and the League has meetings at fixed times against whoever turns up. Test token only.

## What a player sets

On the League's screen, under the platform's meetings, "Corridas de jogadores". Whoever makes a race chooses:

- **the course**, one of the League's seven (sprint, mile, classic, flying start, yielding, staying, heavy);
- **who may run**: only the class of her own horse, or any class;
- **the fewest and the most horses**, from 2 to 8;
- **the room**: open to any player, or closed with a password;
- **the kind**: friendly, or with an entry fee in $STUD (10 to 1,000);
- **when it is off**: in 3, 5, 10, 15, 30 or 60 minutes.

She enters it with her own horse as she makes it. Others join from the list, with the password if it is closed. A player leaves before entries close and has her fee back; whoever made the race cancels it instead, and every fee goes back. Entries close thirty seconds before the off. The race is then run and ridden live exactly as a League meeting is.

## The two kinds (owner's decisions)

| | Friendly | With a fee |
|---|---|---|
| Tokens | none move | each fee is held until the race is run |
| The fees | — | 80% make the purse, 10% are burned, 10% go to the treasury, as in the League |
| The purse | — | 50 / 25 / 15 / 10 to the first four; the winner takes what a short field leaves (in a race of two: 75% and 25%) |
| The horse's career | **not a start** | **a start**, as a League meeting is |
| A horse whose career is over | may run | may not |

## What neither kind does

- **No points for the month's table, and no trophy.** Two friends racing each other all day must not be a way to the month's prize.
- **No subsidy from the prize pool.** The purse is what the entrants paid and nothing else.
- **The house does not fill the field.** Only the players' own horses run. A race without its minimum when entries close is called off and every fee goes back.

## Limits

- One open race at a time for whoever makes them.
- A horse is in one race at a time, the League's meetings and the players' races counted together.
- A leased horse does not run in these races in this release.
- The horse has to be registered, with its stall paid up to the race, and at the League (not at home).
- The password is kept as a salted hash; it is never sent to anybody, and neither is any account.

## Before real value

A race with a fee between two accounts is a way to pass tokens from one to the other: one loses on purpose. With the test token that does not matter. Before the token has value it needs verified accounts and limits, and it is part of the question already put to the lawyer (players staking against each other, the platform keeping a part). **Nothing here changes that mainnet and real money need an audit and a new authorisation.**

## What changed

- `server/custom.mjs` (new): the rules, pure — create, join, leave, cancel, scratch, post, call off, settle, and what a player is shown.
- `server/index.mjs`: `POST /api/world/race/{create,join,leave,cancel}`; the League's tick takes these races to the post with the players' horses only and settles them; the live race is asked for and ridden through the same endpoints as a meeting's (`/api/league/live?meeting=P<n>`).
- `server/league.mjs`: a horse in one of these races is not entered in a meeting.
- `assets/ui.js`, `assets/i18n.js`, `assets/styles.css`: the section, the form, the list, and the refusals in Portuguese.

The races are kept in `world.json` under `custom`; the last thirty finished are kept.

## Safety for the data in production

A world without `custom` is read as it is. Nothing is added to it until a player makes a race. The League's own meetings, table, trophies and day book are untouched.

## Tests

- `tests/custom.test.mjs` (new, 74 checks): every setting and its refusals; the password; joining, leaving, cancelling; the minimum; the fee held, divided and paid, to the token; a race of two; a friendly race moving nothing and costing no start; no points, no trophy; a horse in one race at a time across the League; what a player is shown, with no account or password in it. And against the real server: a closed race with a fee made, refused a wrong password, joined, waited for, ridden, settled, 20 burned of 200, a start counted; and a race alone at the close called off.
- `tests/browser/player-races.spec.mjs` (new): the form with every setting, a refusal in Portuguese, the choices kept across redraws, the fee asked twice, the card as its maker and as another player see it, the wrong and the right password, the waiting screen, leaving, cancelling; and the form on a phone.
