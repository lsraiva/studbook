# Release 0.71.0 — breeding care at the haras

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `a367b4ecc2748eb26c294ce8c84de9ac1f918876`. Pre-deploy backup `20261130T170903Z` (SHA256 `e58da6ee…2f8f`, matched on the machine), restore tested: 23 accounts, 757 horses, 0 problems; the restored `world.json` loaded with the new rules and its audit passed. After the deploy the world is as it was before it: 15,000 minted, 725 burned, 1 haras owned, 5 horses registered, audit true; `/api/world/care` asks for a sign-in. Not yet used by a person in production.

Third release of stage 2 of `docs/MONETIZATION-PLAN.md`: the second income of a haras owner. Until now a haras earned rent; now it also sells a service. Part of the world, so it exists only on a server started with `STUDBOOK_WORLD=test`, and it is paid in the test token.

## The rules

- **Each haras has a breeding-care fee**, per foal. The owner sets it between 30 and 150 $STUD; a haras starts at 80; the house charges the top, 150, as it does with rent. A haras saved before this release charges the default without its file being touched.
- **A player pays it for a registered mare whose stall is paid up**, to the haras she is stabled in, at that haras's fee. It is split as a rent is: 70% to the owner, 15% to the treasury, 10% burned, 5% to the prize pool. An owner paying for her own mare pays only the 30% that is not hers.
- **It holds for her next birth.** Every foal of that birth (twins too) is a registered horse from birth: no registration fee (100 $STUD, burned, for any other horse), a line in the registry saying which mare and which haras it was born in.
- **A foal born registered stays at its dam's foot**: it takes no stall, pays no rent and is outside the limit of six, until its owner gives it a stall (a week's rent at that haras). From then on it is a horse like any other, and counts toward the six.
- Care is paid once per birth. Only a foal born in a season after the payment is covered, so a foal already on the ground is never registered by it. If the mare is sold or lost before foaling, the care goes with her.
- The game's own care at covering (in guineas, in the room) is untouched: this is the league's layer, in the token.

So the price of registering a horse of one's own breeding is now set by haras owners competing inside a band, below the 100 burned at the door, and 70% of it is income for a player instead of all of it leaving the game.

## What changed

- `server/world.mjs`: `CARE_BAND`, `careOf`, `setCare`, `payCare`, `bornRegistered`; one `payHaras` for every payment to a haras; a permanent `registry` (every horse ever registered, and how); foals at foot in `stalls` with `atFoot`. New fields are optional, so the `world.json` in production loads as it is.
- `server/index.mjs`: `POST /api/world/haras/care` and `POST /api/world/care`; on `GET /api/world` the foals of the player's mares under care are found in her room and registered.
- `assets/ui.js`, `assets/styles.css`, `assets/i18n.js`: on the league panel, the fee on each haras card, the owner's field for it and what it earned her, the button on a registered mare, the tags "cuidado na cruza pago" and "nascido no haras", the foal "ao pé da mãe" with "Dar baia".

## Tests

- `tests/world.test.mjs`: the fee and its band, the split, the books, every refusal, twins, a foal at foot outside the stalls and the limit, a world saved before the service; and against the real server a mare is put under care, covered with the starter covering, the season turns and her foal is found registered, once, at no charge.
- `tests/browser/world.spec.mjs`: a tenant pays the care from the panel and the owner sees it earned and changes her fee.

## Not in this release

- Preparing a yearling and certification as haras services, leasing a horse, the month's prize: still to come in stage 2.
- Still a test token: nothing here has value, and mainnet or real money still need the audit and a new authorisation.
