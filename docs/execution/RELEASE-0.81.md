# Release 0.81.0 — the fixes of QA round 10

State: **deployed** 2026-12-02 to `studbook-luann` (gru), revision `8834157` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261202T213714Z` (SHA256 `36f32eb0…f62b`, matched on the machine), restore tested: 32 accounts, 1,101 horses, 0 problems. On the restored copy the 0.81 server found one covering without its sire (the one QA bought, room `r762743e04c`) and repaired it; horses, owners, genomes, pedigrees, balances, `world.json` and `users.json` were identical before and after. The same repair ran in production at the first start, once.

A release of fixes only, before the plan goes on. It answers the report of QA round 10 (made on 0.79.0), in the order of what cost the player most.

## 1. A covering bought from another room now works (R10-17)

- The market between rooms sold a covering and delivered a straw with no sire: it showed as "unknown", worth 0, and no mare could be covered with it ("that straw has no sire"). The price was charged.
- **The sire's record now comes with the straw.** The stallion stays in his room; the buyer's room keeps what a straw needs of him (name, bloodline, genes, value), marked as from elsewhere. He is never a horse of the buyer's yard.
- **Coverings already bought are repaired when the server starts:** horse ids are unique across rooms, so each sire is found where he stands and his record is added to the room that holds the straw.
- Found on the way: a sire kept only in the archive (a stallion the house took back) had no inbreeding figure, and the chance of a covering by him came out as "not a number". It is a number now.

## 2. The League's panel keeps what was chosen (R10-25)

- The panel is drawn again every few seconds. The form that registers a horse went back to the first haras each time, and a player could register at a haras she had not chosen.
- The panel is now redrawn only when something in it changed, and a choice made in a form (which haras, which horse) is put back after the redraw.

## 3. A button that spends asks twice, and says the price

- The first press changes nothing: the button reads "Confirmar · price · sobra balance". The second press, within eight seconds, pays. Pressing anything else, or waiting, takes the question back.
- In the League ($STUD): buying a haras, registering, renewing a stall, breeding care, certificate, entering a meeting (a leased horse shows the rider's part).
- In the room (guineas): buying a horse or a covering, in the room and between rooms; certifying a stallion; preparing a yearling.
- "Renovar" and "Dar baia" now show the week's price.

## 4. A filly is covered from two (R10-06)

- A foal of age 0 could be covered. A mare is now covered from the age she first races, two. The rule is the engine's, so it holds offline, online and for the house's stables; the button says why it is off.

## 5. A birth is shown once, and one scene at a time

- Each covering showed the last season's births again. The state keeps the last batch of births, and it rode along with every covering that took or missed.
- The page now remembers every moment it has shown (not only the last), shows a covering's answer alone, and shows only the player's own stable.
- A birth waits while a race or the "while you were away" card is on the screen, instead of opening on top of it. A birth of an earlier season is not replayed on a device that never saw it.

## 6. Portuguese where English was left

- The answer of a covering ("She is in foal", "what now"…), the next step of the yard, the coverings held, the tokens table (pending, minted, bind a wallet), "enter runners", "entered", the firsts strip, the lots of other rooms, and the refusals a player actually meets (no sire, not an address, no room with that code, not enough guineas, lot gone).
- The tokens table said "sage 3" for the season a horse was born in. It says the season.

## Not in this release

From the same report, still open: tokens going back to "unclaimed" after a restart for an account with a wallet (R10-21); joining another player's room (R10-24); negative times in a race's log (R10-11). The report's R10-29 and R10-36 are the rules as designed.

## Safety for the data in production

No balance, horse, genome or pedigree is changed. The repair at start only **adds** a sire's record to the archive of a room whose straw had none; it removes and rewrites nothing else. A backup with a tested restore is taken before the deploy, and the repair is run first on the restored copy.

## Tests

- `tests/server.test.mjs`: a covering bought between rooms arrives with its sire, the stallion stays, the price is paid once, a mare is covered with it, and the record is on disk.
- `tests/engine.test.mjs`: a filly of 0 and of 1 refused, of 2 accepted; a straw with no sire refused, bred after the record is added, the season turning after it; an older archive row still giving a real chance.
- `tests/browser/world.spec.mjs`, `league.spec.mjs`: the first press pays nothing and shows price and balance; another press elsewhere takes it back; the haras chosen in the register form is still chosen after the panel's redraws.
