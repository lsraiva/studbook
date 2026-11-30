# Release 0.74.0 — certificates at the haras

State: **deployed** 2026-11-30 to `studbook-luann` (gru), revision `357ffc5c99b86b20bb01b06cd29c956a16864607`. Pre-deploy backup `20261130T201334Z` (SHA256 `7a429d6b…46e0`, matched on the machine), restore tested: 24 accounts, 807 horses, 0 problems; the restored `world.json` loaded with the new rules, every haras had a certificate fee and its audit passed. After the deploy the world is as it was before it (20,000 minted, 0 emitted, 1,612 burned, 10 horses registered, audit true); `/api/world/certify` asks for a sign-in. Not yet used by a person in production.

Sixth release of stage 2 of `docs/MONETIZATION-PLAN.md`: the third thing a haras sells, after the stall (0.69) and breeding care (0.71). Part of the world (`STUDBOOK_WORLD=test`), in the test token.

## The rules

- **Each haras has a fee for a certificate.** The owner sets it between 20 and 100 $STUD; a haras starts at 50; the house charges the top, 100. A haras saved before this release charges the default without its file being touched.
- **A player pays it for a registered horse of racing age in a paid stall**, to the haras the horse is stabled in. It is split as a rent is: 70% to the owner, 15% to the treasury, 10% burned, 5% to the prize pool.
- **The certificate is a dated sheet** read by the server from the horse as it is that day: its rating, its class, its age and the three courses it is best over, signed with the haras's name.
- **It is kept in the registry for good**, also after the horse leaves its stall, and a newer certificate replaces it.
- **Who reads it:** its owner, and anybody shown the horse on the lease market, where an uncertified horse says "sem certificado". So a certificate is what lets a rider choose a horse for more than its class.
- **It changes nothing in the horse.** No gene, rating or result is touched by it.

## Yearling preparation is not in this release

The plan also lists yearling preparation as a haras service. In the room it is a paid boost to one of a young horse's traits, bought in guineas. Selling that same boost for the token would make a horse's genetics something bought with a currency meant to have value, which is a decision for the owner, not a default. It is left out until that is decided; the alternatives are in the hand-off note.

## What changed

- `server/world.mjs`: `CERT_BAND`, `certOf`, `setCert`, `certify`, `certificateOf`; the certificate in the view of a registered horse and the fee in the view of a haras. New fields are optional, so the `world.json` in production loads as it is.
- `server/lease.mjs`: the certificate in what the market tells of a horse.
- `server/index.mjs`: `POST /api/world/haras/cert` and `POST /api/world/certify`, which builds the sheet from the horse in its owner's yard.
- `assets/ui.js`, `assets/styles.css`, `assets/i18n.js`: on the league panel, the fee on each haras card, the owner's field for it and what it earned, the button and the tag on a registered horse, the list of certificates, and the certificate line on the lease market.

## Tests

- `tests/world.test.mjs`: the fee and its band, the split and the books, the sheet in the registry, a newer one replacing it, every refusal, a world saved before certificates, a certificate outliving the stall; and against the real server a horse is certified and the sheet states its rating, class and three best courses in order.
- `tests/lease.test.mjs`: a certified horse shows its certificate on the market, an uncertified one none.
- `tests/browser/world.spec.mjs`: a tenant certifies her horse from the panel; the owner sees what it earned her.

## Not in this release

- Yearling preparation (see above) and trophies.
- Still a test token: nothing here has value, and mainnet or real money still need the audit and a new authorisation.
