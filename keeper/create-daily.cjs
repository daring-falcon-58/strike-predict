// create-daily.cjs — Strike keeper v1: create today's SOL + BTC daily markets
// on pm-AMM devnet, struck from Pyth on-chain prices.
//
//   node create-daily.cjs --check-only   # Pyth freshness + balances, no writes
//   node create-daily.cjs               # create today's markets (idempotent)
//   WALLET=~/.solana/strike-hackathon-keypair.json node create-daily.cjs
//
// Non-interactive: a cron runs it each morning. Exit 0 = ok (including
// "today's markets already exist"), 1 = failure.
//
// Rules (see ~/workspace/solana-perps-hackathon/PYTH-NOTES.md):
//   - SOL strike from Pyth shard 0 (fallback shard 1); BTC from shard 1
//     (fallback shard 0). Accept a feed only if publishTime is <= 10 min old.
//   - Strikes rounded: SOL nearest $1, BTC nearest $500.
//   - Each market: 24 h duration, 50 mUSDC seed, initial YES 50%.
//   - Idempotent per WIB date + asset: if the registry already lists today's
//     market for an asset, that asset is skipped (no double-create).
//   - Registry written to app/lib/markets.json (the app reads it at build
//     time); a full run record goes to keeper/runs/YYYY-MM-DD.json.
//   - Devnet ONLY. Wallet must be the Strike wallet or the script refuses.
//
// VM gotcha (Day 1): the VM's wss:// is broken, so the stock
// confirmTransaction (websocket) times out even when the tx finalized.
// The HTTPS-only confirmTransaction patch below (poll getSignatureStatuses
// over HTTPS) MUST stay — never use the stock websocket confirm from
// this VM. In a real browser the stock confirm works fine.

const fs = require("fs");
const path = require("path");
const { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");

// ---- HTTPS-only confirmTransaction (no websocket) — same as Day-1 swap.cjs ----
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rankStatus(s) {
  switch (s) {
    case "processed": return 0;
    case "confirmed": return 1;
    case "finalized": return 2;
    default: return -1;
  }
}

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
      err.name = "TimeoutError";
      throw err;
    }
    await sleep(1000);
  }
};
// ---- end patch ---------------------------------------------------------------

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET_FILE = process.env.WALLET || `${process.env.HOME}/.solana/strike-hackathon-keypair.json`;
const EXPECTED_WALLET = "CRyH59vH3qnbwvTEEGEtuC7gpX3KsEqhEqsUQpx9Fw6C";
const REGISTRY_PATH = path.join(__dirname, "..", "app", "lib", "markets.json");
const RUNS_DIR = path.join(__dirname, "runs");
const APP_URL = "https://daring-falcon-58.github.io/strike-predict/";
const REFERENCE_APP = "https://pm-amm-devnet.vercel.app";

const DURATION_SECS = 86400; // 24 h — daily markets
const DEPOSIT_USDC = 50; // mUSDC seed per market
const INITIAL_PRICE_BPS = 5000; // 50% YES
const MAX_FEED_AGE_SECS = 600; // 10-min freshness rule (same as resolution)
const MIN_SOL = 0.2;
const MIN_MUSDC = 100; // 2 markets x 50

// Pyth push-oracle PriceUpdateV2 (see PYTH-NOTES.md).
const PUSH_ORACLE_PROGRAM_ID = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const FEEDS = {
  SOL: {
    id: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
    shards: [0, 1], // shard 0 primary (fresh Dec 1), shard 1 fallback
    strikeStep: 1,
  },
  BTC: {
    id: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
    shards: [1, 0], // shard 1 primary (shard 0 stale ~94h on Dec 1), shard 0 fallback
    strikeStep: 500,
  },
};

function priceFeedPda(shardId, feedIdHex) {
  const shardBuffer = Buffer.alloc(2);
  shardBuffer.writeUint16LE(shardId, 0);
  return PublicKey.findProgramAddressSync(
    [shardBuffer, Buffer.from(feedIdHex, "hex")],
    PUSH_ORACLE_PROGRAM_ID,
  )[0];
}

// Layout: disc(8) + writeAuthority(32) + verificationLevel(1) +
// priceMessage{ feedId(32) + price(i64) + conf(u64) + exponent(i32) +
// publishTime(i64) + prevPublishTime(i64) + emaPrice(i64) + emaConf(u64) } +
// postedSlot(u64). Price = price * 10^exponent.
function decodePriceUpdate(data) {
  const price = Number(data.readBigInt64LE(73));
  const conf = Number(data.readBigUInt64LE(81));
  const expo = data.readInt32LE(89);
  const publishTime = Number(data.readBigInt64LE(93));
  return {
    price: price * Math.pow(10, expo),
    conf: conf * Math.pow(10, expo),
    expo,
    publishTime,
  };
}

async function readPyth(conn, symbol, shardId) {
  const feed = FEEDS[symbol];
  const pda = priceFeedPda(shardId, feed.id);
  const info = await conn.getAccountInfo(pda);
  if (!info) return { symbol, shardId, pda: pda.toBase58(), missing: true };
  const d = decodePriceUpdate(info.data);
  const now = Math.floor(Date.now() / 1000);
  return { symbol, shardId, pda: pda.toBase58(), ...d, age: now - d.publishTime };
}

// First shard (in priority order) whose publishTime is within the freshness
// window; logs every attempt. Throws if none is fresh.
async function pickFreshFeed(conn, symbol) {
  const attempts = [];
  for (const shardId of FEEDS[symbol].shards) {
    const r = await readPyth(conn, symbol, shardId);
    attempts.push(r);
    if (r.missing) {
      console.log(`pyth    ${symbol} shard ${shardId}: MISSING (${r.pda})`);
      continue;
    }
    console.log(
      `pyth    ${symbol} shard ${shardId}: $${r.price.toFixed(2)} (conf $${r.conf.toFixed(4)}, age ${r.age}s, pda ${r.pda})`,
    );
    if (r.age <= MAX_FEED_AGE_SECS) return r;
    console.log(`pyth    ${symbol} shard ${shardId}: STALE (age ${r.age}s > ${MAX_FEED_AGE_SECS}s) — trying next shard`);
  }
  throw new Error(
    `${symbol}: no fresh Pyth feed (tried shards ${FEEDS[symbol].shards.join(", ")}; ` +
    attempts.map((a) => `shard ${a.shardId} ${a.missing ? "missing" : `age ${a.age}s`}`).join(", ") +
    `). Refusing to strike from a stale price.`,
  );
}

function roundStrike(price, step) {
  return Math.round(price / step) * step;
}

// WIB date ("2026-12-02") + short display ("Dec 2") for market naming.
function wibToday() {
  const now = new Date();
  const dateWib = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  const display = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta", month: "short", day: "numeric",
  }).format(now);
  return { dateWib, display };
}

function loadRegistry() {
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf8"));
  } catch {
    return [];
  }
}

function saveRegistry(markets) {
  fs.mkdirSync(path.dirname(REGISTRY_PATH), { recursive: true });
  fs.writeFileSync(REGISTRY_PATH, JSON.stringify(markets, null, 2) + "\n");
}

async function balances(conn, owner) {
  const sol = (await conn.getBalance(owner)) / LAMPORTS_PER_SOL;
  const ata = getAssociatedTokenAddressSync(USDC_MINT, owner);
  let musdc = 0;
  try {
    musdc = Number((await conn.getTokenAccountBalance(ata)).value.uiAmount);
  } catch {
    musdc = 0;
  }
  return { sol, musdc };
}

async function waitFinalized(conn, sig, label) {
  const deadline = Date.now() + 60_000;
  for (;;) {
    const res = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
    const st = res && res.value && res.value[0];
    if (st && st.confirmationStatus === "finalized") {
      if (st.err) throw new Error(`${label}: tx ${sig} finalized with err ${JSON.stringify(st.err)}`);
      return st;
    }
    if (Date.now() >= deadline) throw new Error(`${label}: tx ${sig} not finalized within 60s`);
    await sleep(2000);
  }
}

async function main() {
  const checkOnly = process.argv.includes("--check-only");
  const { dateWib, display } = wibToday();
  console.log(`keeper  Strike daily-market keeper v1 — WIB ${dateWib} (${display})${checkOnly ? " [check-only]" : ""}`);

  const conn = new Connection(RPC, "confirmed");
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(WALLET_FILE, "utf8"))));
  if (kp.publicKey.toBase58() !== EXPECTED_WALLET) {
    throw new Error(`refusing: keypair pubkey ${kp.publicKey.toBase58()} != expected ${EXPECTED_WALLET}`);
  }
  console.log(`wallet  ${kp.publicKey.toBase58()}`);

  const before = await balances(conn, kp.publicKey);
  console.log(`balance before: ${before.sol.toFixed(4)} SOL · ${before.musdc} mUSDC`);

  // Fresh Pyth strikes first — fail before spending anything if stale.
  const feeds = {};
  for (const symbol of ["SOL", "BTC"]) {
    feeds[symbol] = await pickFreshFeed(conn, symbol);
  }
  const strikes = {
    SOL: roundStrike(feeds.SOL.price, FEEDS.SOL.strikeStep),
    BTC: roundStrike(feeds.BTC.price, FEEDS.BTC.strikeStep),
  };
  console.log(`strike  SOL $${strikes.SOL} (pyth $${feeds.SOL.price.toFixed(2)}) · BTC $${strikes.BTC} (pyth $${feeds.BTC.price.toFixed(2)})`);

  if (checkOnly) {
    console.log(`check   gates: SOL >= ${MIN_SOL}? ${before.sol >= MIN_SOL} · mUSDC >= ${MIN_MUSDC}? ${before.musdc >= MIN_MUSDC}`);
    console.log("check   OK — no writes performed");
    return;
  }

  if (before.sol < MIN_SOL) throw new Error(`insufficient SOL: ${before.sol.toFixed(4)} < ${MIN_SOL} (faucet or top-up needed)`);
  if (before.musdc < MIN_MUSDC) throw new Error(`insufficient mUSDC: ${before.musdc} < ${MIN_MUSDC} (faucet claim needed)`);

  const registry = loadRegistry();
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);

  const created = [];
  const skipped = [];
  for (const symbol of ["SOL", "BTC"]) {
    const existing = registry.find((m) => m.dateWib === dateWib && m.asset === symbol);
    if (existing) {
      console.log(`skip    ${symbol}: ${dateWib} market already in registry (id ${existing.id}, pda ${existing.pda})`);
      skipped.push(existing);
      continue;
    }
    const name = `${symbol} closes above $${strikes[symbol]} - ${display}`;
    if (Buffer.byteLength(name, "utf8") > 64) throw new Error(`market name too long (${name.length} bytes): ${name}`);
    console.log(`create  ${symbol}: "${name}" duration ${DURATION_SECS}s deposit ${DEPOSIT_USDC} mUSDC`);
    const { marketId, marketPda, signature } = await client.send.createMarket({
      name,
      durationSecs: DURATION_SECS,
      initialPriceBps: INITIAL_PRICE_BPS,
      depositUsdc: DEPOSIT_USDC,
    });
    console.log(`create  ${symbol}: tx ${signature}`);
    await waitFinalized(conn, signature, `${symbol} create`);
    const m = await client.fetchMarket(new PublicKey(marketPda));
    if (!m) throw new Error(`${symbol}: market ${marketPda} not found on-chain after create`);
    if (m.marketId.toString() !== marketId.toString()) {
      throw new Error(`${symbol}: on-chain marketId ${m.marketId} != returned ${marketId}`);
    }
    const endTs = m.endTs.toNumber();
    const entry = {
      pda: marketPda,
      id: marketId.toString(),
      label: `${symbol} above $${strikes[symbol]} - ${display}`,
      asset: symbol,
      strike: strikes[symbol],
      dateWib,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(endTs * 1000).toISOString(),
      createTx: signature,
      depositUsdc: DEPOSIT_USDC,
    };
    registry.push(entry);
    created.push(entry);
    console.log(`created ${symbol}: id ${entry.id} pda ${entry.pda} ends ${entry.expiresAt}`);
    console.log(`        ${REFERENCE_APP}/market/${entry.id}`);
  }

  saveRegistry(registry);
  const after = await balances(conn, kp.publicKey);
  console.log(`balance after: ${after.sol.toFixed(4)} SOL · ${after.musdc} mUSDC`);

  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const runRecord = {
    dateWib, runAt: new Date().toISOString(), checkOnly: false,
    pyth: {
      SOL: { price: feeds.SOL.price, conf: feeds.SOL.conf, age: feeds.SOL.age, shard: feeds.SOL.shardId, pda: feeds.SOL.pda },
      BTC: { price: feeds.BTC.price, conf: feeds.BTC.conf, age: feeds.BTC.age, shard: feeds.BTC.shardId, pda: feeds.BTC.pda },
    },
    strikes,
    balancesBefore: before,
    balancesAfter: after,
    created,
    skipped: skipped.map((s) => ({ asset: s.asset, id: s.id, pda: s.pda })),
  };
  fs.writeFileSync(path.join(RUNS_DIR, `${dateWib}.json`), JSON.stringify(runRecord, null, 2) + "\n");

  if (created.length === 0) {
    console.log(`done    nothing new — today's markets already exist (skipped ${skipped.length})`);
  } else {
    console.log(`done    created ${created.length} market(s); registry ${REGISTRY_PATH} updated`);
    console.log(`        app: ${APP_URL} (rebuild + deploy to list them)`);
  }
}

if (require.main === module) {
  main().catch((e) => {
    console.error(`keeper  FAILED: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { roundStrike, wibToday, decodePriceUpdate, priceFeedPda, loadRegistry, FEEDS };
