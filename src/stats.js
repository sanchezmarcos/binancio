// Pure statistics over P2P ads. No I/O.

/** Linear-interpolated quantile of a sorted ascending array. */
export function quantile(sorted, q) {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export const median = (values) => quantile([...values].sort((a, b) => a - b), 0.5);

/**
 * Keep the ads that make up the real market. P2P books carry long tails of
 * lowball bids and the odd ad far ahead of the pack; both skew averages.
 * The anchor is the median of the `anchorSize` best ads, and only ads within
 * `band` percent of it count. `ads` must be ordered best-first.
 */
export function removeOutliers(ads, { band = 5, anchorSize = 20 } = {}) {
  if (ads.length < 3) return { kept: ads, removed: [], anchor: median(ads.map((a) => a.price)) };
  const anchor = median(ads.slice(0, anchorSize).map((a) => a.price));
  const kept = [];
  const removed = [];
  for (const ad of ads) (Math.abs(ad.price - anchor) / anchor <= band / 100 ? kept : removed).push(ad);
  return { kept, removed, anchor };
}

/**
 * Summarize one side of a market.
 * `ads` must already be ordered best-first (as fetchAds returns them).
 */
export function summarize(ads, { side, trim = true, band = 5 } = {}) {
  const { kept, removed } = trim ? removeOutliers(ads, { band }) : { kept: ads, removed: [] };
  const prices = kept.map((a) => a.price).sort((a, b) => a - b);
  const liquidity = kept.reduce((s, a) => s + a.available, 0);
  const vwap = liquidity > 0 ? kept.reduce((s, a) => s + a.price * a.available, 0) / liquidity : NaN;
  const best = kept[0]?.price ?? NaN;
  const worst = kept.at(-1)?.price ?? NaN;
  return {
    side,
    count: kept.length,
    outliers: removed.length,
    best,
    worst,
    min: prices[0] ?? NaN,
    max: prices.at(-1) ?? NaN,
    p10: quantile(prices, 0.1),
    p25: quantile(prices, 0.25),
    median: quantile(prices, 0.5),
    p75: quantile(prices, 0.75),
    p90: quantile(prices, 0.9),
    vwap,
    liquidity, // crypto units on offer
    liquidityFiat: kept.reduce((s, a) => s + a.price * a.available, 0),
    merchants: kept.filter((a) => a.advertiser.merchant).length,
  };
}

/** Spread between the best price to buy (ask) and the best to sell (bid). */
export function spread(buy, sell) {
  if (!buy || !sell || !Number.isFinite(buy.best) || !Number.isFinite(sell.best)) return null;
  const abs = buy.best - sell.best;
  const mid = (buy.best + sell.best) / 2;
  return { abs, pct: (abs / mid) * 100, mid };
}

/** Bucket prices into `bins` counts between min and max, for a sparkline. */
export function histogram(values, bins = 24) {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const counts = new Array(bins).fill(0);
  if (max === min) {
    counts[Math.floor(bins / 2)] = values.length;
    return counts;
  }
  for (const v of values) counts[Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins))]++;
  return counts;
}

/** Keep ads whose advertiser meets the reputation filters. */
export function filterByReputation(ads, { minOrders = 0, minCompletion = 0 } = {}) {
  return ads.filter(
    (a) =>
      a.advertiser.monthOrders >= minOrders &&
      (minCompletion <= 0 || (a.advertiser.completion ?? 0) * 100 >= minCompletion)
  );
}
