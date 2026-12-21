# OBLUM

On a public chain, every trade is tied to the wallet that made it. OBLUM is for people who hold USDG, ether or stock tokens on Robinhood Chain and do not want each trade to list their holdings. A deposit becomes a note that only the owner's keys can spend. The browser proves that it owns one of the notes without saying which, and a shared contract makes the swap and returns the result as a new note.

Trade stock tokens on Robinhood Chain from a private balance. Notes only your keys can spend, traded through one shared contract.

## Read this before anything else

This repository is the working code behind https://oblum.xyz.

- **What runs today:** key creation and encrypted backup in the browser, the proof check on `/verify` (a real proof checked by the verifier code through a call to Robinhood Chain), prices and pool data read from the chain, and every page. The contracts are live on Robinhood Chain since 21 December 2026 and their source is verified on Blockscout. The whole app has been run end to end on a local fork of the chain.
- **What is not open yet:** deposits and trades. They open when the publisher, the program that approves deposits, is running; until then the site refuses both and says why (`PUBLISHER_LIVE` in `src/config/contracts.ts`). The team has made no deposit, trade or withdrawal on Robinhood Chain. The contracts have no such switch: a deposit made by calling them directly waits for the check and can be taken back by its exit address. Withdrawals and ragequit are never closed by the site.
- **What stays public, always:** who deposited, who was paid, who sent each transaction, every amount and every time. Without a relayer your own wallet sends the trade, so it is visible; the relayer program is here, but nobody runs one yet. With few users, amounts and times can be enough to connect a deposit to a withdrawal.
- **How money is checked on the way in:** the publisher looks at who paid for a deposit, and for a one-time address at everyone who sent tokens to it, against a list of blocked addresses. A list can miss somebody. The result of a trade needs no second check, because the contract refuses a fill more than 3% away from the Chainlink price and uses only one named Uniswap pool per asset.
- **How funds can be lost:** a bug in the contracts or the proofs, losing both the browser data and the backup, or an issuer freezing or burning a stock token. Deposit limits start small for this reason.
- **Planned, not built:** more stock tokens, a second operator for the private set, a fuller viewing key, and a fee discount for $OBLUM holders.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/` | Interface: the home page drawings, the app, the proof check, the wallet dialog. |
| `src/config/` | `brand.ts` (name, ticker, token address, links), `assets.ts` (tokens, feeds, limits), `contracts.ts` (addresses, and whether deposits are open). |
| `src/lib/zk/`, `src/workers/` | Notes, recovery, trees and proofs. All of it runs in the browser. |
| `src/lib/` | Orders, the RPC relay, event scan, rate limits, and the tests. |
| `contracts/` | Solidity sources (`src/`), third-party sources (`vendor/`) and Foundry tests (`test/`). |
| `keeper/` | Two programs an operator runs: the publisher that adds checked deposits, and the relayer. |
| `e2e/` | The browser run against a local fork. |
| `scripts/` | `verify-deployment`, the unsigned deploy plan, the explorer kit, the contract artifact builder, brand images. |
| `public/` | Images, token and wallet logos, and the proving files. |

## Run the tests

Node.js 20 or newer.

```
npm install
npm run typecheck
npm test
```

Contracts use [Foundry](https://book.getfoundry.sh/):

```
cd contracts
bash setup.sh
forge test --no-match-contract Fork
```

The contract tests make real proofs with Node.js, so run `npm install` first. The fork tests need an RPC: `RH_FORK_URL=<Robinhood Chain RPC> forge test --match-contract Fork` (they are skipped without it). The browser run is described at the top of `e2e/run.mts`.

### What was checked for this snapshot

2026-12-21 (UTC), Node.js 25.8.2, forge 1.5.1, solc 0.8.28:

- `npm run typecheck` and `npm run lint` exit 0; `npm test` 69 pass / 0 fail (one of them compares ABIs with the compiled contracts and is skipped until `forge build` has run); `npm run build` completes.
- `forge test` 61 passed: 43 unit and fuzz tests for the vault and swaps, 17 attempts to cheat (old prices, forced matching, copied deposits, outside money pushed in through a swap, unpaid relay fees), 1 invariant suite. All proofs in them are real.
- Fork suite: 4 passed against the real tokens, Chainlink feeds and Uniswap pools.
- Browser run on a local fork, with deposits open there: 48 checks passed, from the fifteen deploy transactions to deposits, the publisher, trades, a trade refused because the price on the screen was old, a matched pair, withdrawals, restore and ragequit. It also reads every request the browser makes and fails if one connects two of a visitor's notes, or a note with the wallet.
- `npm run verify-deployment` passed all 44 checks against the contracts on Robinhood Chain.
- The built site against Robinhood Chain, in a browser with a test wallet: deposit, one-time address and trade are refused with the reason, no request reaches the wallet, and a proof made in the browser is accepted by the deployed verifier and refused after one number is changed.

Not run: a deposit, trade or withdrawal on Robinhood Chain itself. No relayer or publisher is running.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7320. It works with no configuration: prices and the proof check use public RPC endpoints. `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (32 hex characters) turns on the WalletConnect row, which otherwise says it is not configured.

## Contracts

Robinhood Chain (4663), first deploy transaction in block 143299556, source verified on Blockscout.

| Contract | What it does | Address |
|---|---|---|
| `OblumVault` | The way in and out, limits, the private set | [`0x663B94Ea661244eB05652D1446e08B1C91325fBA`](https://robinhoodchain.blockscout.com/address/0x663B94Ea661244eB05652D1446e08B1C91325fBA) |
| `OblumPool`, USDG | Holds USDG and checks the proofs | [`0x0719957829Ea77730331Deb9d36b05C1FA4c5BaE`](https://robinhoodchain.blockscout.com/address/0x0719957829Ea77730331Deb9d36b05C1FA4c5BaE) |
| `OblumPool`, WETH | Holds WETH and checks the proofs | [`0xB8155C4b6590446A462396cD0c14d156b4295760`](https://robinhoodchain.blockscout.com/address/0xB8155C4b6590446A462396cD0c14d156b4295760) |
| `OblumPool`, NVDA | Holds NVDA and checks the proofs | [`0x7e237182F69b1675243EC8553b54507843d831a1`](https://robinhoodchain.blockscout.com/address/0x7e237182F69b1675243EC8553b54507843d831a1) |
| `OblumPool`, META | Holds META and checks the proofs | [`0xc13d19f8AA4358017CE14fA0Ee7B07D096965D6C`](https://robinhoodchain.blockscout.com/address/0xc13d19f8AA4358017CE14fA0Ee7B07D096965D6C) |
| `OblumPool`, CRCL | Holds CRCL and checks the proofs | [`0x229B1FD6086520507713a8E95b77B33f0f18f759`](https://robinhoodchain.blockscout.com/address/0x229B1FD6086520507713a8E95b77B33f0f18f759) |
| `OblumPool`, AMZN | Holds AMZN and checks the proofs | [`0x5D07a708EC2f4A6C25AD13FA800aE5BeE80a6ffe`](https://robinhoodchain.blockscout.com/address/0x5D07a708EC2f4A6C25AD13FA800aE5BeE80a6ffe) |
| `OblumPool`, SPCX | Holds SPCX and checks the proofs | [`0xdE6C72C22A4500BA7744e7B1eDfFd7094b351318`](https://robinhoodchain.blockscout.com/address/0xdE6C72C22A4500BA7744e7B1eDfFd7094b351318) |
| `OblumExecutor` | The shared account: swaps on Uniswap v3 and settles opposite orders | [`0xbEC3d6D3FE1eaA9Ef72D42aa07AF795Abba2b47a`](https://robinhoodchain.blockscout.com/address/0xbEC3d6D3FE1eaA9Ef72D42aa07AF795Abba2b47a) |
| `OblumOneTimeFactory` | One deposit address per note | [`0x817d37C47607a9C8e5b3d8c55f7b630c68b5B240`](https://robinhoodchain.blockscout.com/address/0x817d37C47607a9C8e5b3d8c55f7b630c68b5B240) |
| `OblumFeeRouter` | 50% burn sale, 25% insurance address, 25% treasury | [`0xaE89BBCC1Ad9aD6047F3c033fF8783a32974Bd63`](https://robinhoodchain.blockscout.com/address/0xaE89BBCC1Ad9aD6047F3c033fF8783a32974Bd63) |
| `OblumTimelock` | Six hours before any change, fixed | [`0xD563C10114847E82eF37597990b4e2178f1cB9b4`](https://robinhoodchain.blockscout.com/address/0xD563C10114847E82eF37597990b4e2178f1cB9b4) |
| `WithdrawalVerifier` | Published Privacy Pools verifier for withdrawals and trades | [`0x03f0BdD1C376a21a6Fc9891CA7DADDB93a5d495f`](https://robinhoodchain.blockscout.com/address/0x03f0BdD1C376a21a6Fc9891CA7DADDB93a5d495f) |
| `CommitmentVerifier` | Published Privacy Pools verifier for ragequit | [`0xd9DD33305B6741F6d38388200ABb123F3c39e296`](https://robinhoodchain.blockscout.com/address/0xd9DD33305B6741F6d38388200ABb123F3c39e296) |

| Role | Address |
|---|---|
| Owner, announces changes in the timelock | [`0xcd20ffa8140a6d26ffe6158c4930a9525c9ac40e`](https://robinhoodchain.blockscout.com/address/0xcd20ffa8140a6d26ffe6158c4930a9525c9ac40e) |
| Publisher, adds deposits to the private set | [`0xdCD7A654bcEc3D8DC680A548F96686c60673c4fB`](https://robinhoodchain.blockscout.com/address/0xdCD7A654bcEc3D8DC680A548F96686c60673c4fB) |
| Insurance, receives 25% of fees | [`0xfB8D990abe14ab66686B2d2BF79fDCdDb127cC84`](https://robinhoodchain.blockscout.com/address/0xfB8D990abe14ab66686B2d2BF79fDCdDb127cC84) |
| Treasury, receives 25% of fees | [`0x43018D542414142990aBb1efa0Ed70D140C89240`](https://robinhoodchain.blockscout.com/address/0x43018D542414142990aBb1efa0Ed70D140C89240) |

Who can do what: nobody can move funds out of a pool without a valid proof, and there is no pause and no upgrade. Through the timelock the owner can change limits, price sources, the list of contracts that may carry out orders, and the publisher, add assets, close deposits of an asset, and name the token for the burn once. Taking the executor off that list stops all trading; withdrawals and ragequit go on working. The owner role itself can be given to another address the same way. The six hours cannot be shortened by anyone. The publisher can add deposits to the private set and cannot remove them. A note's owner can always leave with a ragequit, which is public. The fees (0.025% per trade, 0.5% when value leaves) are constants.

## Verify a deployment

```
npm run verify-deployment
```

It reads the addresses in `src/config/contracts.ts`; add `-- --config addresses.json` to check another deployment. The script compares the bytecode on Robinhood Chain with the build in this repository, checks how the contracts are wired together and who holds which role, and prints PASS or FAIL for each line. `VERIFY_RPC_URL` points it at another RPC.

## Add the network to your wallet

| Field | Value |
|---|---|
| Network | Robinhood Chain |
| Chain ID | 4663 |
| Currency | ETH |
| RPC | https://rpc.mainnet.chain.robinhood.com |
| Explorer | https://robinhoodchain.blockscout.com |

The site offers to add it when you connect.

## Data sources and limits

- **Robinhood Chain RPC:** balances, events, proof checks. The server scans public events and gives every visitor the same list; your browser picks out your own notes, so the server is not asked which are yours.
- **Chainlink feeds on Robinhood Chain:** prices. Stock feeds stop for part of every weekend and on market holidays. A price older than 25 hours is refused by the contract, so trades in that stock stop until the next one. Withdrawing and ragequit need no price.
- **Uniswap v3 pools:** the swap itself, and the pool price shown next to the feed.
- **What the server can still see:** your IP address, and the one address you ask about when you press Check on a one-time address.
- When a source does not answer, the page says so and shows no number.

## Token

$OBLUM is the OBLUM token on Robinhood Chain. Contract address: `0x999c4bb316AE48174733cB0c58869Edb467FAcA3`. This is its only address; it is also shown on https://oblum.xyz/token. It has no promised value. Nothing here needs it. Half of the fees is sold for $OBLUM and the $OBLUM paid is burned, starting once the token has been named to the contract through the timelock. A fee discount and a say in which assets are added are Concept: not built.

## Deploy your own

1. Import the repository into a Next.js host (root `./`), or build the `Dockerfile` (port 7320, health check `/api/health`).
2. Set what you need. Everything is optional.

| Variable | What it is for | Format |
|---|---|---|
| `ROBINHOOD_RPC_URL` | Server RPC; must answer `eth_getLogs` | https URL |
| `NEXT_PUBLIC_ROBINHOOD_RPC_URL` | Browser RPC, public | https URL |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | WalletConnect | 32 hex characters |
| `NEXT_PUBLIC_OBLUM_RELAYER_URL` | A relayer you run | https URL |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` or `REDIS_URL` | Shared rate limits | https URL and token, or redis URL |
| `TRUST_PROXY_HEADERS`, `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` | Visitor address behind a proxy | `1`, whole number, header name |

3. Contracts: `npm run deploy-plan` writes the fifteen unsigned transactions for your account and your four roles; the options are at the top of `scripts/deploy-plan.mts`. It sends nothing. Send them in order with a tool you trust, for example `cast send`, and nothing else from that account in between. Put the addresses and the first block into `src/config/contracts.ts`, then run `npm run verify-deployment`.
4. Run the publisher (`npm run keeper`) and, if you want one, the relayer (`npm run relayer`). Set `PUBLISHER_LIVE` to true once the publisher sends. Both only report until you pass `-- --send`. Their settings are described at the top of the files in `keeper/`.
5. Check `/` and `/api/health` (both 200; `contractsDeployed` and `depositsOpen` show the state).

## Contributing

Fork the repository, branch from `main`, and run `npm run typecheck`, `npm test` and `npm run build`, and `bash setup.sh && forge test` in `contracts/` before opening a pull request. For a bug, open an issue with the expected and actual behavior and minimal steps. Keep private keys, seed phrases and environment values out of issues.

## Security

Please do not open a public issue for a suspected vulnerability. Use GitHub private vulnerability reporting: open the **Security** tab of this repository and choose **Report a vulnerability**. The contracts, the browser code that makes notes and proofs, the API routes and the programs in `keeper/` are in scope; wallets, RPC providers, Uniswap, Chainlink and token issuers are not. There is no bug bounty.

## Notices and license

This project's original code is released under the [MIT License](LICENSE). Third-party parts keep their own licenses:

- Circuits, proving files, pool contracts and note logic from [Privacy Pools](https://github.com/0xbow-io/privacy-pools-core) by 0xbow, commit `6f82c0b7ca0e8cfdbcb693cc15af35a457ab978a`, Apache-2.0 (`contracts/vendor/privacy-pools/LICENSE`). The two verifier contracts in it are marked GPL-3.0.
- `snarkjs`, which makes the proofs in the browser, is GPL-3.0.
- OpenZeppelin Contracts, lean-imt and poseidon-solidity, MIT (`contracts/vendor/`).
- Fonts Newsreader, Archivo and Schibsted Grotesk, SIL Open Font License.
- Wallet, token and company logos belong to their owners and only identify the wallet or the asset. OBLUM is not affiliated with them.

The OBLUM name, logo and artwork belong to the project and are not licensed for reuse as a brand.
