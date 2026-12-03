# Release 0.87.0 — the small items of QA round 10 that were still open

State: **deployed** 2026-12-03 to the app `studbook` (gru), revision `95e996e` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261203T234450Z` (SHA256 `39190546…7ad0`, matched on the machine), restore tested: 37 accounts, 1,229 horses, 0 problems; the 0.87 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. CI failed once on two tests that were not defects of the game (a market-search test that forgot the search also matches the seller, and an older five-meeting test over its time limit); both were corrected before the merge. The world's audit is true. The changes were not played on production after the deploy.

Round 10 listed 43 items. The serious ones went out in 0.81 and 0.84. This release goes through the rest and fixes the twelve that were still true and needed no decision. Page only, except for texts.

## Fixed

| Item | What it was | Now |
|---|---|---|
| R10-01 | the password's rule appeared only after an error | "mínimo de 8 caracteres" is on the sign-in form |
| R10-03 | after signing out, the address kept the last player's screen | the address is cleared on the way out |
| R10-09 | the shop's "usar" was off with no reason | it says there is none of the item to use |
| R10-14 | the first press on "Aguardar a largada e montar" seemed to do nothing | the waiting screen opens before the race's code is fetched, and the button takes one press |
| R10-15 | the race cards said three meetings a season, the rest of the game four | four everywhere |
| R10-20 | a price was "₲ 20" in one place and "20 ₲" on the button | "₲ 20" everywhere |
| R10-27 | "Comprar" a haras was on with no balance for it | off, with how much is missing |
| R10-28 | with her horse of a class already entered, the next meeting said "no horse of yours of this class" | it says the horse is already entered in another meeting |
| R10-30 | the certificate used a decimal comma, the rest of the game a point | one mark |
| R10-35 | "1 vitórias" in the ranking | "1 vitória" |
| R10-38 | the log said "180 GNS" beside "180 ₲" | ₲ everywhere |
| R10-41 | on a narrow or much-zoomed screen the field's table cut words letter by letter | each runner is a card, and words break whole |
| R10-43 | a paid action in the League gave no sign for one to three seconds | the button reads "Aguarde…" until the answer comes |

## Looked at and left

- **R10-16** (a League race starting 35 seconds early): the server starts the race at the announced time or later, never before (`Math.max(meeting.startsAt, now + 1000)`). The report itself says its log could not tell the waiting screen from the off. Not changed.
- **R10-13** (two horses called "Jarvale" in one race): they are "Jarvale (L2)" and "Jarvale (L4)", two horses of different bloodlines. Names are not unique across bloodlines by design.
- **R10-19** (the world market showing only the house's coverings): it shows what is on offer; players had listed nothing.
- **R10-29, R10-36**: the rules as designed, as said in 0.81.
- **R10-31** (the burn not traceable line by line): the statement shows what each account paid; it does not show which part of each payment was burned. Left for when the ledger is wired (plan, phase 3).
- **R10-33, R10-34** (the "while you were away" summary): not looked into in this release.
- **R10-39** (reasons of disabled buttons only as tooltips), **R10-40** (digit shortcuts that cannot be switched off): not done.

## Safety for the data in production

Page and texts only. The server is unchanged.

## Tests

- `tests/browser/world.spec.mjs`: a haras the balance cannot pay is off and says what is missing, and is on again with the tokens; the certificate's figure with a point.
- `tests/i18n.test.mjs`: the price and the guineas' sign written one way.
