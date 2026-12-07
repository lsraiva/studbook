# Release 0.92.0 — the rest of QA round 10

State: **deployed** 2026-12-07 to the app `studbook` (gru), revision `e919d95` (see `/api/health` on the machine for the full hash), after CI passed on both runs. Pre-deploy backup `20261207T113144Z` (SHA256 `ed55e8b5…6a9c`, matched on the machine), restore tested: 43 accounts, 1,483 horses, 0 problems; the 0.92 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the world's audit is true and the page serves the switch and the new recap. None of the four was watched with a real account in production when this was written.

Four of the five items left open in 0.87. Nothing on the server changes and no data in production is touched: everything here is in the page.

## R10-33 — the recap said "Nenhum cavalo seu correu" to a player whose horse had just won in the League

Cause: the "Enquanto você esteve fora" recap compared only the stable's own records. A horse at the League is out of the stable's meetings, so its races and its $STUD were invisible to the recap.

Now the snapshot of what the player last saw also keeps, where there is a League, the balance in $STUD, the prizes received and the starts of each registered horse. The recap has a line "Na Liga Oficial: N corridas", with the horses that ran, the prizes and the change of balance in $STUD. A race in the League is reason enough for a recap even if the stable's own clock did not move. "Nenhum cavalo seu correu" is said only when nobody ran anywhere. The recap waits for the League's data before it is worked out.

Not told: places and wins in the League one by one (the page is not sent them per horse); the prizes are.

## R10-34 — "61 min fora, 2 reuniões"

Not a wrong count: an online stable stops its clock 15 minutes after its owner asks for nothing, and starts again when she is back (`ROOM_IDLE_MS`). The recap now says so when the stable is online and the absence was half an hour or more, and adds that the League does not stop.

## R10-39 — why a button is disabled, only in a tooltip

On a touch screen, tapping a disabled button that has a reason now shows the reason as a message. (A disabled button lets the tap through, and the page answers it.) With a mouse the tooltip is as before. The shop's "use" buttons had their reason since 0.87.

**Not done:** by keyboard alone. A disabled button cannot take focus; making it focusable means changing how every one of the fifty-odd buttons is disabled (`aria-disabled` instead of `disabled`), and that touches every action in the game. A screen reader does read the reason, since it is the button's description.

## R10-40 — digit shortcuts that cannot be switched off

A switch in the header, "atalhos 1–9: ligados / desligados", kept on the device. Off, the digits do nothing and the tabs no longer announce a shortcut (`aria-keyshortcuts`). Hidden on phones and touch screens, which have no keyboard to switch off (WCAG 2.1.4).

## Still open from round 10

R10-31 (which part of each payment was burned, line by line): with the ledger, plan phase 3.

## Tests

- `tests/recap.test.mjs`: seven new cases for the League in the recap.
- `tests/browser/qa10-rest.spec.mjs` (new): the switch for the shortcuts, on, off and across a reload; a tap on a disabled button on a touch screen shows its reason; the recap with the League's line, with only the League, with the note about the clock, and with nobody having run.
