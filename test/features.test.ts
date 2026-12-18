import { test } from "node:test";
import assert from "node:assert/strict";
import { byMethod, quoteAds, riskFlags, summarize } from "../src/stats.js";
import { renderByMethod, renderMarket, renderQuote } from "../src/render.js";
import { fetchFx } from "../src/fx.js";
import { disableStore } from "../src/store.js";
import type { Ad, Market, Side } from "../src/types.js";
import { parseAmount } from "../src/cli.js";

disableStore();

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const ad = (
  price: number,
  { methods = ["MercadoPagoNew"], min = 1000, max = 100000, available = 100, orders = 50, completion = 0.99, name = "trader" } = {}
): Ad => ({
  id: `${price}-${methods.join()}-${name}`,
  price,
  available,
  minFiat: min,
  maxFiat: max,
  methodIds: methods,
  methods: methods.map((m) => `${m} name`),
  advertiser: { name, merchant: false, monthOrders: orders, completion },
});

test("parseAmount understands separators and k/m suffixes", () => {
  assert.equal(parseAmount("500000"), 500000);
  assert.equal(parseAmount("500_000"), 500000);
  assert.equal(parseAmount("500,000"), 500000);
  assert.equal(parseAmount("500k"), 500000);
  assert.equal(parseAmount("1.5M"), 1500000);
  assert.equal(parseAmount("12.5"), 12.5);
  assert.ok(Number.isNaN(parseAmount("abc")));
  assert.ok(Number.isNaN(parseAmount("5kk")));
});

test("quoteAds: buying with fiat respects limits and availability", () => {
  const ads = [
    ad(100, { min: 1000, max: 5000 }), // fits: 3000 / 100 = 30 ≤ 100
    ad(99, { min: 5000, max: 9000 }), // minimum too high
    ad(101, { available: 10 }), // 29.7 > 10 available
    ad(102),
  ];
  const q = quoteAds(ads, { side: "BUY", amount: 3000 });
  assert.deepEqual(q.map((x) => x.ad.price), [100, 102]);
  assert.equal(q[0]?.receive, 30);
});

test("quoteAds: selling crypto checks the fiat it converts to", () => {
  const ads = [ad(100, { max: 4000 }), ad(98), ad(99, { available: 5 })];
  const q = quoteAds(ads, { side: "SELL", amount: 50 }); // 5,000 fiat
  assert.deepEqual(q.map((x) => x.ad.price), [98]);
  assert.equal(q[0]?.receive, 4900);
});

test("byMethod: best per method per side, counted once per ad and method", () => {
  const buy = [ad(100, { methods: ["MP", "UALA"] }), ad(101, { methods: ["MP"] }), ad(102, { methods: ["BANK"] })];
  const sell = [ad(99, { methods: ["UALA"] }), ad(98, { methods: ["MP"] })];
  const rows = byMethod(buy, sell, { trim: false });
  const mp = rows.find((r) => r.id === "MP");
  assert.ok(mp);
  assert.deepEqual(mp.buy, { best: 100, count: 2 });
  assert.deepEqual(mp.sell, { best: 98, count: 1 });
  assert.equal(mp.spread, 2);
  assert.equal(rows[0]?.id, "MP"); // most ads first
  assert.equal(rows.find((r) => r.id === "BANK")?.sell, null);
});

test("riskFlags", () => {
  assert.deepEqual(riskFlags(ad(100), { anchor: 100 }), []);
  assert.deepEqual(riskFlags(ad(80), { anchor: 100, band: 5 }), ["price far from the market"]);
  assert.deepEqual(riskFlags(ad(100, { orders: 3, completion: 0.8 }), { anchor: 100 }), ["few orders", "low completion"]);
});

function market(buyAds: Ad[], sellAds: Ad[]): Market {
  const buy = { ads: buyAds, total: buyAds.length, stats: summarize(buyAds, { side: "BUY" }) };
  const sell = { ads: sellAds, total: sellAds.length, stats: summarize(sellAds, { side: "SELL" }) };
  return { asset: "USDT", fiat: "ARS", at: "2026-12-18T20:00:00Z", buy, sell, spread: null };
}

test("ads table fits 80 columns and flags risky ads", () => {
  const buys = [ad(1742, { name: "a-very-long-advertiser-name", methods: ["A", "B", "C", "D"] }), ad(1743, { orders: 2 }), ad(1744), ad(1745)];
  const m = market(buys, [ad(1740), ad(1739), ad(1738)]);
  const out = plain(renderMarket(m, { filters: "", cols: 80, top: 3 }));
  for (const line of out.split("\n")) assert.ok([...line].length <= 80, `too wide (${[...line].length}): ${line}`);
  assert.match(out, /⚠ check before trading: few orders/);
});

test("market view shows dollar rates and the gap for stablecoins", () => {
  const m = market([ad(1742), ad(1743), ad(1744)], [ad(1740), ad(1739), ad(1738)]);
  const fx = { rates: [{ name: "Official", rate: 1650 }, { name: "MEP", rate: 1661.3 }], reference: "MEP" };
  const out = plain(renderMarket(m, { filters: "", fx, top: 0 }));
  assert.match(out, /Dollar\s+Official 1,650 · MEP 1,661/);
  assert.match(out, /P2P vs MEP\s+buy \+4\.9% · sell \+4\.7%/);
});

test("renderByMethod lists methods and points out negative spreads", () => {
  const m = market([ad(100, { methods: ["X"] })], [ad(101, { methods: ["X"] })]);
  const out = plain(renderByMethod(m, byMethod(m.buy?.ads, m.sell?.ads, { trim: false })));
  assert.match(out, /X name\s+100\.00\s+1\s+101\.00\s+1\s+-1\.00 ⇄/);
  assert.match(out, /Negative spread/);
});

test("renderQuote: best ad, comparison with the median, empty case", () => {
  const buys = [ad(100), ad(101), ad(102)];
  const m = market(buys, []);
  const q = { side: "BUY" as Side, amount: 5000, have: "ARS", get: "USDT", band: 5 };
  const out = plain(renderQuote(m, q, quoteAds(buys, q), { filters: "", top: 2 }));
  assert.match(out, /5,000 ARS → USDT/);
  assert.match(out, /You get\s+50\.00 USDT at 100\.00 ARS\/USDT/);
  assert.match(out, /At the median\s+49\.50 USDT/);
  assert.match(plain(renderQuote(m, q, [], { filters: "" })), /No ad takes that amount/);
});

test("fetchFx picks the rates and survives failures", async () => {
  const rows = [
    { casa: "oficial", venta: 1650 },
    { casa: "bolsa", venta: 1661.3 },
    { casa: "contadoconliqui", venta: 1748.2 },
    { casa: "blue", venta: 1690 },
  ];
  const fx = await fetchFx("ARS", { fetchImpl: async () => ({ ok: true, json: async () => rows }) as unknown as Response });
  assert.ok(fx);
  assert.deepEqual(fx.rates.map((r) => r.name), ["Official", "MEP", "CCL", "Blue"]);
  assert.equal(fx.reference, "MEP");
  assert.equal(await fetchFx("ARS", { fetchImpl: async () => { throw new Error("offline"); } }), null);
  assert.equal(await fetchFx("EUR"), null);
});
