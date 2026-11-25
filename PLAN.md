# Strike — build plan, Dec 1–5, 2026

Deadline: **submissions close Dec 5, 21:00 UTC (Dec 6, 04:00 WIB)**. Build window is ~4.5 days, not a full week.

## Must-have (ship or nothing counts)

1. Deployed app anyone can open and trade on in one tap (GitHub Pages static export, devnet).
2. Burner wallets: visitor gets a funded wallet in-browser, trades with zero setup.
3. Daily markets live: SOL + BTC close-above/below, created by the keeper each morning, seeded on the pm-AMM.
4. Pyth keeper resolves markets at expiry; winners can claim in-app.
5. Positions + claim UI; live price + market list; public repo.

## Nice-to-have (only after must-haves work end to end)

- Multi-outcome groups ("SOL closes in which range?").
- Leaderboard (volume / win rate).
- Commitment vaults for community-seeded markets.
- X share cards per market.

## Day by day

- **Dec 1 (Mon):** scaffold app (Next.js + SDK + burner wallet), first market created on devnet from the keeper, deploy stub to GitHub Pages. Prove: open URL → trade in one tap.
- **Dec 2 (Tue):** trade UI complete (buy YES/NO with exact quotes via `pm-amm-helpers.ts`, positions, claim winnings). Polish mobile layout.
- **Dec 3 (Wed):** Pyth keeper live (auto-create morning markets + auto-resolve at expiry). End-to-end cycle: create → trade → resolve → claim, all working.
- **Dec 4 (Thu):** traction push — share to X / Facebook / Telegram, invite the 820 registered builders to trade. Record 3-min demo video. Draft submission (repo + demo URL + video).
- **Dec 5 (Fri):** final polish + bugfix only. Submit before 21:00 UTC. Verify the submission shows repo + demo + video.

## Rules

- FREE ONLY: no paid services, no card, no real SOL. Devnet only.
- No custom Anchor program — build ON the pm-AMM SDK.
- Never commit wallets or keys (`devnet-wallet.json` is gitignored).
- Registration on hackathons.solana.com (wallet or Google sign-in) is Jon's action — an agent cannot sign in as him.
