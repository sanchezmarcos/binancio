# Changelog

All notable changes to Binancio. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [2.0.0] - 2026-12-18

A rewrite. 1.x printed the minimum, median and maximum price of one side of the market; 2.0 shows what the market really pays on both sides, answers "how much do I get for this amount", puts P2P next to the local dollar and works for AI agents as well as people. If you're coming from 1.x, read [Upgrading from 1.x](#upgrading-from-1x) first.

### Added

- **Both sides at once.** Every run shows the buy and sell side together: best price, median, volume-weighted average, middle-80% range, ad count and liquidity, plus the spread between the best buy and sell prices.
- **Off-market ads filtered out.** Stats count only ads within 5% of the median of the 20 best ones, so lowball tails and lone far-off ads no longer drag the numbers around. `--band <pct>` changes the width; `--no-trim` counts everything.
- **Best ads.** The top ads on each side with their limits, availability, advertiser's 30-day orders and completion rate, merchant badge and payment methods (`-n, --top <n>`; `0` hides them).
- **Risk flags.** Ads get a ⚠ when the advertiser has fewer than 10 orders in 30 days or a completion rate under 90%, or when the price is far from the market.
- **`binancio quote <amount> <have> <want>`.** What an amount gets you right now, e.g. `quote 500k ars usdt` or `quote 300 usdt ars`. It counts only ads whose limits and availability fit the amount, because a P2P order fills against a single ad, and compares the result with the median and the reference dollar. Exits with code 3 when no ad takes the amount.
- **Best price per payment method** (`-b, --by-method [rows]`): best buy and sell price, ad count and spread for Mercado Pago, Uala, bank transfer and the rest. Negative spreads within one method are marked with ⇄.
- **Local dollar.** For USD stablecoins in ARS: the official, MEP, CCL and blue dollar next to P2P, and the gap to MEP. For VES: BCV and parallel. Rates come from dolarapi.com, cached for 5 minutes; if that fails the line is left out. `--no-fx` turns it off.
- **Filters.** `--amount <fiat>` (only ads that take that amount in one order), several payment methods at once (`--pay mercadopago,uala`, names matched loosely), `--merchants`, `--min-orders <n>` and `--min-completion <pct>`.
- **`--watch [seconds]`** redraws the market every N seconds (30 by default) with the change since the last refresh.
- **Alerts.** `--alert-below <price>` fires when the best price to buy drops to that level and `--alert-above <price>` when the best price to sell reaches it. The exit code says whether it fired (0 yes, 3 no), so `binancio usdt ars --alert-below 1700 && notify` works from cron; with `--watch`, the terminal bell rings.
- **Change since your last check.** Each run is recorded in `~/.local/state/binancio`, and the next run of the same market shows how the median moved. Your last market and payment methods are remembered in `~/.config/binancio`. `--no-history` turns both off.
- **Positional arguments.** `binancio usdt ars`, in either order and any case. With no arguments in a terminal, menus let you search fiats, pick the crypto and several payment methods, and type an amount; at the end it prints the command that skips the questions next time.
- **Catalog commands.** `binancio fiats`, `binancio assets <fiat>` and `binancio methods <fiat>`. Fiats, assets and payment methods now come live from Binance (cached for a day), so new ones work without a release.
- **Output for scripts.** `--json` on every command, with a stable shape (`schemaVersion`, a `legend` explaining each side, `null` instead of `NaN`); one JSON line per refresh with `--watch`. `--csv` dumps every ad on both sides. With `--json`, errors go to stderr as `{"error":{"code","message"}}` with stable codes: `missing_market`, `missing_fiat`, `bad_side`, `bad_amount`, `bad_quote_pair`, `unknown_payment_method`, `binance_error` and `network_error`.
- **MCP server** (`binancio mcp`) for Claude Code, Codex, Cursor and other agents, with five read-only tools: `get_p2p_market`, `quote_p2p_amount`, `list_payment_methods`, `list_p2p_assets` and `list_p2p_fiats`. It adds no runtime dependency. Install with `claude mcp add binancio -- npx -y binancio mcp` or `codex mcp add binancio -- npx -y binancio mcp`.
- **Agent skill** in `skills/binancio/SKILL.md` for Claude Code and Codex: when to use Binancio and how to read its numbers.
- **JavaScript API:** `import { getMarket } from "binancio"`, plus the stats, quote and catalog helpers.
- **Tests:** 36 offline tests with `node --test`, including the official MCP client talking to `binancio mcp` over stdio.

### Changed

- **Requires Node.js 20 or newer.** The package is now ESM.
- **Faster.** Pages of 100 ads fetched in parallel (3 requests for a typical market instead of 14 in series), with a timeout and retries on network errors, 429 and 5xx.
- **New terminal output.** The ASCII logo, emoji lines and the closing message are replaced by an aligned table with consistent decimals per market, a sparkline of prices, and colors only on a terminal (`NO_COLOR` is respected). It fits 80 columns: the ads table drops its less important columns first. Width also follows `$COLUMNS` when output is piped.
- **Clearer errors.** An unknown payment method suggests close names (`Did you mean: Mercadopago?`); an empty market says so instead of crashing.
- Amounts accept `500000`, `500_000`, `500,000`, `500k` and `1.5m`.
- The license field in `package.json` says MIT, matching `LICENSE` (it said ISC).

### Fixed

- Flags were case-sensitive: `-t eth` or `-o buy` failed. Codes and sides are now case-insensitive.
- A market with no ads (for example a payment method nobody offers) hung at "Fetching page 1". It now says there are no ads.
- The minimum and median were dragged by off-market ads: in December 2026, 1.3.0 reported a minimum USDT/ARS sell price of 96 with the market at 1,740. See off-market filtering above.
- The asset list no longer offers BUSD, which Binance retired, and now includes USDC, FDUSD, SOL and the rest of what Binance lists.

### Removed

- The hardcoded lists of fiats and payment methods (about 400 lines), replaced by the live catalogs.
- The donation message at the end of each run, the Ethereum address and Gumroad link in the README, and `.github/FUNDING.yml`.

### Upgrading from 1.x

- Install Node.js 20 or newer.
- `binancio` with no arguments still asks; `binancio usdt ars` is the new short form.
- The 1.x flags still work: `-t/--ticker`, `-f/--fiat`, `-o/--operation` and `-p/--pay-types`. Without `-o`, you now get both sides.
- If you used the library: the package is ESM and the entry point is `getMarket` (see the README).

## [1.3.0] - 2022-08-15

### Added

- More fiat currencies and payment methods in the menus and flags. Thanks to [elzorrorebelde](https://github.com/elzorrorebelde) (#18).

### Changed

- Dependencies updated.

### Fixed

- "Minimun"/"Maximun" typos in the output. Thanks to [SmartManoj](https://github.com/SmartManoj) (#17).

## [1.2.0] - 2022-03-15

### Added

- Filter by payment method: `-p, --pay-types <type>` and a question in interactive mode. Thanks to [redet-G](https://github.com/redet-G) (#9).

### Fixed

- Prices were truncated to whole numbers; they now keep their decimals (#7). Also by [redet-G](https://github.com/redet-G) (#9).

## [1.1.3] - 2021-07-24

### Fixed

- Minimum and maximum prices were swapped for sell orders (#6).

## [1.1.2] - 2021-06-08

### Changed

- Package metadata and README only.

## [1.1.1] - 2021-06-03

### Changed

- README and packaging fixes.

## [1.1.0] - 2021-06-03

### Added

- Flags to skip the questions: `-t, --ticker`, `-f, --fiat` and `-o, --operation`, e.g. `npx binancio --ticker ETH --fiat USD --operation BUY`.
- A closing message with an Ethereum address for donations.

### Fixed

- Requests are spaced out to stay under Binance's rate limit.

## [1.0.0] - 2021-06-02

### Changed

- Prices come from Binance's public P2P API instead of scraping the P2P web page, which broke every time Binance changed its HTML.

## 0.0.x - 2021-03-24 to 2021-05-29

Early versions that scraped the Binance P2P web page. Not available on npm.

[2.0.0]: https://github.com/sanchezmarcos/binancio/pull/26
[1.3.0]: https://github.com/sanchezmarcos/binancio/compare/1.2.0...9f010a6
[1.2.0]: https://github.com/sanchezmarcos/binancio/compare/1.1.3...1.2.0
[1.1.3]: https://github.com/sanchezmarcos/binancio/compare/1.1.1...1.1.3
[1.1.2]: https://github.com/sanchezmarcos/binancio/compare/1.1.1...ee27789
[1.1.1]: https://github.com/sanchezmarcos/binancio/compare/1.0.0...1.1.1
[1.1.0]: https://github.com/sanchezmarcos/binancio/compare/1.0.0...1.1.1
[1.0.0]: https://github.com/sanchezmarcos/binancio/compare/0.0.9...1.0.0
