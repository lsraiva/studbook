# Release 0.84.0 — the three items of QA round 10 that were still open

State: **deployed** 2026-12-03 to the app `studbook` (gru), revision `24a709d` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261203T180156Z` (SHA256 `15effc04…b5f2`, matched on the machine), restore tested: 36 accounts, 1,208 horses, 0 problems; the 0.84 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy, of 116 token intents 43 read as pending and 4 as minted, where the day before none was pending: the horses of the 8 accounts with a wallet are claimable. The world's audit is true.

## Tokens "unclaimed" on an account that has a wallet (R10-21)

- "Unclaimed" means the account has no wallet. But only the horses that were there **when the wallet was bound** became claimable: a foal born later, or a horse bought later, stayed "unclaimed" for ever, with the note "bind a wallet" on an account that already had one. That is what the report saw on an older account.
- A horse that comes to an account with a wallet is now claimable from the start.
- A horse bought since the room last turned had no token until the next meeting; the list of tokens now includes it when it is asked for.
- Nothing is written differently for what was already pending or minted. On the first start, the horses that were wrongly "unclaimed" read as pending.

## Joining another player's room (R10-23, R10-24)

- **The table said "Room main" and offered a link to `?room=main`**, which is the offline build's and opens nothing online. Online, the block now shows the room's own code and where it is in its calendar, a field to type another room's code, and a button to copy one's own.
- **The refusal stays on the page, in Portuguese, and says what to do.** It was a toast in English that left in a few seconds. When the two rooms are at different points it now says where each is and which of the two has to wait: "Sua sala está na temporada 3, reunião 2; a outra está na temporada 2, reunião 1 … A sua está à frente: espere a outra chegar aonde você está."
- The other refusals of a change of room are translated (entries held, a mare in foal, lots on the market, a full room, an account with a wallet).

**What does not change:** a stable still changes rooms only when both are at the same season and meeting. Each room runs on its own clock, so in practice two players have to agree on the moment. Aligning the clocks would mean ageing one stable's horses to match the other's, which this release does not do.

## Negative figures in the result (R10-11, R10-12)

- The placed horses of the last race were shown with the race's own figure, which in the causal race is negative ("−315.97"), as if it were a time. They are now told by their distance to the winner, in the same words the rest of the result uses ("2 corpos atrás", "um pescoço atrás"); the winner reads "vencedor".
- A player's own horse read "atrás 22.28", with no unit. It reads the same distance in lengths.

## Also

- "X consigns Y at 29 GNS" and "X offers a straw from Y" in the week's log are translated.
- A stray NUL byte in a test written for 0.83 is replaced by plain text.

## Safety for the data in production

No balance, horse, genome or pedigree is changed. Token intents are derived from the rooms at start; what was already pending or minted is read from `mints.json` as before.

## Tests

- `tests/server.test.mjs`: a horse bought after the wallet was bound has its token at once, pending and with the account's address.
- `tests/room-transfer.test.mjs`: the refusal names where each room is.
- `tests/engine.test.mjs`: in both race engines the placed horses carry their distance to the winner; the causal figure is negative and is not shown.
- `tests/browser/world.spec.mjs`: the table shows the room's code and no link to "main"; a wrong code leaves its refusal on the page, in Portuguese.
