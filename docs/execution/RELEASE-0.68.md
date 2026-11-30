# Release 0.68.0 — the books: every movement written down, and the operator's metrics

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `c1549d1eea9522df45b4a4528a893fe00ed9c9aa`. Pre-deploy backup `20261130T030546Z` (SHA256 `a9fa9fb0…2e75`, matched on the machine), restore tested: 22 accounts, 735 horses, 0 problems. The old-against-new proof was repeated on that copy: same result in all 21 rooms, 84 books add up. First reading of `/api/metrics` in production: 22 accounts, 0 verified, 4 with a wallet, 21 human stables of which 8 cannot pay an entry fee; activity, retention and the currency ratio start from this release. Found while reading it: after a restart, the mint intents of accounts that already have a wallet come back as `unclaimed` instead of `pending` (old behaviour, not yet fixed).

Second release of stage 1 of `docs/MONETIZATION-PLAN.md`. Before a currency can be worth anything, every movement of it has to be accounted for, and somebody has to be able to see whether it drains or floods.

## 1. The books

Until now a balance was changed in 28 places in the engine and one in the server, and only some of them left a trace (a list of ten lines per room). Now every movement goes through one function, `book(state, stable, amount, kind)`, and nothing else may touch `guineas` (a test reads the source to enforce it).

A stable keeps, by kind of movement, its totals for each of the last eight seasons and for its whole life since its books were opened, plus the balance it opened them with. So at any moment **balance = opening balance + everything in the books**, and `booksBalance` finds a balance that does not add up.

| Sort | Kinds |
|---|---|
| Source (the house creates) | `prize`, `houseSale`, `forcedSale`, `relief`, `stipend`, `premium`, `grant` |
| Sink (the house destroys) | `fee`, `upkeep`, `care`, `prep`, `certify`, `item`, `starter`, `stipendCap` |
| Transfer (between stables; the gap is the rake) | `marketBuy`, `marketSale` |

- A stable that existed before gets its books at its first movement, opened on the balance it had. Nothing is migrated.
- **The game is unchanged.** On the restored production data (backup `20261130T021729Z`, 21 rooms), twelve meetings per room with the old code and with the new give the same balances, random stream and horse counts, and all 84 stables' books add up.

## 2. The statement

The Ledger screen has a new panel, **Extrato**: this season beside the last, by kind, with the result of each and the total since the books were opened. If a balance ever fails to add up, the panel says so.

## 3. The operator's metrics

`GET /api/metrics`, on the machine only (it answers 404 through the public edge):

```
fly ssh console -a studbook-luann -C "wget -qO- http://127.0.0.1:8080/api/metrics"
```

- accounts: total, verified, with a wallet, active today / 7 days / 30 days;
- retention D1 / D7 / D30, rolling: of the accounts opened at least N days ago, the share that played on day N or later;
- human stables, how many cannot pay one entry fee, total guineas;
- the currency since the books were opened: what the house created and destroyed for players, the market's net, and **sinks ÷ sources**;
- mint intents by state.

To measure retention, the days an account played are kept with it (`user.days`, the last 120), written once per account per day.

## 4. Mint state survives a restart

What was done with a mint intent (wallet bound, token id, receipt) lived only in memory: a restart forgot every token id and handed the same simulated ids out again. It is now kept in `mints.json`, the simulated counter resumes after the highest id given, and every horse's intent exists from start-up instead of from its room's next turn.

## Tests

- `tests/books.test.mjs` (33 checks): no balance moves outside the books (engine and server sources are read); a played game of 60 meetings adds up at every meeting; old stables; a forged balance is found; the statement; the metrics on the machine and their absence outside; mint state and the id counter across a real restart.
- `tests/browser/statement.spec.mjs`: the statement on the Ledger screen, and on a phone.

## Known limits

- **Retention and the currency ratio start now.** Activity was not recorded before, and books open at each stable's first movement: the numbers need days to mean something.
- The books are totals by kind and season, kept in the room's file. They are not the transaction-by-transaction, double-entry ledger of `server/domain/ledger.mjs`, which needs a database the project does not have yet. That one is required before any real-value currency.
- The old ten-line `state.ledger` list is unchanged and still shown where it was.

## Rollback

Deploy the previous revision. `stable.books`, `user.days` and `mints.json` are ignored by the old code.
