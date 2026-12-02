// test-pure.cjs — offline unit test for the keeper's pure logic.
// No RPC, no keypair, no writes. Run: node test-pure.cjs
// Validates: Pyth PDA derivation against the Day-1-verified PDAs,
// PriceUpdateV2 decoding against a synthetic account, strike rounding,
// WIB date formatting, and registry loading.
const assert = require("assert");
const { roundStrike, wibToday, decodePriceUpdate, priceFeedPda, loadRegistry } = require("./create-daily.cjs");

let n = 0;
function check(name, fn) {
  fn();
  n++;
  console.log(`ok ${n} - ${name}`);
}

// 1. PDA derivation matches the Day-1-verified PDAs (offline, no RPC).
check("SOL shard 0 PDA", () => {
  assert.strictEqual(
    priceFeedPda(0, "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d").toBase58(),
    "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
  );
});
check("BTC shard 1 PDA", () => {
  assert.strictEqual(
    priceFeedPda(1, "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43").toBase58(),
    "CQanas4srymHLigVyu56ynJhKZzKYJvBa45VAsTgXSvM",
  );
});
check("BTC shard 0 PDA", () => {
  assert.strictEqual(
    priceFeedPda(0, "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43").toBase58(),
    "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo",
  );
});

// 2. PriceUpdateV2 decode: synthetic account, SOL $72.9999 expo -8,
//    conf $0.026, publishTime 1796000000.
check("decode PriceUpdateV2", () => {
  const buf = Buffer.alloc(133);
  buf.writeBigInt64LE(7299990000n, 73); // price raw (72.9999 * 1e8)
  buf.writeBigUInt64LE(2600000n, 81); // conf raw (0.026 * 1e8)
  buf.writeInt32LE(-8, 89); // exponent
  buf.writeBigInt64LE(1796000000n, 93); // publishTime
  const d = decodePriceUpdate(buf);
  assert.ok(Math.abs(d.price - 72.9999) < 1e-6, `price ${d.price}`);
  assert.ok(Math.abs(d.conf - 0.026) < 1e-6, `conf ${d.conf}`);
  assert.strictEqual(d.expo, -8);
  assert.strictEqual(d.publishTime, 1796000000);
});

// 3. Strike rounding.
check("strike rounding", () => {
  assert.strictEqual(roundStrike(72.9999, 1), 73);
  assert.strictEqual(roundStrike(72.4, 1), 72);
  assert.strictEqual(roundStrike(60303.6, 500), 60500);
  assert.strictEqual(roundStrike(60100, 500), 60000);
  assert.strictEqual(roundStrike(60249, 500), 60000);
  assert.strictEqual(roundStrike(60251, 500), 60500);
});

// 4. WIB date formatting.
check("WIB date", () => {
  const { dateWib, display } = wibToday();
  assert.match(dateWib, /^\d{4}-\d{2}-\d{2}$/, dateWib);
  assert.match(display, /^[A-Z][a-z]{2} \d{1,2}$/, display);
  console.log(`    (today WIB: ${dateWib}, display: ${display})`);
});

// 5. Registry loads; gate market present, no Dec-2 markets yet.
check("registry load", () => {
  const reg = loadRegistry();
  assert.ok(Array.isArray(reg) && reg.length >= 1, "registry non-empty");
  const gate = reg.find((m) => m.asset === "GATE" && m.dateWib === "2026-12-01");
  assert.ok(gate, "gate market in registry");
  assert.strictEqual(gate.id, "245017332142908");
  assert.strictEqual(gate.pda, "3J6ioSP5iTfF8a8VG9fUyffEbXbxGWn1Zj68SkDa8J2U");
  const { dateWib } = wibToday();
  assert.strictEqual(reg.find((m) => m.dateWib === dateWib && m.asset === "SOL"), undefined);
  assert.strictEqual(reg.find((m) => m.dateWib === dateWib && m.asset === "BTC"), undefined);
});

console.log(`\n${n} pure-logic checks passed (offline, no RPC)`);
