import { test } from "node:test";
import assert from "node:assert/strict";
import { ago, compact, num, renderMarket, sparkline, toCSV } from "../src/render.js";
import { marketReport } from "../src/agent.js";
import { summarize, spread } from "../src/stats.js";
import type { Ad, Market } from "../src/types.js";

const ad = (price: number, name = "seller, \"quoted\""): Ad => ({
  id: `id${price}`,
  price,
  available: 50,
  minFiat: 1000,
  maxFiat: 50000,
  methods: ["Mercadopago", "Uala"],
  advertiser: { name, merchant: true, monthOrders: 120, completion: 0.995 },
});

function market(): Market {
  const buyAds = [100, 101, 102, 103].map((p) => ad(p));
  const sellAds = [99, 98, 97].map((p) => ad(p));
  const buy = { ads: buyAds, total: 4, stats: summarize(buyAds, { side: "BUY" }) };
  const sell = { ads: sellAds, total: 3, stats: summarize(sellAds, { side: "SELL" }) };
  return { asset: "USDT", fiat: "ARS", at: "2026-12-18T20:00:00Z", buy, sell, spread: spread(buy.stats, sell.stats) };
}

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");

test("num picks sensible decimals", () => {
  assert.equal(num(1740.5), "1,740.50");
  assert.equal(num(80399810.55), "80,399,811");
  assert.equal(num(1.0234), "1.023");
  assert.equal(num(0.935), "0.9350");
  assert.equal(num(NaN), "—");
});

test("compact and ago", () => {
  assert.equal(compact(983900), "983.9K");
  assert.equal(compact(0.0019), "0.0019");
  assert.equal(ago(30_000), "just now");
  assert.equal(ago(5 * 60_000), "5 min ago");
  assert.equal(ago(3 * 3_600_000), "3h ago");
});

test("sparkline has one char per bin", () => {
  assert.equal([...sparkline([1, 2, 3, 3, 3], 10)].length, 10);
});

test("renderMarket shows both sides, spread, change and top ads", () => {
  const out = plain(
    renderMarket(market(), {
      version: "2.0.0",
      filters: "any payment method",
      previous: { buy: { median: 100 }, sell: { median: 99 } },
      previousLabel: "2h ago",
      top: 2,
      cols: 120,
    })
  );
  assert.match(out, /You buy USDT\s+You sell USDT/);
  assert.match(out, /Best price\s+100\.00\s+99\.00/);
  assert.match(out, /Spread\s+1\.00 ARS/);
  assert.match(out, /Since 2h ago\s+▲ \+1\.50%/);
  assert.match(out, /Best 2 ads to buy USDT/);
  assert.match(out, /Mercadopago, Uala/);
});

test("renderMarket explains an empty book", () => {
  const m = market();
  m.buy = { ads: [], total: 0, stats: summarize([], { side: "BUY" }) };
  m.sell = { ads: [], total: 0, stats: summarize([], { side: "SELL" }) };
  assert.match(plain(renderMarket(m, { filters: "" })), /No ads match/);
});

test("marketReport: stable, compact and valid JSON", () => {
  const m = market();
  m.sell!.stats.vwap = NaN;
  const d = JSON.parse(JSON.stringify(marketReport(m, { top: 1, methods: true })));
  assert.equal(d.schemaVersion, 1);
  assert.equal(d.buy.topAds.length, 1);
  assert.equal(d.buy.best, 100);
  assert.equal(d.buy.topAds[0].advertiser.completionPct, 99.5);
  assert.deepEqual(d.buy.topAds[0].flags, []);
  assert.equal(d.sell.vwap, null); // NaN is not JSON
  assert.equal(d.spread.abs, 1);
  assert.ok(Array.isArray(d.byMethod));
  assert.match(d.legend.buy, /what you pay/);
});

test("toCSV escapes quotes and commas", () => {
  const lines = toCSV(market()).split("\n");
  assert.equal(lines.length, 1 + 4 + 3);
  assert.match(lines[1] ?? "", /^BUY,100,50,1000,50000,"seller, ""quoted""",true,120,0.995,Mercadopago\|Uala,id100$/);
});
