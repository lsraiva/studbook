# Release 0.65.0 — inherited looks

State: **deployed** 2026-11-29 to `studbook-luann` (gru), revision `35ba8ea260f86ff975fe9762df898cdd25822b2a`. Pre-deploy backup `20261129T132537Z` (SHA256 `ff914ca6…9695`, matched on the machine), restore tested: 20 accounts, 628 horses, 0 problems. Probe of that copy with the new code: 19 rooms, 8,993 horses including the departed, 0 looks changed, 91 foals bred in the probe all inherited.

Until now a horse's coat and markings were a hash of its id: a foal did not take after its parents, and the look could not be derived from what the token stores. From this release **the look is genetic**, and it is the foundation of the official picture of the NFT.

## The rule

Four look loci, two alleles each (0..3), separate from the performance genome and with no effect on racing:

| Locus | What it decides | How it shows |
|---|---|---|
| `coatA` | base colour | dominance, the higher allele: chestnut < bay < black < grey |
| `coatB` | dilution | recessive, both alleles 2 or more: palomino, buckskin, roan, cremello |
| `blaze` | face marking | dominance: plain < star < stripe < blaze |
| `socks` | white socks | additive: the alleles add up, four at most |

The side of the mane is the parity of the eight alleles. A foal takes one allele from its sire and one from its dam at each locus. So two plain chestnuts can only have a plain chestnut, two bays that carry chestnut have a chestnut foal one time in four, and a hidden dilution can surface generations later.

## Nothing that exists changed

- A horse born before 0.65 **stores no genes**. Its genes are derived, always the same way, from the look its id always gave it (`legacyLook`). No data was migrated and no horse changed its coat.
- The foal's draw is seeded from the room's random stream without advancing it, so every other outcome of a season is what it would have been.
- Probe on the restored production data (backup `20261128T185615Z`, 14 rooms, 5,431 horses including the departed): **0 looks changed**; 138 foals bred in the probe all inherited; no view carried a gene.

## What changed

- `assets/phenotype.js`: `expressLook`, `legacyLook`, `lookGenesOf`, `inheritLook`, `packLook`/`unpackLook`, `lookCode`, `setLooks`; `appearanceFor` reads genes, then the page's table, then the old rule.
- `assets/engine.js`: foals get `horse.look`; the view gets `looks` (id → what shows, four digits; never the genes); departed horses keep their look.
- `server/index.mjs`: mint intents carry `look` (16 bits); lots in the world market carry the look that shows.
- `assets/token.js`, `contracts/HorsePacked.sol`: the core word gains `look` at bits 160..175 (176 bits in all). Older words read the same, with look 0. `packWithLook` and `look()` added; `pack` is unchanged.
- `assets/ui.js`: registers the view's looks before drawing.

## Tests

- `tests/look.test.mjs` (23 checks): 20,000 ids keep their look; dominance, dilution, socks; Mendel ratios; in a played game every foal's alleles trace to its sire and dam; the view carries what shows and never a gene.
- `tests/token.test.mjs`: the old vector packs to the same word; a look vector both languages must agree on.
- `tests/browser/look.spec.mjs`: the yard paints each foal in the look it inherited.
- Contracts compile with solc 0.8.24 (`npm run contracts`).

## Not verified

- The Foundry test `contracts/HorsePacked.t.sol` was updated but not run (no Foundry here). The JS vector it mirrors passes.
- Nothing in the game yet *tells* the player that a foal takes after a parent; the inheritance is visible only by looking. That belongs to the official card work.
- Pedigree charts of old horses will show foals that do not match their parents: they were born under the old rule.

## Rollback

Deploy the previous revision. Foals born meanwhile keep a `look` field the old code ignores, and would be painted by their id again.
