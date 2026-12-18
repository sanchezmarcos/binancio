// Local dollar rates for countries where the official rate is not the one
// people trade at. Best effort: any failure just means no FX line.

import { cached } from "./store.js";

const SOURCES = {
  ARS: {
    url: "https://dolarapi.com/v1/dolares",
    // What it costs to buy one dollar ("venta") through each channel.
    pick: (rows) => {
      const by = Object.fromEntries(rows.map((r) => [r.casa, r.venta]));
      return [
        ["Official", by.oficial],
        ["MEP", by.bolsa],
        ["CCL", by.contadoconliqui],
        ["Blue", by.blue],
      ];
    },
    reference: "MEP",
  },
  VES: {
    url: "https://ve.dolarapi.com/v1/dolares",
    pick: (rows) => {
      const by = Object.fromEntries(rows.map((r) => [r.fuente, r.venta ?? r.promedio]));
      return [
        ["BCV", by.oficial],
        ["Parallel", by.paralelo],
      ];
    },
    reference: "BCV",
  },
};

// Assets that track one US dollar, so their P2P price is a dollar price.
export const USD_STABLES = new Set(["USDT", "USDC", "FDUSD", "DAI", "TUSD", "USDP", "U"]);

export const hasFx = (fiat) => fiat in SOURCES;

/**
 * Dollar rates for a fiat, or null when there is no source or it fails.
 * @returns {Promise<{rates: {name: string, rate: number}[], reference: string} | null>}
 */
export async function fetchFx(fiat, { fetchImpl = globalThis.fetch, timeout = 4000 } = {}) {
  const src = SOURCES[fiat];
  if (!src) return null;
  try {
    const rows = await cached(`fx-${fiat}`, 5 * 60 * 1000, async () => {
      const res = await fetchImpl(src.url, { signal: AbortSignal.timeout(timeout), headers: { "User-Agent": "binancio" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    });
    const rates = src
      .pick(rows)
      .filter(([, rate]) => Number.isFinite(rate) && rate > 0)
      .map(([name, rate]) => ({ name, rate }));
    return rates.length ? { rates, reference: src.reference } : null;
  } catch {
    return null;
  }
}
