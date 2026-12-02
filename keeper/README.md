# Strike keeper v1

Creates the daily SOL + BTC price markets on pm-AMM devnet, struck from
Pyth on-chain prices. Non-interactive — a cron runs it each morning.

## Setup

```sh
cd keeper
npm install
```

## Usage

```sh
# Read-only: Pyth freshness + balances, no writes
node create-daily.cjs --check-only

# Create today's markets (idempotent per WIB date + asset)
node create-daily.cjs

# Use a different keypair file (default: ~/.solana/strike-hackathon-keypair.json)
WALLET=/path/to/keypair.json node create-daily.cjs

# Use a different RPC (default: https://api.devnet.solana.com)
RPC_URL=https://<rpc> node create-daily.cjs
```

## What it does

1. Verifies the keypair is the Strike wallet
   (`CRyH59vH3qnbwvTEEGEtuC7gpX3KsEqhEqsUQpx9Fw6C`) or refuses.
2. Reads Pyth on-chain: SOL from shard 0 (fallback shard 1), BTC from
   shard 1 (fallback shard 0 — shard 0 was stale ~94 h on Dec 1).
   A feed counts only if its publishTime is ≤ 10 min old; otherwise the
   keeper fails rather than striking from a stale price.
3. Rounds strikes (SOL nearest $1, BTC nearest $500) and creates one
   24 h market per asset, seeded with 50 mUSDC, YES at 50%.
4. Waits for each create tx to finalize, verifies the market on-chain
   (marketId + endTs), and appends it to `app/lib/markets.json`
   (the registry the app lists). A full run record goes to
   `keeper/runs/YYYY-MM-DD.json`.
5. Skips an asset if today's market for it is already in the registry,
   so a re-run or a double cron fire never double-creates.

## After it runs

Rebuild the app and redeploy so the new markets appear:

```sh
cd ../app && npm run build
# copy app/out/ to the gh-pages branch and push (see DAY2-LOG.md)
```

## Cron (each morning, WIB)

```cron
30 7 * * * cd /home/hatch/workspace/strike-predict/keeper && node create-daily.cjs >> /home/hatch/workspace/solana-perps-hackathon/keeper-cron.log 2>&1
```

07:30 WIB creation → markets expire 07:30 WIB the next day, so there is
always a live market through the day. (The cron itself is set up by the
coordinator, not by this repo — it needs a session with working RPC
egress; see DAY2-LOG.md.)

## Gotchas

- The VM's `wss://` is broken: the script patches
  `Connection.prototype.confirmTransaction` to poll `getSignatureStatuses`
  over HTTPS. Never use the stock websocket confirm from this VM.
- Resolution is NOT this script's job (Day 3): at expiry the keeper
  resolves from the same Pyth feeds with the same 10-min freshness rule.
- Devnet only. Never point this at mainnet or at Jon's real wallets.
