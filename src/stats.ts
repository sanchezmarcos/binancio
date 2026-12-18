// Pure statistics over P2P ads. No I/O.

import type { Ad, Side, SideStats, Spread } from "./types.js";

/** Linear-interpolated quantile of a sorted ascending array. */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export const median = (values: readonly number[]): number => quantile([...values].sort((a, b) => a - b), 0.5);

/**
 * Keep the ads that make up the real market. P2P books carry long tails of
 * lowball bids and the odd ad far ahead of the pack; both skew averages.
 * The anchor is the median of the `anchorSize` best ads, and only ads within
 * `band` percent of it count. `ads` must be ordered best-first.
 */
export function removeOutliers<T extends Pick<Ad, "price">>(
  ads: T[],
  { band = 5, anchorSize = 20 }: { band?: number; anchorSize?: number } = {}
): { kept: T[]; removed: T[]; anchor: number } {
  if (ads.length < 3) return { kept: ads, removed: [], anchor: median(ads.map((a) => a.price)) };
  const anchor = median(ads.slice(0, anchorSize).map((a) => a.price));
  const kept: T[] = [];
  const removed: T[] = [];
  for (const ad of ads) (Math.abs(ad.price - anchor) / anchor <= band / 100 ? kept : removed).push(ad);
  return { kept, removed, anchor };
}

/**
 * Summarize one side of a market.
 * `ads` must already be ordered best-first (as fetchAds returns them).
 */
export function summarize(ads: Ad[], { side, trim = true, band = 5 }: { side?: Side; trim?: boolean; band?: number } = {}): SideStats {
  const split = removeOutliers(ads, { band });
  const { kept, removed } = trim ? split : { kept: ads, removed: [] };
  const prices = kept.map((a) => a.price).sort((a, b) => a - b);
  const liquidity = kept.reduce((s, a) => s + a.available, 0);
  const vwap = liquidity > 0 ? kept.reduce((s, a) => s + a.price * a.available, 0) / liquidity : NaN;
  const best = kept[0]?.price ?? NaN;
  const worst = kept.at(-1)?.price ?? NaN;
  return {
    side,
    anchor: split.anchor, // reference price for the market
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
export function spread(buy: Pick<SideStats, "best"> | null | undefined, sell: Pick<SideStats, "best"> | null | undefined): Spread | null {
  if (!buy || !sell || !Number.isFinite(buy.best) || !Number.isFinite(sell.best)) return null;
  const abs = buy.best - sell.best;
  const mid = (buy.best + sell.best) / 2;
  return { abs, pct: (abs / mid) * 100, mid };
}

/** Bucket prices into `bins` counts between min and max, for a sparkline. */
export function histogram(values: readonly number[], bins = 24): number[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const counts: number[] = new Array(bins).fill(0);
  if (max === min) {
    counts[Math.floor(bins / 2)] = values.length;
    return counts;
  }
  for (const v of values) counts[Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins))]!++;
  return counts;
}

/** Keep ads whose advertiser meets the reputation filters. */
export function filterByReputation(ads: Ad[], { minOrders = 0, minCompletion = 0 }: { minOrders?: number; minCompletion?: number } = {}): Ad[] {
  return ads.filter(
    (a) =>
      a.advertiser.monthOrders >= minOrders &&
      (minCompletion <= 0 || (a.advertiser.completion ?? 0) * 100 >= minCompletion)
  );
}

/**
 * Why an ad deserves a second look, if it does: price far from the market,
 * an advertiser with little history, or a poor completion rate.
 */
export function riskFlags(ad: Ad, { anchor, band = 5 }: { anchor?: number; band?: number } = {}): string[] {
  const flags: string[] = [];
  if (anchor != null && Number.isFinite(anchor) && Math.abs(ad.price - anchor) / anchor > band / 100) flags.push("price far from the market");
  if (ad.advertiser.monthOrders < 10) flags.push("few orders");
  if (ad.advertiser.completion != null && ad.advertiser.completion < 0.9) flags.push("low completion");
  return flags;
}

export interface MethodSide {
  best: number;
  count: number;
}

export interface MethodRow {
  id: string;
  name: string;
  buy: MethodSide | null;
  sell: MethodSide | null;
  /** Best buy minus best sell for this method; negative means a crossed book. */
  spread: number | null;
}

/**
 * Best price and ad count per payment method on each side. Ads list every
 * method they accept, so one ad counts under each. Off-market ads are left out.
 */
export function byMethod(buyAds: Ad[] = [], sellAds: Ad[] = [], { band = 5, trim = true }: { band?: number; trim?: boolean } = {}): MethodRow[] {
  const rows = new Map<string, MethodRow>();
  const add = (ads: Ad[], key: "buy" | "sell") => {
    const kept = trim ? removeOutliers(ads, { band }).kept : ads;
    for (const ad of kept) {
      (ad.methodIds ?? []).forEach((id, i) => {
        const row = rows.get(id) ?? { id, name: ad.methods[i] ?? id, buy: null, sell: null, spread: null };
        // Ads come best-first, so the first one seen per method is its best.
        const side = (row[key] ??= { best: ad.price, count: 0 });
        side.count++;
        rows.set(id, row);
      });
    }
  };
  add(buyAds, "buy");
  add(sellAds, "sell");
  return [...rows.values()]
    .map((r) => ({ ...r, spread: r.buy && r.sell ? r.buy.best - r.sell.best : null }))
    .sort((a, b) => (b.buy?.count ?? 0) + (b.sell?.count ?? 0) - ((a.buy?.count ?? 0) + (a.sell?.count ?? 0)));
}

export interface QuoteMatch {
  ad: Ad;
  /** Crypto received when buying, fiat received when selling. */
  receive: number;
}

/**
 * Ads that can fill an order of `amount`, with what each one gives back.
 * side "BUY": you pay `amount` fiat and receive crypto.
 * side "SELL": you hand over `amount` crypto and receive fiat.
 * Returns the matching ads ordered by what you receive, most first.
 */
export function quoteAds(ads: Ad[], { side, amount }: { side: Side; amount: number }): QuoteMatch[] {
  const out: QuoteMatch[] = [];
  for (const ad of ads) {
    const fiat = side === "BUY" ? amount : amount * ad.price;
    const crypto = side === "BUY" ? amount / ad.price : amount;
    if (fiat < ad.minFiat || fiat > ad.maxFiat || crypto > ad.available + 1e-9) continue;
    out.push({ ad, receive: side === "BUY" ? crypto : fiat });
  }
  return out.sort((a, b) => b.receive - a.receive);
}
