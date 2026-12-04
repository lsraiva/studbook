# Release 0.88.0 — the page no longer blinks while a race is awaited

State: **not deployed** (branch `fix/flicker-20261204`).

Reported by the owner: while waiting for a race the game blinked, as if it were reloading every few seconds. It was. The page asks the server every few seconds, which it should, and it built whole screens again for each answer, which it should not. Measured before changing anything, by counting what was added to and removed from the page:

## Two causes

**The League's panel, every five seconds.** With a meeting less than ninety seconds away the page asks every five seconds. The panel was compared as text with what was already drawn, and the text included the countdown ("largada em 8s"), so it was never the same: the whole panel was thrown away and built again each time, 180 nodes in 16 seconds on any screen. The countdown has a ticker of its own; the panel is now compared without the figures of its clocks, and is rebuilt only when something else changed.

**Every screen, once a second, in the room.** The odds of a causal race are worked out in instalments, and the page asks for the state again every 0.9 seconds until they are whole. Each answer redrew the whole game: the album, the standings, the markets, the next step, the achievements. A state that changes nothing now draws nothing, and one that only sharpens the odds redraws only the field.

## And the fade

Cards (`.lot`, `.going`, `.advice`) faded in every time they were built, which is what made a redraw look like a blink. They now rise only when a screen is arrived at.

## After

Counted again, the same way: with a horse entered in a League meeting that is near, nothing is rebuilt on any of five screens over sixteen seconds, and the countdown keeps moving. In the room, while the odds are worked out, only the field is swapped.

## Safety for the data in production

Page only. The server is unchanged; the page asks it as often as before.

## Tests

- `tests/browser/no-flicker.spec.mjs` (new): counts the nodes added and removed and the animations started while waiting: none on the League's screens with the clock running; in the room, with causal odds pending, nothing but the field, and the odds do arrive.
