// Thin client for Binance's public P2P endpoints. No auth, no keys.

import type { Ad, Asset, Fiat, PayMethod, Side } from "./types.js";

const BASE = "https://p2p.binance.com/bapi/c2c";
const PAGE_SIZE = 100; // the API accepts up to 100 rows per page
const DEFAULT_MAX_PAGES = 10; // 1,000 ads is more than any real market shows

export class BinanceError extends Error {
  readonly status?: number;
  readonly code?: string;

  constructor(message: string, { status, code }: { status?: number; code?: string } = {}) {
    super(message);
    this.name = "BinanceError";
    this.status = status;
    this.code = code;
  }
}

export interface RequestOptions {
  retries?: number;
  /** Per-request timeout in ms. */
  timeout?: number;
  fetchImpl?: typeof fetch;
}

/** The envelope every Binance P2P endpoint answers with. */
interface Envelope<T> {
  success?: boolean;
  code?: string;
  message?: string;
  total?: number | string;
  data?: T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * POST JSON to a Binance P2P endpoint with a timeout and retries on
 * network errors, 429 and 5xx.
 */
export async function post<T = unknown>(
  path: string,
  body: unknown,
  { retries = 3, timeout = 10_000, fetchImpl = globalThis.fetch }: RequestOptions = {}
): Promise<Envelope<T>> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(400 * 2 ** (attempt - 1) + Math.random() * 200);
    try {
      const res = await fetchImpl(`${BASE}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "User-Agent": "binancio" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new BinanceError(`Binance answered HTTP ${res.status}`, { status: res.status });
        continue;
      }
      if (!res.ok) throw new BinanceError(`Binance answered HTTP ${res.status}`, { status: res.status });
      const json = (await res.json()) as Envelope<T>;
      if (json.success === false || (json.code && json.code !== "000000")) {
        throw new BinanceError(json.message || `Binance error ${json.code}`, { code: json.code });
      }
      return json;
    } catch (err) {
      if (err instanceof BinanceError && err.status && err.status < 500 && err.status !== 429) throw err;
      if (err instanceof BinanceError && err.code) throw err;
      lastError = err;
    }
  }
  throw (lastError as Error | undefined)?.name === "TimeoutError"
    ? new BinanceError("Binance did not answer in time. Check your connection and try again.")
    : lastError;
}

/** The parts of a raw ad row Binancio reads. Binance sends numbers as strings. */
export interface RawAd {
  adv: {
    advNo: string;
    price: string;
    tradableQuantity?: string;
    surplusAmount?: string;
    minSingleTransAmount: string;
    maxSingleTransAmount: string;
    dynamicMaxSingleTransAmount?: string;
    payTimeLimit?: number;
    tradeMethods?: { identifier: string; tradeMethodName?: string }[];
  };
  advertiser: {
    userNo: string;
    nickName: string;
    userType?: string;
    monthOrderCount?: number;
    monthFinishRate?: number;
    positiveRate?: number;
  };
}

/** Map a raw API row to the fields Binancio uses. */
export function normalizeAd(row: RawAd): Ad {
  const { adv, advertiser } = row;
  const price = Number(adv.price);
  const available = Number(adv.tradableQuantity ?? adv.surplusAmount ?? 0);
  return {
    id: adv.advNo,
    price,
    available, // in crypto
    minFiat: Number(adv.minSingleTransAmount),
    maxFiat: Number(adv.dynamicMaxSingleTransAmount ?? adv.maxSingleTransAmount),
    methods: (adv.tradeMethods ?? []).map((m) => m.tradeMethodName || m.identifier),
    methodIds: (adv.tradeMethods ?? []).map((m) => m.identifier),
    payTimeMinutes: adv.payTimeLimit ?? null,
    advertiser: {
      id: advertiser.userNo,
      name: advertiser.nickName,
      merchant: advertiser.userType === "merchant",
      monthOrders: advertiser.monthOrderCount ?? 0,
      completion: advertiser.monthFinishRate ?? null, // 0..1
      positive: advertiser.positiveRate ?? null, // 0..1
    },
  };
}

export interface AdsQuery {
  asset: string;
  fiat: string;
  side: Side;
  /** Binance payment method identifiers. */
  payMethods?: string[];
  /** Fiat amount the ad must accept in one order. */
  amount?: number;
  merchantsOnly?: boolean;
  maxPages?: number;
}

/**
 * Fetch every ad for one side of a market.
 *
 * side "BUY" = ads where you buy the asset (advertisers selling), cheapest first.
 * side "SELL" = ads where you sell the asset (advertisers buying), highest first.
 */
export async function fetchAds(
  { asset, fiat, side, payMethods = [], amount, merchantsOnly = false, maxPages = DEFAULT_MAX_PAGES }: AdsQuery,
  opts: RequestOptions = {}
): Promise<{ ads: Ad[]; total: number }> {
  const body = (page: number) => ({
    page,
    rows: PAGE_SIZE,
    asset,
    fiat,
    tradeType: side,
    payTypes: payMethods,
    publisherType: merchantsOnly ? "merchant" : null,
    ...(amount ? { transAmount: String(amount) } : {}),
  });

  const search = (page: number) => post<RawAd[]>("/v2/friendly/c2c/adv/search", body(page), opts);
  const first = await search(1);
  const total = Number(first.total ?? 0);
  const pages = Math.min(Math.ceil(total / PAGE_SIZE), maxPages);
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
      search(i + 2).catch((): Envelope<RawAd[]> => ({ data: [] }))
    )
  );
  const seen = new Set<string>();
  const ads: Ad[] = [];
  for (const row of [first, ...rest].flatMap((r) => r.data ?? [])) {
    const ad = normalizeAd(row);
    if (seen.has(ad.id) || !Number.isFinite(ad.price) || ad.price <= 0) continue;
    seen.add(ad.id);
    ads.push(ad);
  }
  ads.sort((a, b) => (side === "BUY" ? a.price - b.price : b.price - a.price));
  return { ads, total };
}

/** Fiat currencies Binance P2P supports. */
export async function fetchFiats(opts?: RequestOptions): Promise<Fiat[]> {
  const res = await post<{ currencyCode: string; currencySymbol: string }[]>("/v1/friendly/c2c/trade-rule/fiat-list", {}, opts);
  return (res.data ?? []).map((f) => ({ code: f.currencyCode, symbol: f.currencySymbol }));
}

interface PortalConfig {
  areas?: { area: string; tradeSides?: { side: string; assets?: { asset: string; description?: string }[] }[] }[];
}

/** Crypto assets tradable on P2P for a fiat. */
export async function fetchAssets(fiat: string, opts?: RequestOptions): Promise<Asset[]> {
  const res = await post<PortalConfig>("/v2/friendly/c2c/portal/config", { fiat }, opts);
  const area = (res.data?.areas ?? []).find((a) => a.area === "P2P");
  const side = area?.tradeSides?.find((s) => s.side === "BUY") ?? area?.tradeSides?.[0];
  return (side?.assets ?? []).map((a) => ({ code: a.asset, name: a.description })).filter((a) => a.code !== fiat);
}

/** Payment methods available for a fiat. */
export async function fetchPayMethods(fiat: string, opts?: RequestOptions): Promise<PayMethod[]> {
  const res = await post<{ tradeMethods?: { identifier: string; tradeMethodName?: string }[] }>(
    "/v2/public/c2c/adv/filter-conditions",
    { fiat },
    opts
  );
  return (res.data?.tradeMethods ?? []).map((m) => ({ id: m.identifier, name: m.tradeMethodName || m.identifier }));
}
