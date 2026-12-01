// Burner wallet: a throwaway devnet keypair that lives in the browser's
// localStorage. No install, no seed phrase shown, no real money — devnet only.
// Funded via the pm-AMM faucet helper (1,000 mUSDC + 0.2 devnet SOL,
// 1 claim per wallet per hour).
import { Keypair } from "@solana/web3.js";
import { FAUCET_URL } from "./config";

const STORAGE_KEY = "strike-burner-secret-v1";

export function loadOrCreateBurner(): Keypair {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const secret = Uint8Array.from(JSON.parse(saved));
      if (secret.length === 64) return Keypair.fromSecretKey(secret);
    }
  } catch {
    // corrupted entry — fall through and generate a fresh one
  }
  const kp = Keypair.generate();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(kp.secretKey)));
  } catch {
    // storage unavailable (private mode) — wallet lives for this session only
  }
  return kp;
}

export function forgetBurner(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

// Returns { ok, message } — never throws for faucet-side failures.
export async function fundBurner(
  address: string,
): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: address }),
  });
  const body: Record<string, unknown> = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, message: String(body.error || `faucet ${res.status}`) };
  }
  return {
    ok: true,
    message: `funded: 1,000 mUSDC${body.sol ? ` + ${body.sol} devnet SOL` : ""} (tx ${String(body.signature || "").slice(0, 12)}…)`,
  };
}
