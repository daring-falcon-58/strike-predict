// Read-only pre-swap state check (no keypair, HTTPS only).
const { Connection, PublicKey, LAMPORTS_PER_SOL } = require("@solana/web3.js");
const { AnchorProvider, Wallet, BN } = require("@anchor-lang/core");
const { getAssociatedTokenAddressSync } = require("@solana/spl-token");
const { PmAmmClient } = require("@pm-amm/sdk");
const { i80f48ToNumber, priceFromReserves } = require("@pm-amm/sdk/math");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");
const WALLET = new PublicKey("CRyH59vH3qnbwvTEEGEtuC7gpX3KsEqhEqsUQpx9Fw6C");
const MARKET = new PublicKey("B5EEPK5Xan526carRiZ2D11e98FTVoJB6y3NbNs7GBCk");

function marketState(m) {
  const now = Math.floor(Date.now() / 1000);
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const lEff = lZero * Math.sqrt(Math.max(endTs - now, 1));
  const lLast = lZero * Math.sqrt(Math.max(endTs - m.lastAccrualTs.toNumber(), 1));
  const x = i80f48ToNumber(m.reserveYes) * (lEff / lLast);
  const y = i80f48ToNumber(m.reserveNo) * (lEff / lLast);
  return { x, y, lEff, price: priceFromReserves(x, y, lEff), endTs };
}

async function main() {
  const conn = new Connection(RPC, "confirmed");
  const sol = await conn.getBalance(WALLET);
  console.log(`SOL balance: ${(sol / LAMPORTS_PER_SOL).toFixed(4)}`);
  const usdcAta = getAssociatedTokenAddressSync(USDC_MINT, WALLET);
  try {
    const u = await conn.getTokenAccountBalance(usdcAta);
    console.log(`mUSDC balance: ${u.value.uiAmount}`);
  } catch {
    console.log("mUSDC balance: 0 (no ATA)");
  }
  // Dummy provider just to build the client (no signing needed for reads).
  const dummy = new PublicKey("11111111111111111111111111111111");
  const provider = new AnchorProvider(conn, new Wallet({ publicKey: dummy, signTransaction: async (t) => t, signAllTransactions: async (t) => t }), { commitment: "confirmed" });
  const client = PmAmmClient.fromProvider(provider, PROGRAM_ID, USDC_MINT);
  const m = await client.fetchMarket(MARKET);
  if (!m) { console.log("MARKET NOT FOUND"); process.exit(1); }
  console.log(`marketId: ${m.marketId.toString()}`);
  console.log(`name: ${m.name}`);
  console.log(`endTs: ${m.endTs.toString()} (now ${Math.floor(Date.now() / 1000)}, ${m.endTs.toNumber() - Math.floor(Date.now() / 1000)}s left)`);
  console.log(`yesMint: ${m.yesMint.toBase58()}`);
  console.log(`noMint: ${m.noMint.toBase58()}`);
  const st = marketState(m);
  console.log(`YES price: ${(st.price * 100).toFixed(2)}%`);
  console.log(`reserves x(YES)=${st.x.toFixed(2)} y(NO)=${st.y.toFixed(2)} lEff=${st.lEff.toFixed(2)}`);
  const yesMint = client.yesMint(MARKET);
  const yesAta = getAssociatedTokenAddressSync(yesMint, WALLET);
  try {
    const y = await conn.getTokenAccountBalance(yesAta);
    console.log(`wallet YES balance: ${y.value.uiAmountString}`);
  } catch {
    console.log("wallet YES balance: 0 (no ATA yet)");
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
