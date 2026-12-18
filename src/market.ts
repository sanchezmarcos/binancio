// High-level API: one call returns both sides of a market, summarized.

import { fetchAds, fetchAssets, fetchFiats, fetchPayMethods, type RequestOptions } from "./api.js";
import { filterByReputation, spread, summarize } from "./stats.js";
import { cached } from "./store.js";
import { BinancioError } from "./errors.js";
import { fetchFx, hasFx, USD_STABLES } from "./fx.js";
import type { Asset, Fiat, Market, MarketSide, PayMethod, Side } from "./types.js";

const DAY = 24 * 60 * 60 * 1000;

export const listFiats = (opts?: RequestOptions): Promise<Fiat[]> => cached("fiats", DAY, () => fetchFiats(opts));
export const listAssets = (fiat: string, opts?: RequestOptions): Promise<Asset[]> => cached(`assets-${fiat}`, DAY, () => fetchAssets(fiat, opts));
export const listPayMethods = (fiat: string, opts?: RequestOptions): Promise<PayMethod[]> =>
  cached(`methods-${fiat}`, DAY, () => fetchPayMethods(fiat, opts));

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Turn what a person typed ("mercadopago", "Mercado Pago", "MercadoPagoNew")
 * into Binance identifiers. Unknown names throw with suggestions.
 */
export async function resolvePayMethods(fiat: string, names: string[] | undefined, opts?: RequestOptions): Promise<PayMethod[]> {
  if (!names?.length) return [];
  const known = await listPayMethods(fiat, opts);
  return names.map((name) => {
    const q = squash(name);
    const hit =
      known.find((m) => squash(m.id) === q || squash(m.name) === q) ??
      known.find((m) => squash(m.id).startsWith(q) || squash(m.name).startsWith(q));
    if (hit) return hit;
    const close = known.filter((m) => squash(m.name).includes(q.slice(0, 4))).slice(0, 5);
    const hint = close.length ? ` Did you mean: ${close.map((m) => m.name).join(", ")}?` : "";
    throw new BinancioError(
      "unknown_payment_method",
      `Unknown payment method "${name}" for ${fiat}.${hint} Run \`binancio methods ${fiat}\` to list them.`
    );
  });
}

export interface MarketQuery {
  /** e.g. "USDT" */
  asset: string;
  /** e.g. "ARS" */
  fiat: string;
  /** Default "BOTH". */
  side?: Side | "BOTH";
  /** Binance identifiers (see resolvePayMethods). */
  payMethods?: string[];
  /** Fiat amount the ad must accept. */
  amount?: number;
  merchantsOnly?: boolean;
  /** Advertiser's orders in the last 30 days. */
  minOrders?: number;
  /** Advertiser's completion rate, 0–100. */
  minCompletion?: number;
  /** Drop off-market ads from the stats. Default true. */
  trim?: boolean;
  /** Percent around the top of the book that counts as the market. Default 5. */
  band?: number;
  /** Also fetch local dollar rates (ARS, VES) for USD stablecoins. Default true. */
  fx?: boolean;
}

/** Fetch and summarize a market. */
export async function getMarket(q: MarketQuery, opts?: RequestOptions): Promise<Market> {
  const asset = q.asset.toUpperCase();
  const fiat = q.fiat.toUpperCase();
  const sides: Side[] = !q.side || q.side === "BOTH" ? ["BUY", "SELL"] : [q.side];

  const fxPromise = q.fx !== false && USD_STABLES.has(asset) && hasFx(fiat) ? fetchFx(fiat) : Promise.resolve(null);
  const results = await Promise.all(
    sides.map(async (side): Promise<[Side, MarketSide]> => {
      const { ads: raw, total } = await fetchAds(
        { asset, fiat, side, payMethods: q.payMethods, amount: q.amount, merchantsOnly: q.merchantsOnly },
        opts
      );
      const ads = filterByReputation(raw, q);
      return [side, { ads, total, stats: summarize(ads, { side, trim: q.trim !== false, band: q.band }) }];
    })
  );
  const by = Object.fromEntries(results) as Partial<Record<Side, MarketSide>>;
  const fx = await fxPromise;
  return {
    asset,
    fiat,
    at: new Date().toISOString(),
    buy: by.BUY ?? null,
    sell: by.SELL ?? null,
    spread: spread(by.BUY?.stats, by.SELL?.stats),
    fx,
  };
}
