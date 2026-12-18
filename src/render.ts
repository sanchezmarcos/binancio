// Terminal, JSON and CSV output.

import pc from "picocolors";
import { histogram, riskFlags } from "./stats.js";
import { USD_STABLES as USD_LIKE } from "./fx.js";
import type { MethodRow, QuoteMatch } from "./stats.js";
import type { SidePoint } from "./store.js";
import type { Ad, Fx, Market, MarketSide, Side } from "./types.js";

type Paint = (s: string) => string;

const color = pc.isColorSupported;
const gold: Paint = (s) => (color ? `\x1b[38;2;240;185;11m${s}\x1b[39m` : s);
const { bold, dim, green, red } = pc;

const ANSI = /\x1b\[[0-9;]*m/g;
const width = (s: unknown): number => [...String(s).replace(ANSI, "")].length;
const pad = (s: string, n: number): string => s + " ".repeat(Math.max(0, n - width(s)));
const padL = (s: string, n: number): string => " ".repeat(Math.max(0, n - width(s))) + s;
const cut = (s: string, n: number): string => (width(s) <= n ? s : [...s].slice(0, Math.max(0, n - 1)).join("") + "…");

/** Decimals that make sense for a price of this size. */
function decimals(v: number): number {
  const a = Math.abs(v);
  if (a >= 1_000_000) return 0;
  if (a >= 100) return 2;
  if (a >= 1) return 3;
  if (a >= 0.1) return 4;
  if (a >= 0.01) return 5;
  return 8;
}

export function num(v: number | null | undefined, d = decimals(v ?? 0)): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function compact(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (v > 0 && v < 1) return v.toLocaleString("en-US", { maximumSignificantDigits: 3 });
  return v.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: v >= 1000 ? 1 : 2 });
}

const pct = (v: number, d = 2): string => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;

function delta(now: number, before: number | undefined, side: Side): string {
  if (before == null || !Number.isFinite(now) || !Number.isFinite(before) || before === 0) return dim("—");
  const change = ((now - before) / before) * 100;
  if (Math.abs(change) < 0.005) return dim("= 0.00%");
  const arrow = change > 0 ? "▲" : "▼";
  // A rising price is good news for a seller and bad news for a buyer.
  const good = side === "SELL" ? change > 0 : change < 0;
  return (good ? green : red)(`${arrow} ${pct(change)}`);
}

const BARS = "▁▂▃▄▅▆▇█";
export function sparkline(values: number[], bins = 24): string {
  const counts = histogram(values, bins);
  const max = Math.max(...counts, 1);
  return counts.map((c) => (c === 0 ? " " : BARS[Math.min(7, Math.floor((c / max) * 7.999))])).join("");
}

export function ago(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** The filters a view describes; a built query has them all. */
export interface FilterSummary {
  fiat: string;
  amount?: number;
  merchantsOnly?: boolean;
  minOrders?: number;
  minCompletion?: number;
  trim?: boolean;
  band?: number;
}

export function describeFilters(q: FilterSummary, payNames: string[] = []): string {
  const parts: string[] = [];
  parts.push(payNames.length ? payNames.join(", ") : "any payment method");
  if (q.amount) parts.push(`accepts ${num(q.amount, 0)} ${q.fiat}`);
  if (q.merchantsOnly) parts.push("merchants only");
  if (q.minOrders) parts.push(`≥ ${q.minOrders} orders/30d`);
  if (q.minCompletion) parts.push(`≥ ${q.minCompletion}% completion`);
  if (q.trim === false) parts.push("all ads, off-market included");
  else if (q.band != null && q.band !== 5) parts.push(`market = ±${q.band}% of top of book`);
  return parts.join(" · ");
}

/**
 * Human output for a market. `previous` is an earlier snapshot of the same
 * market (from history or the last watch tick) to show the change.
 */
export interface MarketViewOptions {
  version?: string;
  /** One line describing the filters (see describeFilters). */
  filters?: string;
  /** An earlier snapshot of the same market; only the medians are read. */
  previous?: { buy?: Pick<SidePoint, "median"> | null; sell?: Pick<SidePoint, "median"> | null } | null;
  previousLabel?: string | null;
  top?: number;
  cols?: number;
  alert?: string;
  fx?: Fx | null;
  band?: number;
}

type PriceFn = (v: number) => string;

export function renderMarket(
  m: Market,
  { version, filters = "", previous, previousLabel, top = 5, cols = 100, alert, fx, band = 5 }: MarketViewOptions = {}
): string {
  const out: string[] = [];
  const ref = [m.buy?.stats.median, m.sell?.stats.median, m.buy?.stats.best, m.sell?.stats.best].find((v): v is number => Number.isFinite(v));
  const d = ref ? decimals(ref) : 2;
  const price: PriceFn = (v) => num(v, d);
  const sides = sidesOf(m);
  const when = new Date(m.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  out.push("");
  out.push(` ${gold(bold("binancio"))} ${dim(version ?? "")}   ${bold(m.asset)} ${dim("⇄")} ${bold(m.fiat)}   ${dim(when)}`);
  out.push(` ${dim(filters)}`);
  out.push("");

  if (alert) out.push(` ${alert}`, "");

  const L = 16;
  const table: [string, string[]][] = [];
  const row = (label: string, cells: string[]) => table.push([label, cells]);
  row("", sides.map(([side]) => bold(gold(`You ${side.toLowerCase()} ${m.asset}`))));

  if (sides.every(([, s]) => s.stats.count === 0)) {
    out.push(`   ${pad("", L)}${table[0]![1].join("   ")}`);
    out.push("", `   ${red("No ads match.")} ${dim(`Loosen the filters, or check that Binance P2P offers ${m.asset}/${m.fiat}.`)}`, "");
    return out.join("\n");
  }

  row("Best price", sides.map(([, s]) => bold(price(s.stats.best))));
  row("Median", sides.map(([, s]) => price(s.stats.median)));
  row("Weighted avg", sides.map(([, s]) => price(s.stats.vwap)));
  row("Middle 80%", sides.map(([, s]) => `${price(s.stats.p10)} – ${price(s.stats.p90)}`));
  row("Ads", sides.map(([, s]) => `${s.stats.count}${s.stats.outliers ? dim(` +${s.stats.outliers} off-market`) : ""}`));
  row("Liquidity", sides.map(([, s]) => `${compact(s.stats.liquidity)} ${dim(m.asset)}`));
  if (previous) {
    row(
      cut(`Since ${previousLabel ?? "last run"}`, L - 1),
      sides.map(([side, s]) => delta(s.stats.median, (side === "BUY" ? previous.buy : previous.sell)?.median, side))
    );
  }
  const C = Math.max(20, ...table.flatMap(([, cells]) => cells.map(width))) + 4;
  for (const [label, cells] of table) out.push(`   ${pad(dim(label), L)}${cells.map((c) => pad(c, C)).join("")}`.trimEnd());
  if (m.spread) {
    out.push("");
    out.push(`   ${pad(dim("Spread"), L)}${bold(`${price(m.spread.abs)} ${m.fiat}`)} ${dim(`(${m.spread.pct.toFixed(2)}% of mid ${price(m.spread.mid)})`)}`);
    if (m.spread.abs < 0) out.push(`   ${pad("", L)}${dim("Crossed book: check payment methods and limits.")}`);
  }
  if (fx && USD_LIKE.has(m.asset)) out.push("", ...renderFx(m, fx, L));

  out.push("");
  for (const [side, s] of sides) {
    if (s.stats.count < 2) continue;
    const prices = s.ads.map((a) => a.price).filter((p) => p >= s.stats.min && p <= s.stats.max);
    out.push(`   ${pad(dim(`${side === "BUY" ? "Buy" : "Sell"} prices`), L)}${dim(price(s.stats.min))} ${gold(sparkline(prices))} ${dim(price(s.stats.max))}`);
  }

  if (top > 0) {
    for (const [side, s] of sides) {
      if (!s.ads.length) continue;
      out.push("");
      const n = Math.min(top, s.ads.length);
      out.push(` ${bold(`${n === 1 ? "Best ad" : `Best ${n} ads`} to ${side.toLowerCase()} ${m.asset}`)}`);
      out.push(...renderAds(s.ads.slice(0, top), m, cols, price, { anchor: s.stats.anchor, band }));
    }
  }
  out.push("");
  return out.join("\n");
}

function sidesOf(m: Market): [Side, MarketSide][] {
  const sides: [Side, MarketSide][] = [];
  if (m.buy) sides.push(["BUY", m.buy]);
  if (m.sell) sides.push(["SELL", m.sell]);
  return sides;
}

interface Column<T> {
  h: string;
  align: (s: string, n: number) => string;
  cell: (row: T) => string;
  /** Lower values are dropped first on narrow terminals; 9 is never dropped. */
  keep?: number;
  w?: number;
}

/**
 * Table of ads that fits `cols` columns, dropping the least useful columns
 * first on narrow terminals. `rows` are ads, or `{ ad, receive }` for quotes.
 */
function renderAds(
  rows: (Ad | QuoteMatch)[],
  m: Market,
  cols: number,
  price: PriceFn,
  { anchor, band, receive }: { anchor?: number; band?: number; receive?: PriceFn } = {}
): string[] {
  const items: { ad: Ad; receive?: number }[] = rows.map((r) => ("ad" in r ? r : { ad: r }));
  const flagsOf = new Map(items.map(({ ad }) => [ad, riskFlags(ad, { anchor, band })]));
  type Item = (typeof items)[number];
  const columns = (
    [
    receive && { h: "You get", keep: 9, align: padL, cell: (it: Item) => bold(green(receive(it.receive ?? NaN))) },
    { h: "Price", keep: 9, align: padL, cell: (it: Item) => (receive ? price(it.ad.price) : bold(price(it.ad.price))) },
    { h: `Limits ${m.fiat}`, keep: 8, align: pad, cell: (it: Item) => `${compact(it.ad.minFiat)} – ${compact(it.ad.maxFiat)}` },
    { h: m.asset, keep: 2, align: padL, cell: (it: Item) => compact(it.ad.available) },
    {
      h: "Advertiser",
      keep: 9,
      align: pad,
      cell: (it: Item) =>
        cut(it.ad.advertiser.name ?? "?", 14) +
        (it.ad.advertiser.merchant ? gold(" ✓") : "") +
        (flagsOf.get(it.ad)?.length ? red(" ⚠") : ""),
    },
    { h: "30d", keep: 1, align: padL, cell: (it: Item) => String(it.ad.advertiser.monthOrders) },
    { h: "Done", keep: 3, align: padL, cell: (it: Item) => (it.ad.advertiser.completion == null ? "—" : `${Math.round(it.ad.advertiser.completion * 100)}%`) },
  ] as (Column<Item> | undefined)[]
  ).filter((c): c is Column<Item> => c !== undefined);
  const w = new Map(columns.map((c) => [c, Math.max(width(c.h), ...items.map((it) => width(c.cell(it))))]));

  const METHODS_MIN = 12;
  const total = (cs: Column<Item>[]) => 3 + cs.reduce((t, c) => t + w.get(c)! + 2, 0) + METHODS_MIN;
  let shown = columns;
  while (total(shown) > cols) {
    const droppable = shown.filter((c) => (c.keep ?? 9) < 9);
    if (!droppable.length) break;
    const drop = droppable.reduce((lo, c) => ((c.keep ?? 9) < (lo.keep ?? 9) ? c : lo));
    shown = shown.filter((c) => c !== drop);
  }
  const methodsW = Math.max(METHODS_MIN, cols - total(shown) + METHODS_MIN);
  const lines = [`   ${shown.map((c) => c.align(dim(c.h), w.get(c)!)).join("  ")}  ${dim("Methods")}`];
  for (const it of items) {
    lines.push(`   ${shown.map((c) => c.align(c.cell(it), w.get(c)!)).join("  ")}  ${dim(cut(it.ad.methods.join(", "), methodsW))}`);
  }
  const reasons = [...new Set([...flagsOf.values()].flat())];
  if (reasons.length) lines.push(`   ${red("⚠")} ${dim(cut(`check before trading: ${reasons.join(", ")}`, cols - 6))}`);
  return lines;
}

/** Dollar rates and how far P2P sits from the reference one. */
function renderFx(m: Market, fx: Fx | null | undefined, L: number): string[] {
  if (!fx) return [];
  const out: string[] = [];
  const rate = (v: number) => num(v, v >= 1000 ? 0 : 2);
  const rates = fx.rates.map((r) => `${r.name} ${bold(rate(r.rate))}`).join(dim(" · "));
  out.push(`   ${pad(dim("Dollar"), L)}${rates}`);
  const ref = fx.rates.find((r) => r.name === fx.reference);
  if (ref) {
    const gap = (v: number) => (Number.isFinite(v) ? pct(((v - ref.rate) / ref.rate) * 100, 1) : "—");
    const parts = sidesOf(m).map(([side, s]) => `${side === "BUY" ? "buy" : "sell"} ${bold(gap(s.stats.best))}`);
    out.push(`   ${pad(dim(cut(`P2P vs ${ref.name}`, L - 1)), L)}${parts.join(dim(" · "))}`);
  }
  return out;
}

/** Best price per payment method, both sides. */
export function renderByMethod(m: Market, rows: MethodRow[], { cols = 100, limit = 10 }: { cols?: number; limit?: number } = {}): string {
  const d = decimals([m.buy?.stats.median, m.sell?.stats.median].find((v): v is number => Number.isFinite(v)) ?? 1);
  const price = (v: number | null | undefined) => (v == null ? dim("—") : num(v, d));
  const shown = rows.slice(0, limit);
  const sides = sidesOf(m).map(([side]): "buy" | "sell" => (side === "BUY" ? "buy" : "sell"));
  const cols_ = (
    [
    {
      h: "Method",
      align: pad,
      // Same display name, different Binance method: show the id to tell them apart.
      cell: (r: MethodRow) => cut(rows.filter((o) => o.name === r.name).length > 1 ? `${r.name} ${dim(r.id)}` : r.name, 30),
    },
    ...sides.flatMap((side) => [
      { h: side === "buy" ? "Buy" : "Sell", align: padL, cell: (r: MethodRow) => (r[side] ? price(r[side].best) : dim("—")) },
      { h: "ads", align: padL, cell: (r: MethodRow) => dim(String(r[side]?.count ?? 0)) },
    ]),
    sides.length === 2 && {
      h: "Spread",
      align: padL,
      cell: (r: MethodRow) => (r.spread == null ? dim("—") : r.spread < 0 ? green(bold(`${price(r.spread)} ⇄`)) : price(r.spread)),
    },
  ] as (Column<MethodRow> | false)[]
  ).filter((c): c is Column<MethodRow> => c !== false);
  const w = new Map(cols_.map((c) => [c, Math.max(width(c.h), ...shown.map((r) => width(c.cell(r))))]));
  const out = [` ${bold("Best price by payment method")}`];
  out.push(`   ${cols_.map((c) => c.align(dim(c.h), w.get(c)!)).join("  ")}`);
  for (const r of shown) out.push(`   ${cols_.map((c) => c.align(c.cell(r), w.get(c)!)).join("  ")}`.trimEnd());
  if (rows.length > shown.length) out.push(`   ${dim(`…and ${rows.length - shown.length} more (--by-method ${rows.length} lists all)`)}`);
  if (shown.some((r) => r.spread != null && r.spread < 0)) {
    out.push(`   ${green("⇄")} ${dim(cut("Negative spread: someone sells cheaper than someone else buys, same method.", cols - 6))}`);
  }
  return out.join("\n");
}

/**
 * What a given amount gets you right now.
 * q: { side, amount, have, get } — e.g. BUY, 500000, "ARS", "USDT".
 */
export function renderQuote(
  m: Market,
  q: { side: Side; amount: number; have: string; get: string; band?: number },
  matches: QuoteMatch[],
  { version, filters = "", top = 5, cols = 100, fx }: Pick<MarketViewOptions, "version" | "filters" | "top" | "cols" | "fx"> = {}
): string {
  const s = (q.side === "BUY" ? m.buy : m.sell)!; // a quote always fetches its side
  const ref = s.stats.median;
  const d = decimals(Number.isFinite(ref) ? ref : 1);
  const price: PriceFn = (v) => num(v, d);
  const recv: PriceFn = (v) => (q.side === "BUY" ? num(v, v >= 1000 ? 2 : v >= 1 ? 2 : 6) : num(v, 2));
  const when = new Date(m.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const L = 16;
  const out = [""];
  out.push(` ${gold(bold("binancio"))} ${dim(version ?? "")}   ${bold(`${num(q.amount, q.side === "BUY" ? 0 : 2)} ${q.have}`)} ${dim("→")} ${bold(q.get)}   ${dim(when)}`);
  out.push(` ${dim(filters)}`, "");

  if (!matches.length) {
    out.push(`   ${red("No ad takes that amount.")} ${dim("Try another amount or fewer filters.")}`, "");
    return out.join("\n");
  }
  const best = matches[0]!;
  const atMedian = q.side === "BUY" ? q.amount / ref : q.amount * ref;
  out.push(`   ${pad(dim("You get"), L)}${bold(green(`${recv(best.receive)} ${q.get}`))} ${dim(`at ${price(best.ad.price)} ${m.fiat}/${m.asset}`)}`);
  if (Number.isFinite(atMedian)) {
    const diff = best.receive - atMedian;
    out.push(`   ${pad(dim("At the median"), L)}${recv(atMedian)} ${q.get} ${dim(`(best ad gives ${diff >= 0 ? "+" : ""}${recv(diff)} more)`)}`);
  }
  if (fx && USD_LIKE.has(m.asset)) {
    const official = fx.rates.find((r) => r.name === fx.reference);
    if (official) {
      const atRef = q.side === "BUY" ? q.amount / official.rate : q.amount * official.rate;
      out.push(`   ${pad(dim(cut(`At ${official.name}`, L - 1)), L)}${recv(atRef)} ${q.get} ${dim(`(${price(official.rate)} ${m.fiat}/USD)`)}`);
    }
  }
  out.push(`   ${pad(dim("Ads that fit"), L)}${matches.length} ${dim(`of ${s.ads.length}`)}`);
  if (top > 0) {
    const n = Math.min(top, matches.length);
    out.push("");
    out.push(` ${bold(n === 1 ? "Best ad that takes it" : `Best ${n} ads that take it`)}`);
    out.push(...renderAds(matches.slice(0, n), m, cols, price, { anchor: s.stats.anchor, band: q.band, receive: recv }));
  }
  out.push("");
  return out.join("\n");
}

const csvCell = (v: unknown): string => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(m: Market): string {
  const head = ["side", "price", "available", "min_fiat", "max_fiat", "advertiser", "merchant", "orders_30d", "completion", "methods", "ad_id"];
  const rows = [head.join(",")];
  for (const [side, s] of sidesOf(m)) {
    for (const a of s.ads) {
      rows.push(
        [side, a.price, a.available, a.minFiat, a.maxFiat, a.advertiser.name, a.advertiser.merchant, a.advertiser.monthOrders, a.advertiser.completion, a.methods.join("|"), a.id]
          .map(csvCell)
          .join(",")
      );
    }
  }
  return rows.join("\n");
}

export const style = { gold, bold, dim, green, red };
