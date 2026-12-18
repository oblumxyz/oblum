# OBLUM

On a public chain, every trade is tied to the wallet that made it. OBLUM is for people who hold USDG, ether or stock tokens on Robinhood Chain and do not want each trade to list their holdings. A deposit becomes a note that only the owner's keys can spend. The browser proves that it owns one of the notes without saying which, and a shared contract makes the swap and returns the result as a new note.

Trade stock tokens on Robinhood Chain from a private balance. Notes only your keys can spend, traded through one shared contract.

## Read this before anything else

This repository is the working code behind https://oblum.xyz.

- **What runs today:** key creation and encrypted backup in the browser, the proof check on `/verify` (a real proof checked by the verifier code through a call to Robinhood Chain), prices and pool data read from the chain, and every page. The whole app has been run end to end on a local fork of Robinhood Chain.
- **What is not open yet:** the contracts are written and tested but **not deployed**. Nothing can be deposited. The domain does not serve the site yet.
- **What stays public, always:** who deposited, who was paid, who sent each transaction, every amount and every time. Without a relayer your own wallet sends the trade, so it is visible; the relayer program is here, but nobody runs one yet. With few users, amounts and times can be enough to connect a deposit to a withdrawal.
- **How money is checked on the way in:** the publisher looks at who paid for a deposit, and for a one-time address at everyone who sent tokens to it, against a list of blocked addresses. A list can miss somebody. The result of a trade needs no second check, because the contract refuses a fill more than 3% away from the Chainlink price and uses only one named Uniswap pool per asset.
- **How funds can be lost:** a bug in the contracts or the proofs, losing both the browser data and the backup, or an issuer freezing or burning a stock token. Deposit limits start small for this reason.
- **Planned, not built:** more stock tokens, a second operator for the private set, a fuller viewing key, and a fee discount for $OBLUM holders.

## Layout

| Path | What it is |
|---|---|
| `src/app/` | Pages and API routes (Next.js App Router). |
| `src/components/` | Interface: the home page drawings, the app, the proof check, the wallet dialog. |
| `src/config/` | `brand.ts` (name, ticker, token address, links), `assets.ts` (tokens, feeds, limits), `contracts.ts` (addresses once deployed). |
| `src/lib/zk/`, `src/workers/` | Notes, recovery, trees and proofs. All of it runs in the browser. |
| `src/lib/` | Orders, the RPC relay, event scan, rate limits, and the tests. |
| `contracts/` | Solidity sources (`src/`), third-party sources (`vendor/`) and Foundry tests (`test/`). |
| `keeper/` | Two programs an operator runs: the publisher that adds checked deposits, and the relayer. |
| `e2e/` | The browser run against a local fork. |
| `scripts/` | `verify-deployment`, the explorer kit, the contract artifact builder, brand images. |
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

2026-12-18 (UTC), Node.js 25.8, forge 1.5.1, solc 0.8.28:

- `npm run typecheck` exit 0; `npm test` 60 pass / 0 fail; `npm run build` 26 routes.
- `forge test` 61 passed: 43 unit and fuzz tests for the vault and swaps, 17 attempts to cheat (old prices, forced matching, copied deposits, outside money pushed in through a swap, unpaid relay fees), 1 invariant suite. All proofs in them are real.
- Fork suite: 4 passed against the real tokens, Chainlink feeds and Uniswap pools. A private swap used 1.03 to 1.08 million gas.
- Browser run on a local fork: 46 checks passed, from the deploy page to deposits, the publisher, trades, a matched pair, withdrawals, restore and ragequit. It also reads every request the browser makes and fails if one connects two of a visitor's notes, or a note with the wallet.
- `verify-deployment` passed 44 checks against that local deployment.

Not run: anything that sends a transaction on Robinhood Chain itself. The contracts are not deployed, and no relayer or publisher is running.

## Look at the site

```
npm install
npm run build
npm start
```

Open http://localhost:7320. It works with no configuration: prices and the proof check use public RPC endpoints. `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` (32 hex characters) turns on the WalletConnect row, which otherwise says it is not configured.

## Contracts

| Contract | What it does | Address |
|---|---|---|
| `OblumVault` | The way in and out, limits, the private set | not deployed yet |
| `OblumPool` (seven, one per asset) | Holds the asset and checks the proofs | not deployed yet |
| `OblumExecutor` | The shared account: swaps on Uniswap v3 and settles opposite orders | not deployed yet |
| `OblumOneTimeFactory` | One deposit address per note | not deployed yet |
| `OblumFeeRouter` | 50% burn sale, 25% insurance address, 25% treasury | not deployed yet |
| `OblumTimelock` | Six hours before any change | not deployed yet |
| `WithdrawalVerifier`, `CommitmentVerifier` | Published Privacy Pools verifiers | not deployed yet |

Who can do what: nobody can move funds out of a pool without a valid proof, and there is no pause and no upgrade. Through the timelock the owner can change limits, price sources, the list of contracts that may carry out orders, and the publisher, add assets, close deposits of an asset, and name the token for the burn once. The publisher can add deposits to the private set and cannot remove them. A note's owner can always leave with a ragequit, which is public. The fees (0.025% per trade, 0.5% when value leaves) are constants.

## Verify a deployment

```
npm run verify-deployment -- --config addresses.json
```

Leave out `--config` to check the addresses in `src/config/contracts.ts`. The script compares the bytecode on Robinhood Chain with the build in this repository, checks how the contracts are wired together and who holds which role, and prints PASS or FAIL for each line. `VERIFY_RPC_URL` points it at another RPC.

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
- **Chainlink feeds on Robinhood Chain:** prices. Stock feeds go quiet outside market hours. A price older than 25 hours is refused by the contract.
- **Uniswap v3 pools:** the swap itself, and the pool price shown next to the feed.
- **What the server can still see:** your IP address, and the one address you ask about when you press Check on a one-time address.
- When a source does not answer, the page says so and shows no number.

## Token

$OBLUM is the OBLUM token on Robinhood Chain. Contract address: announced on https://oblum.xyz at launch. It has no promised value. Nothing here needs it. Half of the fees is sold for $OBLUM and the $OBLUM paid is burned, starting when the token exists. A fee discount and a say in which assets are added are Concept: not built.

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

3. Contracts: run the site locally and open `/deploy` (it answers on localhost only). It sends fifteen transactions from your wallet and prints the addresses for `src/config/contracts.ts`. Then run `npm run verify-deployment`.
4. Run the publisher (`npm run keeper`) and, if you want one, the relayer (`npm run relayer`). Both only report until you pass `-- --send`. Their settings are described at the top of the files in `keeper/`.
5. Check `/` and `/api/health` (both 200) and `/deploy` (404 on a public host).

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
