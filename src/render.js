// Terminal, JSON and CSV output.

import pc from "picocolors";
import { histogram } from "./stats.js";

const color = pc.isColorSupported;
const gold = (s) => (color ? `\x1b[38;2;240;185;11m${s}\x1b[39m` : s);
const { bold, dim, green, red } = pc;

const ANSI = /\x1b\[[0-9;]*m/g;
const width = (s) => [...String(s).replace(ANSI, "")].length;
const pad = (s, n) => s + " ".repeat(Math.max(0, n - width(s)));
const padL = (s, n) => " ".repeat(Math.max(0, n - width(s))) + s;
const cut = (s, n) => (width(s) <= n ? s : [...s].slice(0, Math.max(0, n - 1)).join("") + "…");

/** Decimals that make sense for a price of this size. */
function decimals(v) {
  const a = Math.abs(v);
  if (a >= 1_000_000) return 0;
  if (a >= 100) return 2;
  if (a >= 1) return 3;
  if (a >= 0.1) return 4;
  if (a >= 0.01) return 5;
  return 8;
}

export function num(v, d = decimals(v)) {
  if (v == null || !Number.isFinite(v)) return "—";
  return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function compact(v) {
  if (!Number.isFinite(v)) return "—";
  if (v > 0 && v < 1) return v.toLocaleString("en-US", { maximumSignificantDigits: 3 });
  return v.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: v >= 1000 ? 1 : 2 });
}

const pct = (v, d = 2) => `${v >= 0 ? "+" : ""}${v.toFixed(d)}%`;

function delta(now, before, side) {
  if (!Number.isFinite(now) || !Number.isFinite(before) || before === 0) return dim("—");
  const change = ((now - before) / before) * 100;
  if (Math.abs(change) < 0.005) return dim("= 0.00%");
  const arrow = change > 0 ? "▲" : "▼";
  // A rising price is good news for a seller and bad news for a buyer.
  const good = side === "SELL" ? change > 0 : change < 0;
  return (good ? green : red)(`${arrow} ${pct(change)}`);
}

const BARS = "▁▂▃▄▅▆▇█";
export function sparkline(values, bins = 24) {
  const counts = histogram(values, bins);
  const max = Math.max(...counts, 1);
  return counts.map((c) => (c === 0 ? " " : BARS[Math.min(7, Math.floor((c / max) * 7.999))])).join("");
}

export function ago(ms) {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function describeFilters(q, payNames = []) {
  const parts = [];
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
export function renderMarket(m, { version, filters, previous, previousLabel, top = 5, cols = 100, alert } = {}) {
  const out = [];
  const ref = [m.buy?.stats.median, m.sell?.stats.median, m.buy?.stats.best, m.sell?.stats.best].find(Number.isFinite);
  const d = ref ? decimals(ref) : 2;
  const price = (v) => num(v, d);
  const sides = [m.buy && ["BUY", m.buy], m.sell && ["SELL", m.sell]].filter(Boolean);
  const when = new Date(m.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

  out.push("");
  out.push(` ${gold(bold("binancio"))} ${dim(version ?? "")}   ${bold(m.asset)} ${dim("⇄")} ${bold(m.fiat)}   ${dim(when)}`);
  out.push(` ${dim(filters)}`);
  out.push("");

  if (alert) out.push(` ${alert}`, "");

  const L = 16;
  const table = [];
  const row = (label, cells) => table.push([label, cells]);
  row("", sides.map(([side]) => bold(gold(`You ${side.toLowerCase()} ${m.asset}`))));

  if (sides.every(([, s]) => s.stats.count === 0)) {
    out.push(`   ${pad("", L)}${table[0][1].join("   ")}`);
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
      cut(`Since ${previousLabel}`, L - 1),
      sides.map(([side, s]) => delta(s.stats.median, previous[side.toLowerCase()]?.median, side))
    );
  }
  const C = Math.max(20, ...table.flatMap(([, cells]) => cells.map(width))) + 4;
  for (const [label, cells] of table) out.push(`   ${pad(dim(label), L)}${cells.map((c) => pad(c, C)).join("")}`.trimEnd());
  if (m.spread) {
    out.push("");
    out.push(`   ${pad(dim("Spread"), L)}${bold(`${price(m.spread.abs)} ${m.fiat}`)} ${dim(`(${m.spread.pct.toFixed(2)}% of mid ${price(m.spread.mid)})`)}`);
    if (m.spread.abs < 0) out.push(`   ${pad("", L)}${dim("Crossed book: the best ads on each side want different payment methods.")}`);
  }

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
      out.push(...renderAds(s.ads.slice(0, top), m, cols, price));
    }
  }
  out.push("");
  return out.join("\n");
}

function renderAds(ads, m, cols, price) {
  const lim = (a) => `${compact(a.minFiat)} – ${compact(a.maxFiat)}`;
  const fixed = [
    ["Price", Math.max(5, ...ads.map((a) => width(price(a.price)))), (a) => bold(price(a.price)), padL],
    [`Limits ${m.fiat}`, 15, lim, pad],
    [`${m.asset}`, 9, (a) => compact(a.available), padL],
    ["Advertiser", 18, (a) => cut(a.advertiser.name ?? "?", 15) + (a.advertiser.merchant ? gold(" ✓") : ""), pad],
    ["30d", 5, (a) => String(a.advertiser.monthOrders), padL],
    ["Done", 6, (a) => (a.advertiser.completion == null ? "—" : `${Math.round(a.advertiser.completion * 100)}%`), padL],
  ];
  const used = 3 + fixed.reduce((s, [, w]) => s + w + 2, 0);
  const methodsW = Math.max(10, cols - used - 1);
  const header = fixed.map(([h, w, , p]) => p(dim(h), w)).join("  ") + "  " + dim("Methods");
  const lines = [`   ${header}`];
  for (const a of ads) {
    const cells = fixed.map(([, w, f, p]) => p(f(a), w)).join("  ");
    lines.push(`   ${cells}  ${dim(cut(a.methods.join(", "), methodsW))}`);
  }
  return lines;
}

export function toJSON(m, { top = 5, query } = {}) {
  const side = (s) =>
    s && {
      total: s.total,
      stats: s.stats,
      top: s.ads.slice(0, top),
    };
  return JSON.stringify({ ...m, query, buy: side(m.buy), sell: side(m.sell) }, null, 2);
}

const csvCell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(m) {
  const head = ["side", "price", "available", "min_fiat", "max_fiat", "advertiser", "merchant", "orders_30d", "completion", "methods", "ad_id"];
  const rows = [head.join(",")];
  for (const [side, s] of [["BUY", m.buy], ["SELL", m.sell]]) {
    for (const a of s?.ads ?? []) {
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
