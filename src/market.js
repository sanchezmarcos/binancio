// High-level API: one call returns both sides of a market, summarized.

import { fetchAds, fetchAssets, fetchFiats, fetchPayMethods } from "./api.js";
import { filterByReputation, spread, summarize } from "./stats.js";
import { cached } from "./store.js";
import { BinancioError } from "./errors.js";
import { fetchFx, hasFx, USD_STABLES } from "./fx.js";

const DAY = 24 * 60 * 60 * 1000;

export const listFiats = (opts) => cached("fiats", DAY, () => fetchFiats(opts));
export const listAssets = (fiat, opts) => cached(`assets-${fiat}`, DAY, () => fetchAssets(fiat, opts));
export const listPayMethods = (fiat, opts) => cached(`methods-${fiat}`, DAY, () => fetchPayMethods(fiat, opts));

const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Turn what a person typed ("mercadopago", "Mercado Pago", "MercadoPagoNew")
 * into Binance identifiers. Unknown names throw with suggestions.
 */
export async function resolvePayMethods(fiat, names, opts) {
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

/**
 * Fetch and summarize a market.
 *
 * @param {object} q
 * @param {string} q.asset   e.g. "USDT"
 * @param {string} q.fiat    e.g. "ARS"
 * @param {("BUY"|"SELL"|"BOTH")} [q.side="BOTH"]
 * @param {string[]} [q.payMethods]  Binance identifiers (see resolvePayMethods)
 * @param {number} [q.amount]        fiat amount the ad must accept
 * @param {boolean} [q.merchantsOnly]
 * @param {number} [q.minOrders]     advertiser's orders in the last 30 days
 * @param {number} [q.minCompletion] advertiser's completion rate, 0–100
 * @param {boolean} [q.trim=true]    drop off-market ads from the stats
 * @param {number} [q.band=5]        percent around the top of the book that counts as the market
 * @param {boolean} [q.fx=true]      also fetch local dollar rates (ARS, VES) for USD stablecoins
 */
export async function getMarket(q, opts) {
  const asset = q.asset.toUpperCase();
  const fiat = q.fiat.toUpperCase();
  const sides = !q.side || q.side === "BOTH" ? ["BUY", "SELL"] : [q.side];

  const fxPromise = q.fx !== false && USD_STABLES.has(asset) && hasFx(fiat) ? fetchFx(fiat) : Promise.resolve(null);
  const results = await Promise.all(
    sides.map(async (side) => {
      const { ads: raw, total } = await fetchAds(
        { asset, fiat, side, payMethods: q.payMethods, amount: q.amount, merchantsOnly: q.merchantsOnly },
        opts
      );
      const ads = filterByReputation(raw, q);
      return [side, { ads, total, stats: summarize(ads, { side, trim: q.trim !== false, band: q.band }) }];
    })
  );
  const by = Object.fromEntries(results);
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
