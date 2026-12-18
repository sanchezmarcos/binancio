// Machine-readable results shared by `--json` and the MCP server, so an agent
// gets the same shape whichever way it calls Binancio. Bump SCHEMA_VERSION on
// any breaking change to these objects.

import { getMarket, listFiats, resolvePayMethods } from "./market.js";
import { byMethod, quoteAds, riskFlags } from "./stats.js";
import { BinancioError } from "./errors.js";

export { BinancioError };

export const SCHEMA_VERSION = 1;

// Only used to tell which argument is the crypto; any asset Binance lists still works.
export const CRYPTO = new Set(["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "SOL", "XRP", "DOGE", "ADA", "TRX", "TON", "DAI", "WLD", "TRUMP"]);

const LEGEND = {
  buy: "Ads where you buy the asset. Prices are what you pay in fiat per unit; lower is better for you.",
  sell: "Ads where you sell the asset. Prices are what you receive in fiat per unit; higher is better for you.",
  spread: "Best buy price minus best sell price. Negative means the book is crossed, usually because the two ads want different payment methods or amounts.",
  stats: "best is the first ad Binance shows. median, vwap and the percentiles leave out off-market ads (beyond `band` % of the top of the book). Prices move by the minute.",
};

/**
 * Build a market query from loose input (what a person or agent typed):
 * case-insensitive codes, either order, payment method names.
 */
export async function buildQuery(input) {
  let asset = input.asset?.toUpperCase();
  let fiat = input.fiat?.toUpperCase();
  if (!asset || !fiat) throw new BinancioError("missing_market", "Say which market, e.g. asset USDT and fiat ARS.");
  if (CRYPTO.has(fiat) && !CRYPTO.has(asset)) [asset, fiat] = [fiat, asset];
  const side = input.side ? String(input.side).toUpperCase() : "BOTH";
  if (!["BUY", "SELL", "BOTH"].includes(side)) throw new BinancioError("bad_side", "side must be BUY, SELL or BOTH.");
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

/** Compact, flat view of an ad for agents. */
export function adView(ad, { anchor, band } = {}) {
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

function sideView(s, { top, band }) {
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

/** NaN and Infinity are not JSON; turn them into null. */
const clean = (value) => JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "number" && !Number.isFinite(v) ? null : v)));

/** JSON report of a market fetched with getMarket. */
export function marketReport(m, { query, top = 5, methods = false, methodRows = 20 } = {}) {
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
export async function marketTool(input, { top = 5, methods = false } = {}) {
  const { query } = await buildQuery(input);
  const m = await getMarket(query);
  return marketReport(m, { query, top, methods });
}

/** Which side a quote is on: holding fiat means buying, holding crypto means selling. */
export async function quoteSide(have, want) {
  have = have.toUpperCase();
  want = want.toUpperCase();
  let side;
  if (CRYPTO.has(want) && !CRYPTO.has(have)) side = "BUY";
  else if (CRYPTO.has(have) && !CRYPTO.has(want)) side = "SELL";
  else {
    const fiats = await listFiats().catch(() => []);
    const isFiat = (c) => fiats.some((f) => f.code === c);
    if (isFiat(have) && !isFiat(want)) side = "BUY";
    else if (isFiat(want) && !isFiat(have)) side = "SELL";
  }
  if (!side) throw new BinancioError("bad_quote_pair", "Give one fiat and one crypto: what you have and what you want, e.g. 500000 ARS → USDT.");
  const [asset, fiat] = side === "BUY" ? [want, have] : [have, want];
  return { side, asset, fiat, have, want };
}

/**
 * Quote an amount. Returns everything both the terminal view and the JSON
 * report need.
 */
export async function runQuote({ amount, have, want, ...filters }) {
  if (!(amount > 0)) throw new BinancioError("bad_amount", "amount must be a positive number.");
  const sides = await quoteSide(have, want);
  const { query, payNames } = await buildQuery({ ...filters, asset: sides.asset, fiat: sides.fiat, side: sides.side, amount: undefined });
  const m = await getMarket(query);
  const s = sides.side === "BUY" ? m.buy : m.sell;
  const matches = quoteAds(s.ads, { side: sides.side, amount });
  return { m, s, matches, query, payNames, ...sides, amount };
}

export function quoteReport({ m, s, matches, query, side, have, want, amount }, { top = 3 } = {}) {
  const band = query.band ?? 5;
  const receiveAt = (price) => (side === "BUY" ? amount / price : amount * price);
  const ref = m.fx?.rates.find((r) => r.name === m.fx.reference);
  const option = ({ ad, receive }) => ({ receive, price: ad.price, ad: adView(ad, { anchor: s.stats.anchor, band }) });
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
