# Release 0.79.0 — a race for every class at every slot, and divisions

State: **deployed** 2026-12-02 to `studbook-luann` (gru), revision `aca5609c6e6b4a4e58d5b61a3d4ef486317f7822`. Pre-deploy backup `20261202T070831Z` (SHA256 `8d0fc356…734e`, matched on the machine), restore tested: 30 accounts, 973 horses, 0 problems; on the restored world the new card was added without moving a balance and the audit passed. After the deploy: twelve meetings of the new kind on the card (three a slot), the world as it was (45,000 minted, 0 emitted, 2,312 burned, audit true).

Second release of phase 1 of the app's plan: the League that works. Test token only.

## The problem

- A slot (a quarter of an hour) had one race, for one class, and the classes took turns: a horse waited up to 45 minutes for a race of its class. With few players that spread them thin, and most meetings were called off for want of entries.
- A race took eight entries at most, and there was one a slot: 768 starts a day for the whole League, whatever the number of players.

## The rule

- **Every slot has a meeting for each class** (C, B and A), over three different courses. A horse of any class has a race at the next slot.
- **A stable enters one horse a slot**, whatever its class: a player rides one race at a time. (It was one horse a meeting, when a slot had one meeting.)
- **A class with more entries than a field holds runs in divisions**: when entries close, the meeting becomes as many races as it needs, the entries dealt evenly (nine are five and four). Each division is a race of its own: its own field, its own purse from its own fees, its own result. A class takes up to 64 entries a slot.
- A meeting nobody entered is called off, as before, and is no longer kept in the record. One called off with entries is kept, so its players are told.

Nothing about the money of a race changes: 80% of the fees to the purse, 10% burned, 10% to the treasury, the subsidy from the prize pool, 50/25/15/10 to the first four.

## What a player sees

- The card shows the meetings of the classes of her own horses, instead of every meeting: with three a slot, the whole list would be twelve cards. A slot where she already has a horse shows only that meeting.
- A division says which it is ("divisão 2 de 3").
- With no horse at the League, the card says how to get one.
- **On a phone the registered horses are now a list, not a table.** With a registered horse the panel was 40 pixels wider than the screen: the tags and buttons added since 0.71 had never been tested at that width with a horse in them.

## Safety for the data in production

- Meetings now have a class in their id (`L123-B`). The meetings already on the card in production keep their old ids and are run or called off as they are; new ones are added beside them. For up to four slots the two kinds overlap, which changes nothing for a player.
- No balance, horse or stall is touched. New fields (`division`, `divisions`) are optional.

## What changed

- `server/league.mjs`: `meetingOf(slot, class)`, three meetings a slot in `ensureMeetings`, `divide`, `divisionFor`, one horse a stable a slot, `MAX_ENTRIES` in place of `MAX_HUMANS`, empty called-off meetings dropped.
- `server/index.mjs`: a meeting over the size of a field is divided before it is posted; a player asking for the meeting she entered is answered for the division her horse is in.
- `assets/ui.js`, `assets/styles.css`: the card by the player's classes, the division label, the list of registered horses on a phone.

## Tests

- `tests/league.test.mjs`: three meetings a slot over three courses; one horse a stable a slot; nineteen entries are three races of 6, 6 and 7 with no entry lost and no token moved; a division settled by itself with its own purse; finding a player's division; empty called-off meetings dropped and those with entries kept; a meeting of the old kind still entered.
- `tests/browser/league.spec.mjs`: the entry is offered at once, the card shows one class, and with a registered horse every row, tag and button is inside a phone's screen.

## Not covered end to end

Divisions are tested as rules, not against the running server with nine real accounts in one class: the starter horses of test accounts fall in different classes. In production it needs more than eight entries of one class in one slot, which is far from today.

## Not in this release

Fewer slots a day while there are few players. With three classes a slot the problem it was meant for (a horse waiting for its class) is gone; whether slots should be longer when the League is small is left to be decided with real numbers.
