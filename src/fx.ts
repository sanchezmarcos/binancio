// Local dollar rates for countries where the official rate is not the one
// people trade at. Best effort: any failure just means no FX line.

import { cached } from "./store.js";
import type { Fx } from "./types.js";

interface Source {
  url: string;
  /** Name and rate of each channel, from the rows the API returns. */
  pick: (rows: Record<string, unknown>[]) => [string, unknown][];
  reference: string;
}

const SOURCES: Record<string, Source> = {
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
export const USD_STABLES: ReadonlySet<string> = new Set(["USDT", "USDC", "FDUSD", "DAI", "TUSD", "USDP", "U"]);

export const hasFx = (fiat: string): boolean => Object.hasOwn(SOURCES, fiat);

/** Dollar rates for a fiat, or null when there is no source or it fails. */
export async function fetchFx(
  fiat: string,
  { fetchImpl = globalThis.fetch, timeout = 4000 }: { fetchImpl?: typeof fetch; timeout?: number } = {}
): Promise<Fx | null> {
  const src = hasFx(fiat) ? SOURCES[fiat] : undefined;
  if (!src) return null;
  try {
    const rows = await cached(`fx-${fiat}`, 5 * 60 * 1000, async () => {
      const res = await fetchImpl(src.url, { signal: AbortSignal.timeout(timeout), headers: { "User-Agent": "binancio" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as Record<string, unknown>[];
    });
    const rates = src
      .pick(rows)
      .filter((r): r is [string, number] => typeof r[1] === "number" && Number.isFinite(r[1]) && r[1] > 0)
      .map(([name, rate]) => ({ name, rate }));
    return rates.length ? { rates, reference: src.reference } : null;
  } catch {
    return null;
  }
}
