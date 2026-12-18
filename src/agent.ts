// Machine-readable results shared by `--json` and the MCP server, so an agent
// gets the same shape whichever way it calls Binancio. Bump SCHEMA_VERSION on
// any breaking change to these objects.

import { getMarket, listFiats, resolvePayMethods } from "./market.js";
import { byMethod, quoteAds, riskFlags, type MethodRow, type QuoteMatch } from "./stats.js";
import { BinancioError } from "./errors.js";
import type { Ad, Fx, Market, MarketSide, Side, Spread } from "./types.js";

export { BinancioError };

export const SCHEMA_VERSION = 1;

// Only used to tell which argument is the crypto; any asset Binance lists still works.
export const CRYPTO: ReadonlySet<string> = new Set(["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "SOL", "XRP", "DOGE", "ADA", "TRX", "TON", "DAI", "WLD", "TRUMP"]);

const LEGEND = {
  buy: "Ads where you buy the asset. Prices are what you pay in fiat per unit; lower is better for you.",
  sell: "Ads where you sell the asset. Prices are what you receive in fiat per unit; higher is better for you.",
  spread: "Best buy price minus best sell price. Negative means the book is crossed, usually because the two ads want different payment methods or amounts.",
  stats: "best is the first ad Binance shows. median, vwap and the percentiles leave out off-market ads (beyond `band` % of the top of the book). Prices move by the minute.",
};

/** What a person or agent typed: any case, either order, payment method names. */
export interface LooseQuery {
  asset?: string;
  fiat?: string;
  side?: string;
  payMethods?: string[];
  amount?: number;
  merchantsOnly?: boolean;
  minOrders?: number;
  minCompletion?: number;
  trim?: boolean;
  band?: number;
  fx?: boolean;
}

/** A market query with every default filled in. */
export interface Query {
  asset: string;
  fiat: string;
  side: Side | "BOTH";
  /** Binance identifiers. */
  payMethods: string[];
  amount: number | undefined;
  merchantsOnly: boolean;
  minOrders: number;
  minCompletion: number;
  trim: boolean;
  band: number;
  fx: boolean;
}

const isSide = (s: string): s is Side | "BOTH" => s === "BUY" || s === "SELL" || s === "BOTH";

/**
 * Build a market query from loose input (what a person or agent typed):
 * case-insensitive codes, either order, payment method names.
 */
export async function buildQuery(input: LooseQuery): Promise<{ query: Query; payNames: string[] }> {
  let asset = input.asset?.toUpperCase();
  let fiat = input.fiat?.toUpperCase();
  if (!asset || !fiat) throw new BinancioError("missing_market", "Say which market, e.g. asset USDT and fiat ARS.");
  if (CRYPTO.has(fiat) && !CRYPTO.has(asset)) [asset, fiat] = [fiat, asset];
  const side = input.side ? String(input.side).toUpperCase() : "BOTH";
  if (!isSide(side)) throw new BinancioError("bad_side", "side must be BUY, SELL or BOTH.");
  const pay = await resolvePayMethods(fiat, input.payMethods ?? []);
  return {
    query: {
      asset,
      fiat,
      side,
      payMethods: pay.map((m) => m.id),
      amount: input.amount || undefined,
      merchantsOnly: Boolean(input.merchantsOnly),
      minOrders: input.minOrders ?? 0,
      minCompletion: input.minCompletion ?? 0,
      trim: input.trim !== false,
      band: input.band ?? 5,
      fx: input.fx !== false,
    },
    payNames: pay.map((m) => m.name),
  };
}

export interface AdView {
  id: string;
  price: number;
  available: number;
  minFiat: number;
  maxFiat: number;
  methods: string[];
  advertiser: { name: string; merchant: boolean; ordersLast30d: number; completionPct: number | null };
  flags: string[];
}

/** Compact, flat view of an ad for agents. */
export function adView(ad: Ad, { anchor, band }: { anchor?: number; band?: number } = {}): AdView {
  return {
    id: ad.id,
    price: ad.price,
    available: ad.available,
    minFiat: ad.minFiat,
    maxFiat: ad.maxFiat,
    methods: ad.methods,
    advertiser: {
      name: ad.advertiser.name,
      merchant: ad.advertiser.merchant,
      ordersLast30d: ad.advertiser.monthOrders,
      completionPct: ad.advertiser.completion == null ? null : Math.round(ad.advertiser.completion * 1000) / 10,
    },
    flags: riskFlags(ad, { anchor, band }),
  };
}

export interface SideView {
  best: number | null;
  median: number | null;
  vwap: number | null;
  p10: number | null;
  p90: number | null;
  min: number | null;
  max: number | null;
  ads: number;
  offMarketAds: number;
  merchants: number;
  liquidity: number;
  liquidityFiat: number;
  topAds: AdView[];
}

function sideView(s: MarketSide | null, { top, band }: { top: number; band: number }) {
  if (!s) return null;
  const { stats } = s;
  return {
    best: stats.best,
    median: stats.median,
    vwap: stats.vwap,
    p10: stats.p10,
    p90: stats.p90,
    min: stats.min,
    max: stats.max,
    ads: stats.count,
    offMarketAds: stats.outliers,
    merchants: stats.merchants,
    liquidity: stats.liquidity,
    liquidityFiat: stats.liquidityFiat,
    topAds: s.ads.slice(0, top).map((a) => adView(a, { anchor: stats.anchor, band })),
  };
}

/**
 * NaN and Infinity are not JSON; turn them into null. The result type is the
 * JSON an agent receives, which is why report numbers are typed `number | null`.
 */
const clean = <T>(value: unknown): T =>
  JSON.parse(JSON.stringify(value, (_k, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? null : v))) as T;

export interface MarketReport {
  schemaVersion: number;
  source: "Binance P2P";
  at: string;
  asset: string;
  fiat: string;
  query?: Query;
  buy: SideView | null;
  sell: SideView | null;
  spread: Spread | null;
  fx: Fx | null;
  byMethod?: MethodRow[];
  legend: typeof LEGEND;
}

/** JSON report of a market fetched with getMarket. */
export function marketReport(
  m: Market,
  { query, top = 5, methods = false, methodRows = 20 }: { query?: Query; top?: number; methods?: boolean; methodRows?: number } = {}
): MarketReport {
  const band = query?.band ?? 5;
  return clean({
    schemaVersion: SCHEMA_VERSION,
    source: "Binance P2P",
    at: m.at,
    asset: m.asset,
    fiat: m.fiat,
    query,
    buy: sideView(m.buy, { top, band }),
    sell: sideView(m.sell, { top, band }),
    spread: m.spread,
    fx: m.fx ?? null,
    ...(methods ? { byMethod: byMethod(m.buy?.ads, m.sell?.ads, { band, trim: query?.trim !== false }).slice(0, methodRows) } : {}),
    legend: LEGEND,
  });
}

/** Fetch a market and return its JSON report. */
export async function marketTool(input: LooseQuery, { top = 5, methods = false }: { top?: number; methods?: boolean } = {}): Promise<MarketReport> {
  const { query } = await buildQuery(input);
  const m = await getMarket(query);
  return marketReport(m, { query, top, methods });
}

export interface QuoteSides {
  side: Side;
  asset: string;
  fiat: string;
  have: string;
  want: string;
}

/** Which side a quote is on: holding fiat means buying, holding crypto means selling. */
export async function quoteSide(have: string, want: string): Promise<QuoteSides> {
  have = have.toUpperCase();
  want = want.toUpperCase();
  let side: Side | undefined;
  if (CRYPTO.has(want) && !CRYPTO.has(have)) side = "BUY";
  else if (CRYPTO.has(have) && !CRYPTO.has(want)) side = "SELL";
  else {
    const fiats = await listFiats().catch(() => []);
    const isFiat = (c: string) => fiats.some((f) => f.code === c);
    if (isFiat(have) && !isFiat(want)) side = "BUY";
    else if (isFiat(want) && !isFiat(have)) side = "SELL";
  }
  if (!side) throw new BinancioError("bad_quote_pair", "Give one fiat and one crypto: what you have and what you want, e.g. 500000 ARS → USDT.");
  const [asset, fiat] = side === "BUY" ? [want, have] : [have, want];
  return { side, asset, fiat, have, want };
}

export interface QuoteInput extends Omit<LooseQuery, "asset" | "fiat" | "side" | "amount"> {
  amount: number;
  have: string;
  want: string;
}

export interface QuoteResult extends QuoteSides {
  m: Market;
  /** The side of the market the quote fills against. */
  s: MarketSide;
  matches: QuoteMatch[];
  query: Query;
  payNames: string[];
  amount: number;
}

/**
 * Quote an amount. Returns everything both the terminal view and the JSON
 * report need.
 */
export async function runQuote({ amount, have, want, ...filters }: QuoteInput): Promise<QuoteResult> {
  if (!(amount > 0)) throw new BinancioError("bad_amount", "amount must be a positive number.");
  const sides = await quoteSide(have, want);
  const { query, payNames } = await buildQuery({ ...filters, asset: sides.asset, fiat: sides.fiat, side: sides.side, amount: undefined });
  const m = await getMarket(query);
  const s = (sides.side === "BUY" ? m.buy : m.sell)!; // getMarket fetched this side
  const matches = quoteAds(s.ads, { side: sides.side, amount });
  return { m, s, matches, query, payNames, ...sides, amount };
}

export interface QuoteOption {
  receive: number;
  price: number;
  ad: AdView;
}

export interface QuoteReport {
  schemaVersion: number;
  source: "Binance P2P";
  at: string;
  side: Side;
  have: { currency: string; amount: number };
  want: { currency: string };
  asset: string;
  fiat: string;
  query: Query;
  best: QuoteOption | null;
  atMedian: { price: number | null; receive: number | null };
  atReferenceDollar: { name: string; rate: number; receive: number } | null;
  adsThatFit: number;
  adsConsidered: number;
  options: QuoteOption[];
  legend: { receive: string; fit: string };
}

export function quoteReport({ m, s, matches, query, side, have, want, amount }: QuoteResult, { top = 3 }: { top?: number } = {}): QuoteReport {
  const band = query.band ?? 5;
  const receiveAt = (price: number) => (side === "BUY" ? amount / price : amount * price);
  const ref = m.fx?.rates.find((r) => r.name === m.fx?.reference);
  const option = ({ ad, receive }: QuoteMatch) => ({ receive, price: ad.price, ad: adView(ad, { anchor: s.stats.anchor, band }) });
  return clean({
    schemaVersion: SCHEMA_VERSION,
    source: "Binance P2P",
    at: m.at,
    side,
    have: { currency: have, amount },
    want: { currency: want },
    asset: m.asset,
    fiat: m.fiat,
    query,
    best: matches[0] ? option(matches[0]) : null,
    atMedian: { price: s.stats.median, receive: receiveAt(s.stats.median) },
    atReferenceDollar: ref && ["USDT", "USDC", "FDUSD", "DAI"].includes(m.asset) ? { name: ref.name, rate: ref.rate, receive: receiveAt(ref.rate) } : null,
    adsThatFit: matches.length,
    adsConsidered: s.ads.length,
    options: matches.slice(0, top).map(option),
    legend: {
      receive: side === "BUY" ? `Units of ${want} you get for ${amount} ${have}.` : `${want} you get for ${amount} ${have}.`,
      fit: "Only ads whose min/max limits and available amount allow this order count. P2P orders fill against a single ad.",
    },
  });
}
