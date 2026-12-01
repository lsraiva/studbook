# Release 0.77.0 — the camera stays with your horse, and you choose which one to ride

State: **deployed** 2026-12-01 to `studbook-luann` (gru), revision `a1f6bdc7a7c257dc4cf6403d8409f3daff873dc6`. Pre-deploy backup `20261201T202419Z` (SHA256 `02513d9e…d436`, matched on the machine), restore tested: 24 accounts, 812 horses, 0 problems. After the deploy the world is as it was before it (20,000 minted, 0 emitted, 1,672 burned, audit true) and the race modules served carry the new camera and the chooser. Not yet played by a person in production.

Two things the owner asked for on 2026-12-01, both in the race screen. No rule of the game changes: the race that is run, its result and what it pays are exactly as before.

## The camera

- Until now the camera followed the leader, whoever he was. A player riding a horse in sixth place watched somebody else's race and gave orders to a horse that was off the screen.
- **Now the camera stays with the horse the player rides.** It frames that horse, what is just ahead of it and what is just behind, and the leader too while he is near enough to fit. In the side view the ridden horse is never out of the picture; in the plan view it weighs three parts in four of where the camera looks.
- A player who only watches a race with a runner of her own in it sees her best-placed runner followed. With no runner of her own, the camera follows the leaders as before.
- The order board, the distance to go and the commentary still speak of the leader: the race is still the race.

## Choosing which horse to ride

- A stable may enter up to three runners in a meeting, and until now the screen simply took the first of them.
- **With more than one runner of her own, the player now chooses which to ride**: a row "Montar" in the reins panel, one button a horse. The camera, the stamina gauge and the heading follow the choice.
- The choice is free **until the first order is given**. That order settles the ride: the other buttons stay to show which horse it is, and no longer answer. The player's other runners run to the stable's tactics, as they always have.
- The server already took the horse named with the first order and held the rider to it, so nothing changes there: one player rides one horse a race, and cannot ride a horse that is not hers.
- It works the same in an official race of the room, in the offline game and in the exhibition. A league meeting has one horse a stable, so there is nothing to choose there.

## What changed

- `assets/race/scene.js`: `focusOf` (the runner the camera stays with), `chooseRide`, `lockRide`, the chooser in the reins panel; `send(inputs, key)` now names the horse.
- `assets/race/side-scene.js`: the side camera frames the focus instead of the leader.
- `assets/ui.js`: the four places that start a ridden race pass the chosen horse on.
- `assets/styles.css`: the chooser.

## Tests

- `tests/browser/ride-choice.spec.mjs` (new): with two runners entered the player picks the second, changes her mind and picks again, gives an order, and the orders are answered for that horse and no other; after the order the choice is closed; through the race the ridden horse is inside the picture at every sample; with one runner there is no chooser; and the camera is asked directly at the start, the middle and the end of a race, for a horse that leads and for one that is last.
- The existing ride and official-race specs pass unchanged.
