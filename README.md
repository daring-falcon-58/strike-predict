# Strike — daily price prediction markets on Solana

**One-liner:** Bet on where SOL / BTC closes — markets priced by the pm-AMM, resolved automatically by Pyth, tradeable in one tap with no wallet install.

Built for the [Solana Perps & Prediction Markets hackathon](https://hackathons.solana.com/hackathons/perps-and-prediction-markets) (Dec 1–5, 2026). Competing for the $100K main track and the $1,000 PREDICT Spark bounty for best use of the [pm-AMM](https://predict-pm-amm.dev).

## How it works

- **Markets:** every morning a keeper creates the day's binary markets — e.g. "SOL closes above $300 today?" — seeded on the pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) with mock USDC on devnet.
- **Trading:** anyone opens the app and trades instantly. No wallet install, no devnet switching: a burner wallet is created in the browser and funded automatically (1,000 mUSDC + 0.02 SOL).
- **Resolution:** no human judge. A keeper watches Pyth price feeds and resolves each market at expiry (`send.resolveMarket`). Winners claim 1 mUSDC per winning token.
- **Why the pm-AMM:** outcome tokens are not ordinary assets — their volatility explodes near 50% and near expiry. A constant-product pool bleeds LPs unevenly; the pm-AMM's uniform-LVR curve is built for exactly this payoff shape, so prices behave like the binary option they represent.

## Stack

- Frontend: Next.js (static export, GitHub Pages) + `@pm-amm/sdk` + `@solana/web3.js`
- Keeper: Node script (market creation + Pyth resolution), run on a schedule
- Data: Pyth Hermes price feeds (free) for resolution; pm-AMM on-chain state for prices/positions
- Chain: Solana devnet only for the hackathon (mock USDC faucet, free test SOL). No real funds.

## Status

Scaffold — the build runs Dec 1–5, 2026 (submissions close Dec 5, 21:00 UTC). See [PLAN.md](PLAN.md).

## Run it (devnet)

```bash
cd app
npm install
npm run dev
```

Keeper: `cd keeper && npm install && node keeper.cjs` (needs no secrets — devnet only).

## License

MIT.
