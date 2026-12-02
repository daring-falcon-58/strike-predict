import { Buffer } from "buffer";
globalThis.Buffer = globalThis.Buffer || Buffer;

import marketsJson from "./markets.json";

export const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const RPC_URL = "https://api.devnet.solana.com";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const REFERENCE_APP = "https://pm-amm-devnet.vercel.app";

export type MarketMeta = {
  pda: string;
  id: string;
  label: string;
  asset: string;
  strike: number | null;
  dateWib: string;
  createdAt: string;
  expiresAt: string;
  createTx: string;
  depositUsdc: number;
};

// Markets the app lists. Source of truth is markets.json, maintained by
// the keeper (keeper/create-daily.cjs) — the app never hardcodes a market
// list anymore. The Day-1 gate market (id 245017332142908) stays in the
// registry as a past market; live markets are the ones whose expiresAt is
// still in the future.
export const MARKETS: MarketMeta[] = marketsJson as MarketMeta[];

export function shortAddr(addr: string): string {
  return addr.length <= 12 ? addr : `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}
