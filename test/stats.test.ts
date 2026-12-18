import { test } from "node:test";
import assert from "node:assert/strict";
import type { Ad } from "../src/types.js";
import { filterByReputation, histogram, median, quantile, removeOutliers, spread, summarize } from "../src/stats.js";

const ad = (price: number, available = 10, advertiser: Partial<Ad["advertiser"]> = {}): Ad => ({
  id: String(price) + Math.random(),
  price,
  available,
  minFiat: 0,
  maxFiat: Infinity,
  methods: [],
  advertiser: { name: "x", merchant: false, monthOrders: 50, completion: 0.99, ...advertiser },
});

test("quantile interpolates", () => {
  assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
  assert.equal(quantile([1, 2, 3], 0), 1);
  assert.equal(quantile([1, 2, 3], 1), 3);
  assert.ok(Number.isNaN(quantile([], 0.5)));
});

test("median handles odd, even and unsorted input", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("removeOutliers drops lowball tails and far-off ads, keeps order", () => {
  // Sell side: best-first means highest first, with a long lowball tail.
  const ads = [1740, 1739, 1738, 1737, 1735, 1730, 1725, 1720, 1000, 800, 496].map((p) => ad(p));
  const { kept, removed } = removeOutliers(ads, { band: 5 });
  assert.deepEqual(kept.map((a) => a.price), [1740, 1739, 1738, 1737, 1735, 1730, 1725, 1720]);
  assert.deepEqual(removed.map((a) => a.price), [1000, 800, 496]);
});

test("removeOutliers leaves tiny books alone", () => {
  const ads = [ad(1), ad(100)];
  assert.equal(removeOutliers(ads).kept.length, 2);
});

test("summarize: best follows side order, VWAP weights by liquidity", () => {
  const buy = [ad(100, 1), ad(101, 1), ad(102, 8)];
  const s = summarize(buy, { side: "BUY" });
  assert.equal(s.best, 100);
  assert.equal(s.median, 101);
  assert.equal(s.count, 3);
  assert.equal(s.liquidity, 10);
  assert.ok(Math.abs(s.vwap - (100 + 101 + 816) / 10) < 1e-9);

  const sell = [ad(99), ad(98), ad(97)];
  assert.equal(summarize(sell, { side: "SELL" }).best, 99);
});

test("summarize with trim off counts every ad", () => {
  const ads = [100, 100, 100, 100, 100, 100, 100, 100, 5].map((p) => ad(p));
  assert.equal(summarize(ads, { trim: true }).outliers, 1);
  assert.equal(summarize(ads, { trim: false }).count, 9);
});

test("summarize of an empty book is NaN, not a crash", () => {
  const s = summarize([], { side: "BUY" });
  assert.equal(s.count, 0);
  assert.ok(Number.isNaN(s.best));
});

test("spread is ask minus bid", () => {
  const sp = spread({ best: 102 }, { best: 98 });
  assert.ok(sp);
  assert.equal(sp.abs, 4);
  assert.equal(sp.mid, 100);
  assert.equal(sp.pct, 4);
  assert.equal(spread({ best: NaN }, { best: 1 }), null);
  assert.equal(spread(null, { best: 1 }), null);
});

test("histogram puts every value in a bucket", () => {
  const h = histogram([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
  assert.equal(h.reduce((a, b) => a + b, 0), 10);
  assert.deepEqual(histogram([5, 5, 5], 4), [0, 0, 3, 0]);
});

test("filterByReputation", () => {
  const ads = [ad(1, 1, { monthOrders: 5, completion: 0.8 }), ad(2, 1, { monthOrders: 500, completion: 0.99 })];
  assert.equal(filterByReputation(ads, { minOrders: 100 }).length, 1);
  assert.equal(filterByReputation(ads, { minCompletion: 95 }).length, 1);
  assert.equal(filterByReputation(ads, {}).length, 2);
});
