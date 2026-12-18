import { Command, InvalidArgumentError, Option } from "commander";
import { readFileSync } from "node:fs";
import { getMarket, listAssets, listFiats, listPayMethods, resolvePayMethods } from "./market.js";
import { ago, describeFilters, num, renderMarket, style, toCSV, toJSON } from "./render.js";
import { disableStore, lastSnapshot, loadPrefs, recordSnapshot, savePrefs } from "./store.js";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const { gold, bold, dim, red, green } = style;
// Only used to spot swapped arguments; any asset Binance lists still works.
const CRYPTO = new Set(["USDT", "USDC", "FDUSD", "BTC", "ETH", "BNB", "SOL", "XRP", "DOGE", "ADA", "TRX", "TON", "DAI", "WLD", "TRUMP"]);

const positiveNumber = (label) => (v) => {
  const n = Number(String(v).replace(/[_,]/g, ""));
  if (!Number.isFinite(n) || n <= 0) throw new InvalidArgumentError(`${label} must be a positive number.`);
  return n;
};
const percent = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new InvalidArgumentError("Must be between 0 and 100.");
  return n;
};
const collect = (v, prev = []) => [...prev, ...v.split(",").map((s) => s.trim()).filter(Boolean)];

function spinner(text) {
  if (!process.stderr.isTTY) return { stop() {} };
  const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  let i = 0;
  const id = setInterval(() => process.stderr.write(`\r ${gold(frames[i++ % frames.length])} ${dim(text)}`), 80);
  return {
    stop() {
      clearInterval(id);
      process.stderr.write("\r\x1b[2K");
    },
  };
}

async function interview(defaults) {
  const [{ default: search }, { default: select }, { default: checkbox }, { default: input }] = await Promise.all([
    import("@inquirer/search"),
    import("@inquirer/select"),
    import("@inquirer/checkbox"),
    import("@inquirer/input"),
  ]);
  const fiats = await listFiats();
  const fiat = await search({
    message: "Fiat currency",
    source: (term) => {
      const t = (term ?? defaults.fiat ?? "").toUpperCase();
      const list = fiats.filter((f) => f.code.includes(t)).map((f) => ({ name: `${f.code}  ${dim(f.symbol)}`, value: f.code }));
      // Binance's list misses some live markets (EUR, for one), so a typed code is always offered.
      if (/^[A-Z]{3}$/.test(t) && !list.some((f) => f.value === t)) list.unshift({ name: t, value: t });
      return list.length ? list : fiats.map((f) => ({ name: f.code, value: f.code }));
    },
  });
  const assets = await listAssets(fiat);
  const asset = await select({
    message: "Crypto",
    choices: assets.map((a) => ({ name: `${a.code.padEnd(6)} ${dim(a.name ?? "")}`, value: a.code })),
    default: assets.some((a) => a.code === defaults.asset) ? defaults.asset : "USDT",
    pageSize: 12,
  });
  const methods = await listPayMethods(fiat);
  const previous = fiat === defaults.fiat ? defaults.pay ?? [] : [];
  const pay = methods.length
    ? await checkbox({
        message: "Payment methods (space to pick, none = any)",
        choices: methods.map((m) => ({ name: m.name, value: m.id, checked: previous.includes(m.id) })),
        pageSize: 12,
      })
    : [];
  const amountText = await input({
    message: `Amount in ${fiat} you want to trade ${dim("(empty = any)")}`,
    validate: (v) => !v.trim() || Number(v.replace(/[_,.]/g, "")) > 0 || "Type a number or leave it empty",
  });
  const amount = amountText.trim() ? Number(amountText.replace(/[_,.]/g, "")) : undefined;
  return { asset, fiat, pay, amount };
}

function checkAlerts(m, o) {
  const hits = [];
  if (o.alertBelow != null && m.buy && m.buy.stats.best <= o.alertBelow) {
    hits.push(`Buy ${m.asset} at ${num(m.buy.stats.best)} ${m.fiat} (≤ ${num(o.alertBelow)})`);
  }
  if (o.alertAbove != null && m.sell && m.sell.stats.best >= o.alertAbove) {
    hits.push(`Sell ${m.asset} at ${num(m.sell.stats.best)} ${m.fiat} (≥ ${num(o.alertAbove)})`);
  }
  return hits;
}

async function run(assetArg, fiatArg, o) {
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
  if (!asset || !fiat) {
    throw Object.assign(new Error("Tell me which market: binancio <asset> <fiat>, e.g. binancio USDT ARS"), { userFacing: true });
  }
  asset = asset.toUpperCase();
  fiat = fiat.toUpperCase();

  // Accept "binancio ars usdt" too.
  if (CRYPTO.has(fiat) && !CRYPTO.has(asset)) [asset, fiat] = [fiat, asset];

  const pay = await resolvePayMethods(fiat, payNames);
  const query = {
    asset,
    fiat,
    side: o.operation ?? "BOTH",
    payMethods: pay.map((m) => m.id),
    amount,
    merchantsOnly: o.merchants,
    minOrders: o.minOrders ?? 0,
    minCompletion: o.minCompletion ?? 0,
    trim: o.trim,
    band: o.band,
  };
  savePrefs({ asset, fiat, pay: query.payMethods });

  const key = [asset, fiat, query.side, ...query.payMethods.sort(), amount ?? "", o.merchants ? "m" : "", query.minOrders, query.minCompletion, o.trim === false ? "all" : o.band].join("|");
  const filters = describeFilters(query, pay.map((m) => m.name));
  const cols = Math.min(process.stdout.columns || 110, 140);

  const fetchOnce = async () => {
    const spin = machine ? { stop() {} } : spinner(`Reading ${asset}/${fiat} ads from Binance P2P…`);
    try {
      return await getMarket(query);
    } finally {
      spin.stop();
    }
  };

  const snapshotOf = (m) => ({
    key,
    at: m.at,
    buy: m.buy && { best: m.buy.stats.best, median: m.buy.stats.median },
    sell: m.sell && { best: m.sell.stats.best, median: m.sell.stats.median },
  });

  if (!o.watch) {
    const m = await fetchOnce();
    const prev = lastSnapshot(key);
    recordSnapshot(snapshotOf(m));
    const hits = checkAlerts(m, o);
    if (o.json) console.log(toJSON(m, { top: o.top, query }));
    else if (o.csv) console.log(toCSV(m));
    else {
      const alert = hits.length ? hits.map((h) => green(bold(`🔔 ${h}`))).join("\n ") : undefined;
      console.log(
        renderMarket(m, {
          version,
          filters,
          previous: prev,
          previousLabel: prev && ago(Date.parse(m.at) - Date.parse(prev.at)),
          top: o.top,
          cols,
          alert,
        })
      );
      if (!prev && process.stdout.isTTY) console.log(dim(" Tip: run it again later to see how prices moved, or add --watch to follow them live.\n"));
    }
    // With alerts, the exit code says whether one fired: `binancio usdt ars --alert-below 1700 && notify`.
    if (o.alertBelow != null || o.alertAbove != null) process.exitCode = hits.length ? 0 : 3;
    return;
  }

  // Watch mode: redraw every N seconds and compare against the previous tick.
  let prev = lastSnapshot(key);
  let prevLabel = prev && "last run";
  let alerted = false;
  for (;;) {
    let m;
    try {
      m = await fetchOnce();
    } catch (err) {
      process.stderr.write(red(` ${err.message} — retrying in ${o.watch}s\n`));
      await new Promise((r) => setTimeout(r, o.watch * 1000));
      continue;
    }
    recordSnapshot(snapshotOf(m));
    const hits = checkAlerts(m, o);
    if (o.json) console.log(JSON.stringify(JSON.parse(toJSON(m, { top: o.top, query }))));
    else {
      const alert = hits.length ? hits.map((h) => green(bold(`🔔 ${h}`))).join("\n ") : undefined;
      process.stdout.write("\x1b[2J\x1b[H");
      console.log(renderMarket(m, { version, filters, previous: prev, previousLabel: prevLabel, top: o.top, cols, alert }));
      console.log(dim(` Refreshing every ${o.watch}s · Ctrl+C to stop`));
    }
    if (hits.length && !alerted) process.stdout.write("\x07");
    alerted = hits.length > 0;
    prev = snapshotOf(m);
    prevLabel = "last refresh";
    await new Promise((r) => setTimeout(r, o.watch * 1000));
  }
}

async function listCommand(what, fiatArg) {
  if (what === "fiats") {
    const fiats = await listFiats();
    console.log(fiats.map((f) => `${f.code}  ${dim(f.symbol)}`).join("\n"));
    return;
  }
  const fiat = (fiatArg ?? loadPrefs().fiat ?? "").toUpperCase();
  if (!fiat) throw Object.assign(new Error(`Which fiat? binancio ${what} <fiat>`), { userFacing: true });
  if (what === "assets") {
    const assets = await listAssets(fiat);
    console.log(assets.map((a) => `${a.code.padEnd(10)} ${dim(a.name ?? "")}`).join("\n"));
  } else {
    const methods = await listPayMethods(fiat);
    console.log(methods.map((m) => `${m.name.padEnd(28)} ${dim(m.id)}`).join("\n"));
  }
}

export async function main(argv = process.argv) {
  const program = new Command();
  program
    .name("binancio")
    .description("Binance P2P prices in your terminal: best price, median, spread and the best ads for any crypto/fiat pair.")
    .version(version, "-v, --version")
    .argument("[asset]", "crypto to price, e.g. USDT, BTC, ETH")
    .argument("[fiat]", "fiat currency, e.g. ARS, VES, COP, EUR")
    .option("-p, --pay <methods>", "only ads with these payment methods (repeat or comma-separate)", collect)
    .addOption(new Option("--pay-types <methods>", "alias of --pay").argParser(collect).hideHelp())
    .option("-a, --amount <fiat>", "only ads that accept this fiat amount", positiveNumber("Amount"))
    .addOption(
      new Option("-o, --operation <side>", "only one side of the market: BUY or SELL").argParser((v) => {
          const up = v.toUpperCase();
          if (up !== "BUY" && up !== "SELL") throw new InvalidArgumentError("Use BUY or SELL.");
          return up;
        })
    )
    .option("-m, --merchants", "only verified merchants")
    .option("--min-orders <n>", "advertiser's minimum orders in the last 30 days", positiveNumber("--min-orders"))
    .option("--min-completion <pct>", "advertiser's minimum completion rate, 0–100", percent)
    .option("-n, --top <n>", "how many of the best ads to list (0 hides them)", (v) => Math.max(0, parseInt(v, 10) || 0), 5)
    .option("--band <pct>", "ads within this % of the top of the book count as the market", percent, 5)
    .option("--no-trim", "count every ad, even far off-market ones")
    .option("-w, --watch [seconds]", "refresh every N seconds (default 30)", (v) => Math.max(10, Number(v) || 30))
    .option("--alert-below <price>", "alert when the best price to buy is at or below this", positiveNumber("--alert-below"))
    .option("--alert-above <price>", "alert when the best price to sell is at or above this", positiveNumber("--alert-above"))
    .option("--json", "print JSON (one line per refresh with --watch)")
    .option("--csv", "print every ad as CSV")
    .option("-i, --interactive", "pick the market from menus")
    .option("--no-history", "don't read or write local history and preferences")
    // v1 flags, still accepted.
    .addOption(new Option("-t, --ticker <asset>").hideHelp())
    .addOption(new Option("-f, --fiat <fiat>").hideHelp())
    .addHelpText(
      "after",
      `
Examples:
  $ binancio usdt ars                      both sides of USDT/ARS
  $ binancio usdt eur --pay sepa,wise      only those payment methods
  $ binancio usdt ves -a 50000 -m          merchants that take 50,000 VES
  $ binancio usdt ars -w 20                live, every 20 seconds
  $ binancio usdt ars --alert-below 1700 && say "buy"
  $ binancio usdt ars --json | jq .spread
  $ binancio methods ars                   payment methods for ARS

The exit code is 3 when --alert-below/--alert-above did not fire.`
    )
    .action(async (asset, fiat, o) => {
      if (o.watch === true) o.watch = 30;
      if (o.payTypes) o.pay = [...(o.pay ?? []), ...o.payTypes.filter((p) => p !== "*")];
      await run(asset, fiat, o);
    });

  for (const what of ["fiats", "assets", "methods"]) {
    const cmd = program.command(what).description(
      { fiats: "list fiat currencies", assets: "list cryptos tradable for a fiat", methods: "list payment methods for a fiat" }[what]
    );
    if (what !== "fiats") cmd.argument("[fiat]");
    cmd.action((fiat) => listCommand(what, typeof fiat === "string" ? fiat : undefined));
  }

  try {
    await program.parseAsync(argv);
  } catch (err) {
    if (err?.name === "ExitPromptError") {
      process.exitCode = 130;
      return;
    }
    const msg = err?.userFacing || err?.name === "BinanceError" ? err.message : `Could not reach Binance P2P: ${err?.cause?.code ?? err?.message ?? err}`;
    console.error(`\n ${red("✖")} ${msg}\n`);
    process.exitCode = 1;
  }
}
