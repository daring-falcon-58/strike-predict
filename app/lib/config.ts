import { Buffer } from "buffer";
globalThis.Buffer = globalThis.Buffer || Buffer;

export const PROGRAM_ID = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const USDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const RPC_URL = "https://api.devnet.solana.com";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";
export const REFERENCE_APP = "https://pm-amm-devnet.vercel.app";

// Markets the app lists. Day 1: the hello-world gate market created
// 2026-12-01 (create tx LXG3LoaCiE6kHLkeBDta1rcPnBnt92z8Hqa9DjW99sBuhf9dYZ1GNdeicj19gQ8uxiwn2CZTQZtfRBeH3L4aqGh,
// swap tx 2N9x1xJvJZGBBbCXdeVKnGg7H38GcDSRWgXaT98q3svCNiVbZREqtzmcukFXmgoqoWUqdbPcZJ1CTM8vYvBqGTcN).
// The keeper (Day 2+) maintains this list; for now it is hardcoded.
export const MARKETS = [
  {
    pda: "3J6ioSP5iTfF8a8VG9fUyffEbXbxGWn1Zj68SkDa8J2U",
    id: "245017332142908",
    label: "Strike Day-1 gate market",
  },
];

export function shortAddr(addr: string): string {
  return addr.length <= 12 ? addr : `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}

export function explorerTx(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}
