import { Command, InvalidArgumentError, Option } from "commander";
import { readFileSync } from "node:fs";
import { getMarket, listAssets, listFiats, listPayMethods } from "./market.js";
import { ago, describeFilters, num, renderByMethod, renderMarket, renderQuote, style, toCSV } from "./render.js";
import { byMethod } from "./stats.js";
import { BinancioError, buildQuery, marketReport, quoteReport, runQuote } from "./agent.js";
import { disableStore, lastSnapshot, loadPrefs, recordSnapshot, savePrefs, type Prefs, type Snapshot } from "./store.js";
import type { Market, Side } from "./types.js";

/** Options shared by the market view and `quote` (see addFilterOptions). */
interface FilterOptions {
  pay?: string[];
  merchants?: boolean;
  minOrders?: number;
  minCompletion?: number;
  top: number;
  band: number;
  fx: boolean;
  json?: boolean;
  history: boolean;
}

interface MarketOptions extends FilterOptions {
  payTypes?: string[];
  amount?: number;
  operation?: Side;
  /** Rows to list; `true` until the action fills in the default. */
  byMethod?: number | true;
  trim: boolean;
  /** Seconds between refreshes; `true` until the action fills in the default. */
  watch?: number | true;
  alertBelow?: number;
  alertAbove?: number;
  csv?: boolean;
  interactive?: boolean;
  ticker?: string;
  fiat?: string;
}

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
const { gold, bold, dim, red, green } = style;

/** "500000", "500_000", "500,000", "500k" and "1.5m" all parse. */
export function parseAmount(v: string | number): number {
  const m = String(v).trim().toLowerCase().replace(/[_,]/g, "").match(/^(\d+(?:\.\d+)?)([km]?)$/);
  if (!m) return NaN;
  const unit: Record<string, number> = { "": 1, k: 1e3, m: 1e6 };
  return Number(m[1]) * unit[m[2] ?? ""]!;
}
const positiveNumber = (label: string) => (v: string): number => {
  const n = parseAmount(v);
  if (!Number.isFinite(n) || n <= 0) throw new InvalidArgumentError(`${label} must be a positive number (500000, 500k, 1.5m).`);
  return n;
};
const percent = (v: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new InvalidArgumentError("Must be between 0 and 100.");
  return n;
};
const collect = (v: string, prev: string[] = []): string[] => [...prev, ...v.split(",").map((s) => s.trim()).filter(Boolean)];

function spinner(text: string): { stop(): void } {
  if (!process.stderr.isTTY) return { stop() {} };
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  let i = 0;
  const id = setInterval(() => process.stderr.write(`\r ${gold(frames[i++ % frames.length] ?? "")} ${dim(text)}`), 80);
  return {
    stop() {
      clearInterval(id);
      process.stderr.write("\r\x1b[2K");
    },
  };
}

async function interview(defaults: Prefs): Promise<{ asset: string; fiat: string; pay: string[]; amount: number | undefined }> {
  const [{ default: search }, { default: select }, { default: checkbox }, { default: input }] = await Promise.all([
    import("@inquirer/search"),
    import("@inquirer/select"),
    import("@inquirer/checkbox"),
    import("@inquirer/input"),
  ]);
  const fiats = await listFiats();
  const fiat = await search<string>({
    message: "Fiat currency",
    source: (term: string | undefined) => {
      const t = (term ?? defaults.fiat ?? "").toUpperCase();
      const list = fiats.filter((f) => f.code.includes(t)).map((f) => ({ name: `${f.code}  ${dim(f.symbol)}`, value: f.code }));
      // Binance's list misses some live markets (EUR, for one), so a typed code is always offered.
      if (/^[A-Z]{3}$/.test(t) && !list.some((f) => f.value === t)) list.unshift({ name: t, value: t });
      return list.length ? list : fiats.map((f) => ({ name: f.code, value: f.code }));
    },
  });
  const assets = await listAssets(fiat);
  const asset = await select<string>({
    message: "Crypto",
    choices: assets.map((a) => ({ name: `${a.code.padEnd(6)} ${dim(a.name ?? "")}`, value: a.code })),
    default: assets.some((a) => a.code === defaults.asset) ? defaults.asset : "USDT",
    pageSize: 12,
  });
  const methods = await listPayMethods(fiat);
  const previous = fiat === defaults.fiat ? defaults.pay ?? [] : [];
  const pay = methods.length
    ? await checkbox<string>({
        message: "Payment methods (space to pick, none = any)",
        choices: methods.map((m) => ({
          // Binance has a few methods with the same display name (two "Uala"s for ARS).
          name: methods.filter((o) => o.name === m.name).length > 1 ? `${m.name} ${dim(m.id)}` : m.name,
          value: m.id,
          checked: previous.includes(m.id),
        })),
        pageSize: 12,
      })
    : [];
  const amountText = await input({
    message: `Amount in ${fiat} you want to trade ${dim("(empty = any)")}`,
    validate: (v: string) => !v.trim() || Number(v.replace(/[_,.]/g, "")) > 0 || "Type a number or leave it empty",
  });
  const amount = amountText.trim() ? Number(amountText.replace(/[_,.]/g, "")) : undefined;
  return { asset, fiat, pay, amount };
}

function checkAlerts(m: Market, o: Pick<MarketOptions, "alertBelow" | "alertAbove">): string[] {
  const hits: string[] = [];
  if (o.alertBelow != null && m.buy && m.buy.stats.best <= o.alertBelow) {
    hits.push(`Buy ${m.asset} at ${num(m.buy.stats.best)} ${m.fiat} (≤ ${num(o.alertBelow)})`);
  }
  if (o.alertAbove != null && m.sell && m.sell.stats.best >= o.alertAbove) {
    hits.push(`Sell ${m.asset} at ${num(m.sell.stats.best)} ${m.fiat} (≥ ${num(o.alertAbove)})`);
  }
  return hits;
}

async function run(assetArg: string | undefined, fiatArg: string | undefined, o: MarketOptions & { watch?: number; byMethod?: number }): Promise<void> {
  if (o.history === false) disableStore();
  const prefs = loadPrefs();
  const machine = o.json || o.csv;
  const tty = process.stdin.isTTY && process.stdout.isTTY;

  let asset = assetArg ?? o.ticker;
  let fiat = fiatArg ?? o.fiat;
  let payNames = o.pay ?? [];
  let amount = o.amount;

  if (o.interactive || (!asset && !fiat && tty && !machine)) {
    console.log(`\n ${gold(bold("binancio"))} ${dim(version)}  ${dim("Binance P2P prices in your terminal")}\n`);
    const answers = await interview(prefs);
    ({ asset, fiat, amount } = answers);
    payNames = answers.pay;
    console.log(dim(`\n Next time skip the questions: binancio ${asset} ${fiat}${payNames.map((p) => ` --pay ${p}`).join("")}${amount ? ` --amount ${amount}` : ""}\n`));
  }

  // Fall back to the last market looked at.
  fiat ??= prefs.fiat;
  asset ??= fiat ? prefs.asset ?? "USDT" : undefined;
  if (!asset || !fiat) throw new BinancioError("missing_market", "Tell me which market: binancio <asset> <fiat>, e.g. binancio USDT ARS");

  // Also swaps "binancio ars usdt" into USDT/ARS.
  const built = await buildQuery({
    asset,
    fiat,
    side: o.operation,
    payMethods: payNames,
    amount,
    merchantsOnly: o.merchants,
    minOrders: o.minOrders,
    minCompletion: o.minCompletion,
    trim: o.trim,
    band: o.band,
    fx: o.fx,
  });
  const { query } = built;
  ({ asset, fiat } = query);
  const pay = built.payNames.map((name) => ({ name }));
  savePrefs({ asset, fiat, pay: query.payMethods });

  const key = [asset, fiat, query.side, ...query.payMethods.sort(), amount ?? "", o.merchants ? "m" : "", query.minOrders, query.minCompletion, o.trim === false ? "all" : o.band].join("|");
  const watch = o.watch;
  const filters = describeFilters(query, pay.map((m) => m.name));
  const cols = Math.min(process.stdout.columns || Number(process.env.COLUMNS) || 110, 140);

  const fetchOnce = async () => {
    const spin = machine ? { stop() {} } : spinner(`Reading ${asset}/${fiat} ads from Binance P2P…`);
    try {
      return await getMarket(query);
    } finally {
      spin.stop();
    }
  };

  const snapshotOf = (m: Market): Snapshot => ({
    key,
    at: m.at,
    buy: m.buy && { best: m.buy.stats.best, median: m.buy.stats.median },
    sell: m.sell && { best: m.sell.stats.best, median: m.sell.stats.median },
  });

  if (!watch) {
    const m = await fetchOnce();
    const prev = lastSnapshot(key);
    recordSnapshot(snapshotOf(m));
    const hits = checkAlerts(m, o);
    const methods = o.byMethod ? byMethod(m.buy?.ads, m.sell?.ads, { band: o.band, trim: o.trim }) : null;
    if (o.json) console.log(JSON.stringify(marketReport(m, { query, top: o.top, methods: Boolean(o.byMethod), methodRows: o.byMethod }), null, 2));
    else if (o.csv) console.log(toCSV(m));
    else {
      const alert = hits.length ? hits.map((h) => green(bold(`🔔 ${h}`))).join("\n ") : undefined;
      console.log(
        renderMarket(m, {
          version,
          filters,
          previous: prev,
          previousLabel: prev ? ago(Date.parse(m.at) - Date.parse(prev.at)) : null,
          top: o.top,
          cols,
          alert,
          fx: m.fx,
          band: o.band,
        })
      );
      if (methods) console.log(renderByMethod(m, methods, { cols, limit: o.byMethod }) + "\n");
      if (!prev && process.stdout.isTTY) console.log(dim(" Tip: run it again later to see the change, or use --watch.\n"));
    }
    // With alerts, the exit code says whether one fired: `binancio usdt ars --alert-below 1700 && notify`.
    if (o.alertBelow != null || o.alertAbove != null) process.exitCode = hits.length ? 0 : 3;
    return;
  }

  // Watch mode: redraw every N seconds and compare against the previous tick.
  let prev = lastSnapshot(key);
  let prevLabel = "last run";
  let alerted = false;
  for (;;) {
    let m: Market;
    try {
      m = await fetchOnce();
    } catch (err) {
      process.stderr.write(red(` ${(err as Error).message} — retrying in ${watch}s\n`));
      await new Promise((r) => setTimeout(r, watch * 1000));
      continue;
    }
    recordSnapshot(snapshotOf(m));
    const hits = checkAlerts(m, o);
    if (o.json) console.log(JSON.stringify(marketReport(m, { query, top: o.top, methods: Boolean(o.byMethod), methodRows: o.byMethod })));
    else {
      const alert = hits.length ? hits.map((h) => green(bold(`🔔 ${h}`))).join("\n ") : undefined;
      process.stdout.write("\x1b[2J\x1b[H");
      console.log(renderMarket(m, { version, filters, previous: prev, previousLabel: prevLabel, top: o.top, cols, alert, fx: m.fx, band: o.band }));
      if (o.byMethod) console.log(renderByMethod(m, byMethod(m.buy?.ads, m.sell?.ads, { band: o.band, trim: o.trim }), { cols, limit: o.byMethod }));
      console.log(dim(` Refreshing every ${watch}s · Ctrl+C to stop`));
    }
    if (hits.length && !alerted) process.stdout.write("\x07");
    alerted = hits.length > 0;
    prev = snapshotOf(m);
    prevLabel = "last refresh";
    await new Promise((r) => setTimeout(r, watch * 1000));
  }
}

/**
 * `binancio quote 500k ars usdt`: what that amount gets you right now.
 * The currency you have decides the side: fiat → you buy, crypto → you sell.
 */
async function quote(amount: number, have: string, want: string, o: FilterOptions): Promise<void> {
  if (o.history === false) disableStore();
  const spin = o.json ? { stop() {} } : spinner("Reading ads from Binance P2P…");
  let r;
  try {
    r = await runQuote({
      amount,
      have,
      want,
      payMethods: o.pay,
      merchantsOnly: o.merchants,
      minOrders: o.minOrders,
      minCompletion: o.minCompletion,
      band: o.band,
      fx: o.fx,
    });
  } finally {
    spin.stop();
  }
  if (o.json) {
    console.log(JSON.stringify(quoteReport(r, { top: o.top }), null, 2));
  } else {
    const cols = Math.min(process.stdout.columns || Number(process.env.COLUMNS) || 110, 140);
    const q = { side: r.side, amount, have: r.have, get: r.want, band: r.query.band };
    console.log(renderQuote(r.m, q, r.matches, { version, filters: describeFilters(r.query, r.payNames), top: o.top, cols, fx: r.m.fx }));
  }
  if (!r.matches.length) process.exitCode = 3;
}

type ListKind = "fiats" | "assets" | "methods";

async function listCommand(what: ListKind, fiatArg: string | undefined, o: { json?: boolean } = {}): Promise<void> {
  const out = (data: unknown, text: () => string) => console.log(o.json ? JSON.stringify(data, null, 2) : text());
  if (what === "fiats") {
    const fiats = await listFiats();
    out({ fiats }, () => fiats.map((f) => `${f.code}  ${dim(f.symbol)}`).join("\n"));
    return;
  }
  const fiat = (fiatArg ?? loadPrefs().fiat ?? "").toUpperCase();
  if (!fiat) throw new BinancioError("missing_fiat", `Which fiat? binancio ${what} <fiat>`);
  if (what === "assets") {
    const assets = await listAssets(fiat);
    out({ fiat, assets }, () => assets.map((a) => `${a.code.padEnd(10)} ${dim(a.name ?? "")}`).join("\n"));
  } else {
    const methods = await listPayMethods(fiat);
    out({ fiat, methods }, () => methods.map((m) => `${m.name.padEnd(28)} ${dim(m.id)}`).join("\n"));
  }
}

/** Filters shared by the market view and `quote`. */
function addFilterOptions(cmd: Command): Command {
  return cmd
    .option("-p, --pay <methods>", "only ads with these payment methods (repeat or comma-separate)", collect)
    .option("-m, --merchants", "only verified merchants")
    .option("--min-orders <n>", "advertiser's minimum orders in the last 30 days", positiveNumber("--min-orders"))
    .option("--min-completion <pct>", "advertiser's minimum completion rate, 0–100", percent)
    .option("-n, --top <n>", "how many of the best ads to list (0 hides them)", (v) => Math.max(0, parseInt(v, 10) || 0), 5)
    .option("--band <pct>", "ads within this % of the top of the book count as the market", percent, 5)
    .option("--no-fx", "skip local dollar rates (ARS, VES)")
    .option("--json", "print JSON")
    .option("--no-history", "don't read or write local history and preferences");
}

export async function main(argv: string[] = process.argv): Promise<void> {
  const program = new Command();
  program
    .name("binancio")
    .description("Binance P2P prices in your terminal: best price, median, spread and the best ads for any crypto/fiat pair.")
    .version(version, "-v, --version")
    .enablePositionalOptions()
    .argument("[asset]", "crypto to price, e.g. USDT, BTC, ETH")
    .argument("[fiat]", "fiat currency, e.g. ARS, VES, COP, EUR");
  addFilterOptions(program)
    .addOption(new Option("--pay-types <methods>", "alias of --pay").argParser(collect).hideHelp())
    .option("-a, --amount <fiat>", "only ads that accept this fiat amount (500000, 500k)", positiveNumber("Amount"))
    .addOption(
      new Option("-o, --operation <side>", "only one side of the market: BUY or SELL").argParser((v: string) => {
        const up = v.toUpperCase();
        if (up !== "BUY" && up !== "SELL") throw new InvalidArgumentError("Use BUY or SELL.");
        return up;
      })
    )
    .option("-b, --by-method [rows]", "best price per payment method (default 10 rows)", (v: string) => Math.max(1, parseInt(v, 10) || 10))
    .option("--no-trim", "count every ad, even far off-market ones")
    .option("-w, --watch [seconds]", "refresh every N seconds (default 30)", (v: string) => Math.max(10, Number(v) || 30))
    .option("--alert-below <price>", "alert when the best price to buy is at or below this", positiveNumber("--alert-below"))
    .option("--alert-above <price>", "alert when the best price to sell is at or above this", positiveNumber("--alert-above"))
    .option("--csv", "print every ad as CSV")
    .option("-i, --interactive", "pick the market from menus")
    // v1 flags, still accepted.
    .addOption(new Option("-t, --ticker <asset>").hideHelp())
    .addOption(new Option("-f, --fiat <fiat>").hideHelp())
    .addHelpText(
      "after",
      `
Examples:
  $ binancio usdt ars                      both sides of USDT/ARS
  $ binancio quote 500k ars usdt           what 500,000 ARS buys right now
  $ binancio quote 300 usdt ars            what 300 USDT sells for
  $ binancio usdt ars -b                   best price per payment method
  $ binancio usdt eur --pay sepa,wise      only those payment methods
  $ binancio usdt ves -a 50k -m            merchants that take 50,000 VES
  $ binancio usdt ars -w 20                live, every 20 seconds
  $ binancio usdt ars --alert-below 1700 && say "buy"
  $ binancio usdt ars --json | jq .spread
  $ binancio methods ars                   payment methods for ARS

The exit code is 3 when --alert-below/--alert-above did not fire.`
    )
    .action(async (asset: string | undefined, fiat: string | undefined, o: MarketOptions) => {
      if (o.payTypes) o.pay = [...(o.pay ?? []), ...o.payTypes.filter((p) => p !== "*")];
      await run(asset, fiat, { ...o, watch: o.watch === true ? 30 : o.watch, byMethod: o.byMethod === true ? 10 : o.byMethod });
    });

  addFilterOptions(
    program
      .command("quote")
      .description("what an amount gets you right now: binancio quote 500k ars usdt")
      .argument("<amount>", "how much you have (500000, 500k, 1.5m)", positiveNumber("Amount"))
      .argument("<have>", "the currency you have")
      .argument("<want>", "the currency you want")
  )
    .addHelpText("after", "\nThe exit code is 3 when no ad takes the amount.")
    .action((amount: number, have: string, want: string, o: FilterOptions) => quote(amount, have, want, o));

  for (const what of ["fiats", "assets", "methods"] as const) {
    const cmd = program.command(what).description(
      { fiats: "list fiat currencies", assets: "list cryptos tradable for a fiat", methods: "list payment methods for a fiat" }[what]
    );
    if (what !== "fiats") cmd.argument("[fiat]");
    cmd.option("--json", "print JSON");
    cmd.action((...args: unknown[]) => {
      const o = args.at(-2) as { json?: boolean };
      return listCommand(what, typeof args[0] === "string" ? args[0] : undefined, o);
    });
  }

  program
    .command("mcp")
    .description("run as an MCP server over stdio, for Claude, Codex, Cursor and other agents")
    .action(async () => {
      const { serve } = await import("./mcp.js");
      await serve({ version });
    });

  try {
    await program.parseAsync(argv);
  } catch (e) {
    const err = e as { name?: string; message?: string; userFacing?: boolean; cause?: { code?: string } } | undefined;
    if (err?.name === "ExitPromptError") {
      process.exitCode = 130;
      return;
    }
    const known = err?.userFacing || err?.name === "BinanceError";
    const msg = known ? String(err?.message) : `Could not reach Binance P2P: ${err?.cause?.code ?? err?.message ?? String(e)}`;
    if (argv.includes("--json")) {
      // Agents parse this; the code is stable, the message is for people.
      const code = e instanceof BinancioError ? e.code : err?.name === "BinanceError" ? "binance_error" : "network_error";
      console.error(JSON.stringify({ error: { code, message: msg } }));
    } else {
      console.error(`\n ${red("✖")} ${msg}\n`);
    }
    process.exitCode = 1;
  }
}
