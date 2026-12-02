# Release 0.78.0 — a registered horse's career is counted in League starts

State: **deployed** 2026-12-02 to `studbook-luann` (gru), revision `22073753f5017589383d51a42ca71e6b99f4550f`. Pre-deploy backup `20261202T055200Z` (SHA256 `23fa96fb…118e`, matched on the machine), restore tested: 26 accounts, 880 horses, 0 problems. The backup held four registered horses with a paid stall: three of racing age with starts left (47, 54 and 2) and one retired at twenty. After the deploy exactly three horses are away at the League in the rooms on disk, the retired one is at home, and the world is as it was (25,000 minted, 0 emitted, 1,802 burned, audit true). Not yet played by a person in production.

First release of phase 1 of `docs/PLANO-DO-APP.md`: the League that works. It fixes the mismatch the economy study found between the two floors of the game.

## The problem

A season of a room lasts about eight minutes; the League runs on real time. A registered horse went on ageing on the room's fast clock: its whole racing life was about 72 minutes of play, which is two League meetings at most. In production, six registered horses of one account left the yard in three hours, three of them with a stall paid for six more days.

## The rule

- **A registered horse of racing age, with a paid stall, is away at the League.** Away, it is out of its room's time: it does not age with the seasons, does not run in the room's meetings, is not covered, does not make coverings, is not sold or consigned, costs no keep in guineas, and is never taken for a debt. In the yard it is marked "na Liga" and its buttons say why they are off.
- **Its career is counted in League starts: one year for every six.** It runs while its League age is within the limit its sex has in the game (10 for a stallion, 12 for a mare). A two-year-old colt has 54 starts in front of him; a horse registered at its limit has six.
- **The owner may bring it home and send it back** from the League panel. At home it lives in the room's time again, and it is at home that a mare is covered. The stall stays as it was paid.
- **A stall that lapses brings the horse home.** So does the end of its career. Coming home, the years it ran in the League are written to its age, once, and it is retired if they take it past its limit.
- A horse entered in a meeting stays until the meeting is run. A room at the post is left alone until its race is over.
- **Entering a meeting** needs the horse at the League with starts left.

Nothing about a horse's genes, rating or results changes, and no token moves: this release changes where a horse is and how its age is counted.

## Breeding care (0.71) after this release

A mare at the League is not covered. To use the care bought for her, her owner brings her home, covers her, and sends her back; her foal is born registered as before. The seven mares with care paid in production keep it. Breeding at the League itself is left for later (phase 1 of the plan says why).

## Safety for the data in production

- **A horse that is not registered behaves exactly as before.** Proven on the data restored from production: 23 rooms, 812 horses, three seasons run with the old engine and with the new one, and every room's state is identical, byte for byte.
- New fields are optional (`horse.away`, `stall.home`, `registry[...].yearsHome`): rooms and the world on disk load as they are.
- On the first tick after the deploy, each registered horse with a paid stall is sent to the League. That is the only change to existing data, and it is the purpose of the release.

## What changed

- `assets/engine.js`: `leagueAway` (server only), and a horse marked `away` skipped by ageing, keep, entries, coverings, sales and forced sales; `away` in a horse's view.
- `server/league.mjs`: `STARTS_PER_YEAR`, `yearsRun`, `leagueAge`, `startsLeft`; `enter` refuses a horse at home or with its career run.
- `server/world.mjs`: `setHome`, `yearsHome`.
- `server/index.mjs`: `syncLeagueHorses` puts every registered horse where the world says it is, on each tick and after each change; `POST /api/world/league/home|away`; each horse's career in the world's payload.
- `assets/ui.js`, `assets/styles.css`, `assets/i18n.js`: where each horse is and its starts left on the League panel, the two buttons, the yard's buttons and their reasons.

## Tests

- `tests/career.test.mjs` (new, in `npm test`): the arithmetic of a career; in the engine, a horse away does not age over three seasons while one at home does, costs no keep, cannot be entered, covered, sold, consigned or retired, and comes home with its years; the world's rules; and against the real server, with a room turning a meeting a second, a registered horse is the same age two seasons later, comes home and goes back.
- `tests/world.test.mjs`: the breeding-care flow with the mare brought home.
- `tests/browser/world.spec.mjs`: the panel and the yard.
