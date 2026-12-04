# Release 0.91.0 — first steps in the League

State: **deployed** 2026-12-04 to the app `studbook` (gru), revision `18c83e6` (see `/api/health` on the machine for the full hash), after CI passed on both runs. Pre-deploy backup `20261204T184029Z` (SHA256 `c78d0288…d0d4`, matched on the machine), restore tested: 39 accounts, 1,311 horses, 0 problems; the 0.91 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the world's audit is true and the page serves the panel. The guide was not walked through with a real account in production when this was written.

From QA round 11 (a guided tutorial), chosen by the owner on 2026-12-04 as the next thing. The room has had its "next step" since the beginning; the League, the haras and the players' races had no guide at all, and a new player had to find the order of things alone.

## What a player sees

A panel, "Primeiros passos na Liga", on the yard (where a new player lands) and on the League's screen, for accounts on a server with the League. Six steps, with a count ("2 de 6"):

1. Receive the test $STUD.
2. Register a horse at a haras.
3. Enter the horse in a meeting.
4. Ride the race live.
5. Make or join a race of players.
6. Look at the statement in the wallet.

Only the current step says why it matters and what it costs, and has a button. The button takes the player to the screen and the place where the step is done, scrolls to it and outlines it for a moment. If the place is not there yet (the horse still on its way to the League, no meeting open for its class), the step says so instead of pointing at nothing.

A step is done when the world says so: nothing is ticked by hand, except the wallet, which is done by going there. The player may put the guide away ("Dispensar") and bring it back from the League's screen ("Mostrar os primeiros passos"). With every step done it says what comes after (a haras of one's own, leasing, the certificate) and can be closed.

## What it does not do

It pays nothing, gives nothing and changes nothing in the world: there is no reward for finishing, so there is nothing to farm with new accounts. No urgency, no countdown. The server does not know about it.

## How it is kept

On the device, per account (`studbook:guide:<account>` in local storage): which steps were done and whether it was put away. A step once done stays done there, since the world keeps only the last few players' races. On another device the steps the world still shows are done again by themselves; the others are shown again.

## Files

`assets/ui.js` (`guideSteps`, `renderGuide`, `guideGo`; drawn with the world and only when what it says changed, so it does not blink), `index.html` (the panel and the button to bring it back), `assets/styles.css`.

## Tests

`tests/browser/guide.spec.mjs` (new): a new account sees the six steps with one current; its button goes to the place on the League's screen, in view and outlined; receiving the tokens and registering a horse move the count and the current step; nothing is redrawn while nothing changes; put away and brought back, across a reload; not on other screens; and the phone width.
