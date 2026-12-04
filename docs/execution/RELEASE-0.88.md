# Release 0.88.0 — the page no longer blinks while a race is awaited

State: **deployed** 2026-12-04 to the app `studbook` (gru), revision `5873f04` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261204T021310Z` (SHA256 `caa1f850…0f36`, matched on the machine), restore tested: 37 accounts, 1,234 horses, 0 problems; the 0.88 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. The world's audit is true. The fix was not watched on a real screen in production after the deploy; the owner was asked to confirm it.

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

- `tests/browser/no-flicker.spec.mjs` (new): while waiting with a League meeting near, the panel is never drawn again with nothing changed but its clocks (what is shown, clocks apart, is compared before and after each redraw), nothing else is rebuilt and no animation starts; in the room, with causal odds pending, nothing but the field is swapped, and the odds do arrive.

The first two versions of that test were wrong and failed CI on one run of two each: they counted redraws, and near the off the panel really changes more than once in the window (entries close, then the meeting goes to the post). The test that went in compares content; with the fix undone it fails with "drawn 3 times, 3 of them with nothing changed".
