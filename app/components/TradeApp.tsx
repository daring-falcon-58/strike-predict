"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Keypair } from "@solana/web3.js";
import { loadOrCreateBurner, forgetBurner, fundBurner } from "../lib/burner";
import {
  getConnection,
  getClient,
  fetchMarket,
  buyOutcome,
  getBalances,
  claimWinnings,
  quoteBuy,
} from "../lib/solana";
import {
  MARKETS,
  PROGRAM_ID,
  REFERENCE_APP,
  explorerTx,
  shortAddr,
} from "../lib/config";

function decodeName(name: unknown): string {
  try {
    if (Array.isArray(name)) {
      const bytes = new Uint8Array(name as number[]);
      return new TextDecoder().decode(bytes).replace(/\0+$/g, "");
    }
    if (name instanceof Uint8Array) {
      return new TextDecoder().decode(name).replace(/\0+$/g, "");
    }
    return String(name ?? "");
  } catch {
    return "";
  }
}

function fmtCountdown(endTs: number): string {
  const s = Math.max(0, endTs - Math.floor(Date.now() / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m left`;
  if (m > 0) return `${m}m ${sec}s left`;
  return `${sec}s left`;
}

// First live market in the registry (by expiresAt), so the app never opens
// on an expired market when a live one exists.
function defaultMarketPda(): string {
  const now = Date.now();
  const live = MARKETS.find((m) => new Date(m.expiresAt).getTime() > now);
  return (live ?? MARKETS[0]).pda;
}

export default function TradeApp() {
  const [kp, setKp] = useState<Keypair | null>(null);
  const [balances, setBalances] = useState<{
    sol: number;
    usdc: number;
    yes: number;
    no: number;
  } | null>(null);
  const [market, setMarket] = useState<{
    id: string;
    name: string;
    yesPct: number;
    endTs: number;
    state: any;
  } | null>(null);
  const [selectedPda, setSelectedPda] = useState<string>(() => defaultMarketPda());
  const [amount, setAmount] = useState("5");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | ""; text: string }>({
    kind: "",
    text: "",
  });
  const [lastTx, setLastTx] = useState("");
  const [claimable, setClaimable] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const conn = useMemo(() => getConnection(), []);
  const marketMeta = MARKETS.find((m) => m.pda === selectedPda) ?? MARKETS[0];
  const expired = market
    ? market.endTs <= Math.floor(Date.now() / 1000)
    : new Date(marketMeta.expiresAt).getTime() <= Date.now();

  const refresh = useCallback(async () => {
    if (!kp) return;
    try {
      const client = getClient(conn, kp);
      const m = await fetchMarket(client, marketMeta.pda);
      if (m) {
        setMarket({
          id: m.raw.marketId.toString(),
          name: decodeName(m.raw.name) || marketMeta.label,
          yesPct: m.state.price * 100,
          endTs: m.state.endTs,
          state: m.state,
        });
        const w = m.raw.winningSide;
        setClaimable(w !== 0 && w !== undefined && w !== null);
      }
      setBalances(await getBalances(conn, client, kp.publicKey.toBase58(), marketMeta.pda));
    } catch (e: any) {
      setStatus({ kind: "err", text: `refresh failed: ${e?.message || e}` });
    }
  }, [conn, kp, marketMeta.pda, marketMeta.label]);

  useEffect(() => {
    setKp(loadOrCreateBurner());
  }, []);

  useEffect(() => {
    if (!kp) return;
    setMarket(null);
    setBalances(null);
    setClaimable(false);
    refresh();
    timer.current = setInterval(refresh, 20_000);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [kp, refresh]);

  const newBurner = () => {
    forgetBurner();
    setKp(loadOrCreateBurner());
    setBalances(null);
    setStatus({ kind: "", text: "" });
  };

  const fund = async () => {
    if (!kp) return;
    setBusy(true);
    setStatus({ kind: "", text: "Funding from the faucet…" });
    const r = await fundBurner(kp.publicKey.toBase58());
    setStatus({ kind: r.ok ? "ok" : "err", text: r.message });
    if (r.ok) {
      await new Promise((res) => setTimeout(res, 2000));
      await refresh();
    }
    setBusy(false);
  };

  const trade = async (side: "yes" | "no") => {
    if (!kp || !market) return;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setStatus({ kind: "err", text: "Enter an amount > 0 mUSDC." });
      return;
    }
    if ((balances?.usdc ?? 0) < amt) {
      setStatus({ kind: "err", text: "Not enough mUSDC — fund the burner first." });
      return;
    }
    setBusy(true);
    setStatus({ kind: "", text: `Buying ${side.toUpperCase()}…` });
    try {
      const client = getClient(conn, kp);
      const sig = await buyOutcome(client, marketMeta.pda, side, amt, market.state);
      setLastTx(sig);
      setStatus({
        kind: "ok",
        text: `Bought ${side.toUpperCase()} with ${amt} mUSDC. Confirming…`,
      });
      await new Promise((res) => setTimeout(res, 3000));
      await refresh();
      setStatus({ kind: "ok", text: `Bought ${side.toUpperCase()} with ${amt} mUSDC.` });
    } catch (e: any) {
      setStatus({ kind: "err", text: `Buy failed: ${e?.message || e}` });
    }
    setBusy(false);
  };

  const claim = async () => {
    if (!kp) return;
    setBusy(true);
    setStatus({ kind: "", text: "Claiming winnings…" });
    try {
      const client = getClient(conn, kp);
      const sig = await claimWinnings(client, marketMeta.pda);
      setLastTx(sig);
      setStatus({ kind: "ok", text: "Claimed. 1 winning token = 1 mUSDC." });
      await refresh();
    } catch (e: any) {
      setStatus({ kind: "err", text: `Claim failed: ${e?.message || e}` });
    }
    setBusy(false);
  };

  const quote = useMemo(() => {
    if (!market || expired) return null;
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) return null;
    try {
      return quoteBuy(market.state, amt, "yes");
    } catch {
      return null;
    }
  }, [market, amount, expired]);

  return (
    <main className="wrap">
      <header>
        <h1>
          Strike <span>⚡</span>
        </h1>
        <p className="sub">
          Daily SOL / BTC prediction markets — priced by the pm-AMM, resolved by
          Pyth. One tap, no wallet install.
        </p>
        <span className="badge">Solana devnet · play money only (mUSDC)</span>
      </header>

      <section className="card">
        <h2>Your burner wallet</h2>
        {kp ? (
          <>
            <div className="mono">{kp.publicKey.toBase58()}</div>
            <p className="muted">
              {balances
                ? `${balances.sol.toFixed(3)} SOL · ${balances.usdc.toFixed(2)} mUSDC`
                : "Loading balances…"}
            </p>
            <div className="row">
              <button onClick={fund} disabled={busy}>
                Fund from faucet
              </button>
              <button className="ghost" onClick={newBurner} disabled={busy}>
                New burner
              </button>
            </div>
            <p className="muted">
              Burner lives in this browser only. Funding is 1,000 mUSDC + 0.2
              devnet SOL per wallet per hour.
            </p>
          </>
        ) : (
          <p className="muted">Creating your burner wallet…</p>
        )}
      </section>

      <section className="card">
        <h2>Markets</h2>
        <div className="tabs" role="tablist" aria-label="Markets">
          {MARKETS.map((m) => {
            const live = new Date(m.expiresAt).getTime() > Date.now();
            return (
              <button
                key={m.pda}
                role="tab"
                aria-selected={m.pda === marketMeta.pda}
                className={`tab${m.pda === marketMeta.pda ? " active" : ""}${live ? "" : " expired"}`}
                onClick={() => setSelectedPda(m.pda)}
              >
                {m.label}
                <span className="tab-tag">{live ? "LIVE" : "EXPIRED"}</span>
              </button>
            );
          })}
        </div>
        {market ? (
          <>
            <p style={{ margin: "12px 0 4px", fontWeight: 600 }}>{market.name}</p>
            <p className="muted" style={{ margin: "0 0 8px" }}>
              {expired ? "Expired" : fmtCountdown(market.endTs)} · market #{market.id}
            </p>
            <div className="bar">
              <div className="y" style={{ width: `${market.yesPct}%` }} />
              <div className="n" style={{ width: `${100 - market.yesPct}%` }} />
            </div>
            <div className="price">
              {market.yesPct.toFixed(1)}
              <small>% YES</small>
            </div>
            {expired ? (
              <p className="muted" style={{ marginTop: 12 }}>
                This market has expired — trading is closed. If it has been
                resolved, winners can claim below.
              </p>
            ) : (
              <div className="row" style={{ marginTop: 12 }}>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  aria-label="Amount in mUSDC"
                />
                <span className="muted">mUSDC</span>
                <button className="yes" onClick={() => trade("yes")} disabled={busy}>
                  Buy YES
                </button>
                <button className="no" onClick={() => trade("no")} disabled={busy}>
                  Buy NO
                </button>
              </div>
            )}
            {quote && (
              <p className="muted">
                ≈ {(quote.output / 1_000_000).toFixed(2)} YES tokens for {amount}{" "}
                mUSDC (min {(quote.minOut / 1_000_000).toFixed(2)} after slippage).
              </p>
            )}
            {balances && (
              <p className="muted">
                Your position: {balances.yes.toFixed(3)} YES ·{" "}
                {balances.no.toFixed(3)} NO
              </p>
            )}
            <div className="row">
              <button onClick={claim} disabled={busy || !claimable}>
                Claim winnings
              </button>
              {!claimable && (
                <span className="muted">Claim opens after the market resolves.</span>
              )}
            </div>
            <p>
              <a
                href={`${REFERENCE_APP}/market/${market.id}`}
                target="_blank"
                rel="noreferrer"
              >
                Open in the pm-AMM reference app →
              </a>
            </p>
          </>
        ) : (
          <p className="muted">Loading the market…</p>
        )}
      </section>

      <p className={`status ${status.kind}`}>{status.text}</p>
      {lastTx && (
        <p className="mono">
          Last tx:{" "}
          <a href={explorerTx(lastTx)} target="_blank" rel="noreferrer">
            {shortAddr(lastTx)}
          </a>
        </p>
      )}

      <footer>
        Markets run on the pm-AMM program{" "}
        <span className="mono">{shortAddr(PROGRAM_ID)}</span> on Solana devnet,
        collateral mock USDC. Resolution is by the market authority from Pyth
        on-chain prices. No real funds, no mainnet, no custom program.
      </footer>
    </main>
  );
}
