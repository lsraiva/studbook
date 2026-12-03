# Release 0.86.0 — the markets searched and filtered, the account in one place, the League explained

State: **deployed** 2026-12-03 to the app `studbook` (gru), revision `8365349` (see `/api/health` on the machine for the full hash). Pre-deploy backup `20261203T202335Z` (SHA256 `fd295f0c…7d9a`, matched on the machine), restore tested: 36 accounts, 1,199 horses, 0 problems; the 0.86 server started on the restored copy and left horses, balances, `world.json` and `users.json` identical. After the deploy the page serves the markets' filter bars and the account block, `/api/password` answers 401 without a session, and the world's audit is true. The new screens were not played on production after the deploy.

The rest of QA round 11 that could be done without outside services.

## The markets

- The stallion catalogue (ninety lots in the report) and the horse market had no way to look for a lot. Each now has a bar: **search** by the horse's or the seller's name, **bloodline**, **what the balance can pay**, and an **order** (as listed, cheapest, dearest, best value). The horse market also filters by sex.
- The bar says how many lots are shown of how many, and "limpar" brings them all back. A search that finds nothing says so.
- What is typed stays in the field while the page redraws.

Not done: a price history or a chart. The game does not keep past prices of a lot.

## The account

Online, the ledger has a block "Sua conta": the e-mail and whether it is confirmed, the stable's name, the password and the way out.

- **The password can be changed while signed in** (new: `POST /api/password`). The current one is asked for; a wrong one is refused and counted against the same lock as a wrong sign-in; the new one has at least eight characters. Changing it ends every other session of the account and keeps the one that changed it.
- **The stable's name** is edited here as well as at the table.
- **The e-mail cannot be changed yet.** It needs a code sent to the new address, and the game does not send real mail; the block says so. This waits for phase 3 of the plan (an e-mail provider, which is a purchase the owner has to approve).

Not done, from the report's list: avatar, language switch, a public profile, statistics. The game is written in one language today.

## The League explained

The glossary at the foot of the page covered the everyday game only. It now explains the League's words: Liga Oficial, $STUD (a test token with no value), registry, haras and stall, class, a career in the League, lease, certificate, the month's prize, and the six traits.

Not done: a guided tutorial.

## Safety for the data in production

One new endpoint, which changes only the password of the account that asks, with its current password. No balance, horse, genome or pedigree is touched. Passwords are stored as before (scrypt, a salt per account).

## Tests

- `tests/server.test.mjs`: nobody changes a password without being signed in; the wrong current one, a short one and the same one are refused and change nothing; changing it ends the other sessions and keeps this one; the old one stops signing in; no password is on disk.
- `tests/browser/markets-account.spec.mjs` (new): the catalogue filtered by bloodline, searched, emptied by a search and cleared; the horse market by sex; the glossary; the bar on a phone; the account block renaming the stable and changing the password, with its refusals on the page in Portuguese; absent offline.
