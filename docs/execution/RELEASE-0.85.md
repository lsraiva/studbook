# Release 0.85.0 — the race's result free of the reins, the traits named, and a phone that is easier to use

State: **not deployed** (branch `feat/qa11-race-mobile-20261203`).

From QA round 11 (made on 0.80.0) and two requests of the owner. Page only: no rule changes, the server's rules are untouched.

## The race: nothing sits on the result

- When a ridden race ended, the reins (the five orders and the breath gauge) stayed on the screen, on top of the result. On a phone they covered the button that closes it.
- When the race is over the reins and the side buttons leave. The result takes the space, and its closing button stays in reach at the foot of the card.
- "Montar de novo", in an exhibition, brings the reins back.

## A horse's six traits, named and numbered

- The six bars had no visible name or number: only a tooltip said which was which. Each now shows its name and its figure (Velocidade, Resistência, Arranque, Recuperação, Temperamento, Solidez), wherever the bars appear: the stable, the horse's sheet, the markets, a foal.
- **What kind of horse it is**, from its own figures: "velocista" when speed and kick stand well above stamina and recovery, "fundista" the other way, "equilibrado" otherwise.
- **In the field**, before the off, the player's own runner shows its kind and its six figures. A rival's stay his own, as before.
- **While waiting for an official race**, the screen was a clock on black. It now shows the horse about to be ridden, with its kind and its bars.
- **In the League**, under the button that enters a horse, its kind and its six figures.

## The phone

- **The screens are a bar at the foot of the page:** Estábulo, Corridas, Criação and Mercado de garanhões under the thumb, and "Mais" for the others (Programa, Mercado de cavalos, Loja, Ranking, Liga, Haras, Carteira, and the sound switch). Eleven tabs in a strip that scrolled sideways hid most of the game.
- **The header is one line:** the name, the balance and whether the game is online.
- On the screens that are not the stable, the next step is its sentence and its button, without the room's line and the luck chip.
- The page leaves room for the bar, so its last block is not under it.

On a wide screen nothing changes: every tab is on the strip and there is no "Mais".

## Not in this release

From round 11: filters and search in the markets, account and profile, a guided tutorial. The horse's kind is not shown during the race itself, only before it. Suitability of a horse to a League course is not shown: the League's seven courses are rated on the server, and the page does not have that figure for a horse that has no certificate.

## Safety for the data in production

Page only, with one addition to what the server tells a player about her own runners (their traits, which she already saw in her stable). No balance, horse, genome or pedigree is changed.

## Tests

- `tests/browser/phone-nav.spec.mjs` (new): the bar at the foot, four screens and "Mais", the sheet and what is in it, the mark on "Mais", a press outside, the one-line header, no sideways scroll, the last block clear of the bar; the wide screen unchanged; the traits named and numbered, the number equal to the meter's, the runner's kind in the field and a rival's figures absent.
- `tests/browser/ride.spec.mjs`: at the finish the reins and the side buttons are gone and come back with "Montar de novo"; on a phone the result's button is whole and on top.
- `tests/browser/album.spec.mjs`: on a phone the ranking is reached through "Mais".
