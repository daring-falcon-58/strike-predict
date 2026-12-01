// On-chain helpers: market state with reserves rescaled to now, exact quotes,
// balances. Same math as quickstart/index.cjs — stored reserves date from
// lastAccrualTs, so quoting them raw over-promises 15-80% and fails with
// SlippageExceeded 6007. Always rescale first.
import { Connection, PublicKey, Keypair, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import { i80f48ToNumber, priceFromReserves, estimateSwapOutput } from "@pm-amm/sdk/math";
import { PROGRAM_ID, RPC_URL, USDC_MINT } from "./config";

export type MarketState = {
  x: number;
  y: number;
  lEff: number;
  price: number;
  endTs: number;
};

export type Side = "yes" | "no";

export function getConnection(): Connection {
  return new Connection(RPC_URL, "confirmed");
}

export function getClient(conn: Connection, keypair: Keypair): any {
  const provider = new AnchorProvider(conn, new Wallet(keypair), {
    commitment: "confirmed",
  });
  return PmAmmClient.fromProvider(
    provider,
    new PublicKey(PROGRAM_ID),
    new PublicKey(USDC_MINT),
  );
}

export function marketState(m: any): MarketState {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff), endTs };
}

export async function fetchMarket(
  client: any,
  pda: string,
): Promise<{ raw: any; state: MarketState } | null> {
  const m = await client.fetchMarket(new PublicKey(pda));
  if (!m) return null;
  return { raw: m, state: marketState(m) };
}

// Exact quote for buying YES or NO with `amountUsdc` (human units).
// The 2% fee is on the USDC leg and estimateSwapOutput is fee-unaware, so
// quote on 98% of the input; accept 1% slippage on top.
export function quoteBuy(
  state: MarketState,
  amountUsdc: number,
  side: Side,
): { amountIn: number; output: number; minOut: number } {
  const amountIn = Math.round(amountUsdc * 1_000_000);
  const { output } = estimateSwapOutput(
    state.x,
    state.y,
    state.lEff,
    amountIn * 0.98,
    side,
  );
  return { amountIn, output, minOut: Math.floor(output * 0.99) };
}

export async function buyOutcome(
  client: any,
  marketPda: string,
  side: Side,
  amountUsdc: number,
  state: MarketState,
): Promise<string> {
  const { amountIn, minOut } = quoteBuy(state, amountUsdc, side);
  const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
  const sig = await client.send.swap(
    new PublicKey(marketPda),
    dir,
    amountIn,
    minOut,
  );
  return sig;
}

export async function getBalances(
  conn: Connection,
  client: any,
  owner: string,
  marketPda: string,
): Promise<{ sol: number; usdc: number; yes: number; no: number }> {
  const ownerPub = new PublicKey(owner);
  const [sol, usdcAta] = await Promise.all([
    conn.getBalance(ownerPub),
    getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), ownerPub),
  ]);
  let usdc = 0;
  try {
    usdc = Number((await conn.getTokenAccountBalance(usdcAta)).value.uiAmount);
  } catch {
    usdc = 0;
  }
  const market = new PublicKey(marketPda);
  const yesMint = client.yesMint(market);
  const noMint = client.noMint(market);
  const [yesAta, noAta] = [
    getAssociatedTokenAddressSync(yesMint, ownerPub),
    getAssociatedTokenAddressSync(noMint, ownerPub),
  ];
  const [yesBal, noBal] = await Promise.all([
    conn.getTokenAccountBalance(yesAta).then((r: any) => Number(r.value.uiAmount)).catch(() => 0),
    conn.getTokenAccountBalance(noAta).then((r: any) => Number(r.value.uiAmount)).catch(() => 0),
  ]);
  return { sol: sol / LAMPORTS_PER_SOL, usdc, yes: yesBal, no: noBal };
}

export async function claimWinnings(client: any, marketPda: string): Promise<string> {
  return client.send.claimWinnings(new PublicKey(marketPda));
}
