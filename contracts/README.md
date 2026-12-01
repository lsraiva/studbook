# Contracts

One job per contract. They are written against the flow in `docs/NFT-FLOW.md` and the
layout in `assets/token.js`. **Unaudited — do not deploy with real value before an audit.**

| File | What it is |
|---|---|
| `HorsePacked.sol` | the 176-bit core word: genome 48 · lineage 8 · sex 8 · bornSeason 16 · sireId 32 · damId 32 · rulesVersion 16 · look 16 |
| `HorseNFT.sol` | ERC-721 + EIP-2981. Server-only `mint` behind a nullifier and a monotonic nonce; `burn` keeps `coreOf` and `creatorOf` |
| `CoveringToken.sol` | ERC-1155, one series per stallion per season (`id = sireId << 8 | vintage`), five a season, burned when used |
| `StudToken.sol` | ERC-20 + permit, `$STUD`. One billion minted once to the seven parts of the distribution; no mint function. Burns are counted in `totalBurned` |
| `RewardsVault.sol` | holds the 30% for play. The server pays a month's prize out of it, at most the smaller of the schedule's cap (45/75/75/60/45 million a year) and what was burned since the last payout |
| `HarasNFT.sol` | ERC-721, one per haras. Tiers with fixed supply (500 small / 150 medium / 30 large) and stalls (6 / 12 / 24); minted by the server; at the mint a wallet holds at most three, one large |
| `HorseMarket.sol` | escrow listings for horses and coverings, seasonal decay with a floor, 5% rake, 2% royalty, settlement by server voucher |

## Stage 3 (testnet) status

`StudToken`, `RewardsVault` and `HarasNFT` were written for stage 3 of `docs/MONETIZATION-PLAN.md`
and have **not been deployed anywhere**. Deploying to Polygon Amoy is done from a wallet the owner
creates and keeps; its key never goes into this repository or through an assistant.

```solidity
// the token needs the vault's address and the vault the token's: compute the token's address first
RewardsVault vault = new RewardsVault(IERC20(tokenAddressToBe), server, start);
VestingWallet team    = new VestingWallet(teamBeneficiary, start + 365 days, 36 * 30 days); // 12 months locked, 36 of release
VestingWallet reserve = new VestingWallet(treasury, start + 730 days, 0);                   // locked 24 months
StudToken token = new StudToken(address(vault), treasury, address(team), address(reserve), sale, liquidity, community);
HarasNFT haras  = new HarasNFT(server);
```

Not built yet: the custody contract for deposits and withdrawals between a wallet and the game's
ledger (it is what will burn on-chain what the game burns), the primary sale, and the metadata
documents behind `tokenURI`.

## Tests

```bash
git clone --depth 1 --branch v1.9.4 https://github.com/foundry-rs/forge-std lib/forge-std
forge test -vv
```

CI runs them in the `contracts` job (Foundry). `Stage3.t.sol` covers the distribution, the burn
count, the team's and the reserve's locks, the vault's limits (burn, cap, once a month, five
years, a fuzz on the payout) and the haras's tiers, supply and wallet limits.

## Deploy order

```solidity
HorseNFT    nft        = new HorseNFT(server);
CoveringToken cover    = new CoveringToken(server);
HorseMarket market     = new HorseMarket(nft, cover, treasury, server);

nft.setApprovalForAll(address(market), true);   // from the seller, per wallet
```

`server` is the game's signing key. It must be a hot key with a low balance: it signs mints,
burns and settlement vouchers, and it cannot move anyone's horse without a voucher from the buyer's
own purchase flow.

## The vector both languages share

```
genome 0x3F0F0FF00FF · lineage 3 · sex 1 · bornSeason 7 · sireId 12 · damId 34 · rulesVersion 2
core   0x2000000220000000c0007010303f0f0ff00ff
```

`tests/token.test.mjs` asserts the JavaScript packer produces exactly this word; `contracts/
HorsePacked.t.sol` asserts the Solidity library does too. Change one side and both suites fail.

## Compile

```bash
npm i --no-save solc@0.8.24 @openzeppelin/contracts@5.0.2
node tools/compile-contracts.mjs
```

Sizes at 0.8.24, optimizer 200 runs: HorseNFT 6.4 KB · CoveringToken 5.3 KB · HorseMarket 5.3 KB —
all well under the 24 KB limit.

## Known limits

- `setBaseURI` on `HorseNFT` and `HarasNFT` is the server's: whoever holds that key can repoint
  the metadata. Fine on a testnet; for mainnet it should move to a multisig or be frozen.
- `RewardsVault` trusts the server to choose who is paid; it only bounds how much. A "month" is
  30 days, so its calendar drifts from the league's UTC months by a few days a year.
- `HarasNFT` limits a wallet at the mint only; transfers are free so that a market can escrow.
- The treasury, sale, liquidity and community parts go to plain addresses: the multisig, its
  delay and the liquidity lock are deployment choices not made here.

- GNS is off-chain, so the market settles by voucher; a fully on-chain currency would need an ERC-20
  and a different escrow.
- No upgradeability, deliberately.
- `listHorse` has no season argument in the simple overload; use `listHorseAt` when the decay clock
  matters.
