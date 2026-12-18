// Library entry: `import { getMarket } from "binancio"`.
export { getMarket, listFiats, listAssets, listPayMethods, resolvePayMethods } from "./market.js";
export type { MarketQuery } from "./market.js";
export { fetchAds, fetchFiats, fetchAssets, fetchPayMethods, normalizeAd, BinanceError } from "./api.js";
export type { AdsQuery, RequestOptions } from "./api.js";
export { summarize, quantile, median, removeOutliers, spread, histogram, filterByReputation, byMethod, quoteAds, riskFlags } from "./stats.js";
export type { MethodRow, QuoteMatch } from "./stats.js";
export { fetchFx, USD_STABLES } from "./fx.js";
export { BinancioError } from "./errors.js";
export type * from "./types.js";
