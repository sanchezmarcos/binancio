// Shapes shared across modules. Public: they are part of the library's types.

/** "BUY": the person buys the crypto (lower is better). "SELL": they sell it (higher is better). */
export type Side = "BUY" | "SELL";

export interface Advertiser {
  id?: string;
  name: string;
  merchant: boolean;
  /** Completed orders in the last 30 days. */
  monthOrders: number;
  /** Completion rate over the last 30 days, 0..1. */
  completion: number | null;
  /** Positive feedback rate, 0..1. */
  positive?: number | null;
}

/** One P2P ad, as `normalizeAd` returns it. */
export interface Ad {
  id: string;
  price: number;
  /** Crypto on offer. */
  available: number;
  minFiat: number;
  maxFiat: number;
  /** Display names, in the same order as `methodIds`. */
  methods: string[];
  /** Binance identifiers. */
  methodIds?: string[];
  payTimeMinutes?: number | null;
  advertiser: Advertiser;
}

export interface SideStats {
  side?: Side;
  /** Reference price for the market: median of the best ads. */
  anchor: number;
  count: number;
  outliers: number;
  best: number;
  worst: number;
  min: number;
  max: number;
  p10: number;
  p25: number;
  median: number;
  p75: number;
  p90: number;
  vwap: number;
  /** Crypto units on offer. */
  liquidity: number;
  liquidityFiat: number;
  merchants: number;
}

export interface Spread {
  abs: number;
  pct: number;
  mid: number;
}

export interface FxRate {
  name: string;
  rate: number;
}

export interface Fx {
  rates: FxRate[];
  /** Name of the rate P2P is compared against. */
  reference: string;
}

export interface MarketSide {
  ads: Ad[];
  /** Ads Binance reports for the query, before filters. */
  total: number;
  stats: SideStats;
}

export interface Market {
  asset: string;
  fiat: string;
  /** ISO timestamp of the fetch. */
  at: string;
  buy: MarketSide | null;
  sell: MarketSide | null;
  spread: Spread | null;
  fx?: Fx | null;
}

export interface Fiat {
  code: string;
  symbol: string;
}

export interface Asset {
  code: string;
  name?: string;
}

export interface PayMethod {
  id: string;
  name: string;
}
