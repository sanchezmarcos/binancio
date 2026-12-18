// Thin client for Binance's public P2P endpoints. No auth, no keys.

const BASE = "https://p2p.binance.com/bapi/c2c";
const PAGE_SIZE = 100; // the API accepts up to 100 rows per page
const DEFAULT_MAX_PAGES = 10; // 1,000 ads is more than any real market shows

export class BinanceError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = "BinanceError";
    this.status = status;
    this.code = code;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * POST JSON to a Binance P2P endpoint with a timeout and retries on
 * network errors, 429 and 5xx.
 */
export async function post(path, body, { retries = 3, timeout = 10_000, fetchImpl = globalThis.fetch } = {}) {
  let lastError;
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
      const json = await res.json();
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
  throw lastError?.name === "TimeoutError"
    ? new BinanceError("Binance did not answer in time. Check your connection and try again.")
    : lastError;
}

/** Map a raw API row to the fields Binancio uses. */
export function normalizeAd(row) {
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

/**
 * Fetch every ad for one side of a market.
 *
 * side "BUY" = ads where you buy the asset (advertisers selling), cheapest first.
 * side "SELL" = ads where you sell the asset (advertisers buying), highest first.
 */
export async function fetchAds(
  { asset, fiat, side, payMethods = [], amount, merchantsOnly = false, maxPages = DEFAULT_MAX_PAGES },
  opts = {}
) {
  const body = (page) => ({
    page,
    rows: PAGE_SIZE,
    asset,
    fiat,
    tradeType: side,
    payTypes: payMethods,
    publisherType: merchantsOnly ? "merchant" : null,
    ...(amount ? { transAmount: String(amount) } : {}),
  });

  const first = await post("/v2/friendly/c2c/adv/search", body(1), opts);
  const total = Number(first.total ?? 0);
  const pages = Math.min(Math.ceil(total / PAGE_SIZE), maxPages);
  const rest = await Promise.all(
    Array.from({ length: Math.max(pages - 1, 0) }, (_, i) =>
      post("/v2/friendly/c2c/adv/search", body(i + 2), opts).catch(() => ({ data: [] }))
    )
  );
  const seen = new Set();
  const ads = [];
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
export async function fetchFiats(opts) {
  const res = await post("/v1/friendly/c2c/trade-rule/fiat-list", {}, opts);
  return (res.data ?? []).map((f) => ({ code: f.currencyCode, symbol: f.currencySymbol }));
}

/** Crypto assets tradable on P2P for a fiat. */
export async function fetchAssets(fiat, opts) {
  const res = await post("/v2/friendly/c2c/portal/config", { fiat }, opts);
  const area = (res.data?.areas ?? []).find((a) => a.area === "P2P");
  const side = area?.tradeSides?.find((s) => s.side === "BUY") ?? area?.tradeSides?.[0];
  return (side?.assets ?? [])
    .map((a) => ({ code: a.asset, name: a.description }))
    .filter((a) => a.code !== fiat);
}

/** Payment methods available for a fiat. */
export async function fetchPayMethods(fiat, opts) {
  const res = await post("/v2/public/c2c/adv/filter-conditions", { fiat }, opts);
  return (res.data?.tradeMethods ?? []).map((m) => ({ id: m.identifier, name: m.tradeMethodName || m.identifier }));
}
