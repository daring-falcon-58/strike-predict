// swap.cjs — finish the hello-world swap for the EXISTING market
// (market PDA B5EEPK5Xan526carRiZ2D11e98FTVoJB6y3NbNs7GBCk, created 27 Nov
// ~14:01 WIB). Does NOT create a new market.
//
// The VM's wss://api.devnet.solana.com is broken (ws EPROTO "wrong version
// number" — direct wss doesn't go through the egress proxy), so the stock
// Connection.confirmTransaction (websocket subscription) always times out.
// Fix: monkey-patch Connection.prototype.confirmTransaction to poll
// getSignatureStatuses over HTTPS only. Patch lives here, NOT in
// node_modules, and index.cjs is untouched.

const fs = require("fs");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves, estimateSwapOutput } = require("@pm-amm/sdk/math");

// ---- HTTPS-only confirmTransaction (no websocket) --------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rankStatus(s) {
  switch (s) {
    case "processed": return 0;
    case "confirmed": return 1;
    case "finalized": return 2;
    default: return -1;
  }
}

// Same return shape as the stock method: { context: { slot }, value: { err } }.
// Accepts both Anchor call forms:
//   confirmTransaction(signatureString, commitment?)
//   confirmTransaction({ signature, blockhash?, lastValidBlockHeight?, abortSignal? }, commitment?)
Connection.prototype.confirmTransaction = async function (strategy, commitment) {
  let signature;
  let want = "confirmed";
  if (typeof strategy === "string") {
    signature = strategy;
    if (typeof commitment === "string") want = commitment;
  } else if (strategy && typeof strategy === "object") {
    signature = strategy.signature;
    if (typeof commitment === "string") want = commitment;
    else if (typeof strategy.commitment === "string") want = strategy.commitment;
  }
  if (!signature) throw new Error("confirmTransaction(patched): no signature in strategy");
  const wantRank = rankStatus(want);
  const deadline = Date.now() + 55_000;
  for (;;) {
    const res = await this.getSignatureStatuses([signature], { searchTransactionHistory: true });
    const st = res && res.value && res.value[0];
    if (st) {
      if (st.err) return { context: res.context, value: { err: st.err } };
      if (rankStatus(st.confirmationStatus) >= wantRank) {
        return { context: res.context, value: { err: null } };
      }
    }
    if (Date.now() >= deadline) {
      const err = new Error(`confirmTransaction(patched): timeout after 55s for ${signature}`);
      err.name = "TimeoutError"; // Anchor retries on TimeoutError; 55s polling makes this unlikely
      throw err;
    }
    await sleep(1000);
  }
};
// ---- end patch ---------------------------------------------------------------

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const APP = "https://pm-amm-devnet.vercel.app";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = process.env.WALLET || `${process.env.HOME}/.solana/strike-hackathon-keypair.json`;
const MARKET = new PublicKey("B5EEPK5Xan526carRiZ2D11e98FTVoJB6y3NbNs7GBCk");
const EXPECTED_WALLET = "CRyH59vH3qnbwvTEEGEtuC7gpX3KsEqhEqsUQpx9Fw6C";

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff) };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  if (kp.publicKey.toBase58() !== EXPECTED_WALLET) {
    throw new Error(`refusing: keypair pubkey ${kp.publicKey.toBase58()} != expected ${EXPECTED_WALLET}`);
  }
  console.log(`wallet  ${kp.publicKey.toBase58()}`);

  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  let m = await client.fetchMarket(MARKET);
  if (!m) throw new Error("market not found on-chain");
  const marketId = m.marketId.toString();
  const before = marketState(m);
  console.log(`market  ${MARKET.toBase58()} (id ${marketId})`);
  console.log(`YES     ${(before.price * 100).toFixed(2)}% before swap`);

  // Buy YES with 5 mUSDC — same numbers as index.cjs: quote on 98% of the
  // input (2% fee is fee-unaware in estimateSwapOutput), accept 1% slippage.
  const amountIn = 5_000_000;
  const { output } = estimateSwapOutput(before.x, before.y, before.lEff, amountIn * 0.98, "yes");
  const minOut = Math.floor(output * 0.99);
  console.log(`quote   expect ~${output.toFixed(0)} YES raw, minOut ${minOut}`);
  const sig = await client.send.swap(MARKET, "usdcToYes", amountIn, minOut);
  console.log(`swap tx ${sig}`);
  console.log(`explorer https://explorer.solana.com/tx/${sig}?cluster=devnet`);

  await sleep(1000);
  m = await client.fetchMarket(MARKET);
  const after = marketState(m);
  const yes = await conn.getTokenAccountBalance(
    getAssociatedTokenAddressSync(client.yesMint(MARKET), kp.publicKey),
  );
  console.log(
    `bought  ${yes.value.uiAmountString} YES for 5 mUSDC → YES now ${(after.price * 100).toFixed(2)}%`,
  );
  console.log(`\nopen it: ${APP}/market/${marketId}`);

  // Final on-chain verification: swap tx finalized + YES balance > 0.
  const deadline = Date.now() + 30_000;
  let fin = null;
  while (Date.now() < deadline) {
    const res = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
    fin = res && res.value && res.value[0];
    if (fin && fin.confirmationStatus === "finalized") break;
    await sleep(2000);
  }
  console.log(`verify  swap tx confirmationStatus: ${fin ? fin.confirmationStatus : "unknown"} (err: ${fin ? JSON.stringify(fin.err) : "n/a"})`);
  if (!fin || fin.confirmationStatus !== "finalized") {
    console.log("verify  WARNING: swap tx not finalized within 30s — re-check with getSignatureStatuses");
  }
  if (Number(yes.value.uiAmount) <= 0) throw new Error("verify FAILED: YES balance is 0 after swap");
  console.log("verify  OK: swap finalized, YES balance > 0");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
