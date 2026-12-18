# Binancio — Binance P2P prices in your terminal

Binancio reads every ad on Binance P2P for a crypto/fiat pair and tells you what the market really pays: the best price on each side, the median, the spread, the best price per payment method, how prices moved since you last looked, and the best ads to take right now. Ask it what an amount gets you, and in Argentina and Venezuela it puts P2P next to the official and parallel dollar.

<p align="center"><img width="100%" src="docs/demo.gif" alt="Binancio picking a market from menus, then a quote for 500,000 ARS and the best price per payment method"></p>

```sh
npx binancio usdt ars
```

```
 binancio 2.0.0   USDT ⇄ ARS   Dec 18, 05:26 PM
 any payment method

                   You buy USDT            You sell USDT
   Best price      1,742.00                1,740.06
   Median          1,755.00                1,727.66
   Weighted avg    1,769.53                1,705.73
   Middle 80%      1,744.90 – 1,799.99     1,681.05 – 1,737.30
   Ads             232 +44 off-market      269 +222 off-market
   Liquidity       878.2K USDT             4.2M USDT
   Since 2h ago    ▼ -0.40%                ▲ +0.12%

   Spread          1.94 ARS (0.11% of mid 1,741.03)

   Dollar          Official 1,650 · MEP 1,661 · CCL 1,748 · Blue 1,690
   P2P vs MEP      buy +4.9% · sell +4.7%

   Buy prices      1,742.00 ██▆▄▂▂▃▄▃▁▂▁▁▂▂▂ ▂▁▁▁▁▁▁ 1,830.15
   Sell prices     1,653.02 ▁▂▁▁▁▁▁▂ ▁▁▁▃▁▂▃▂▄▂▂▄▅██ 1,740.06

 Best 3 ads to buy USDT
      Price  Limits ARS            USDT  Advertiser            30d    Done  Methods
   1,742.00  9.8M – 9.8M           6.3K  trader_one             12    100%  Mercadopago, Uala
   1,743.45  10K – 15.2K           8.71  trader_two            372    100%  Mercadopago, Uala, Bank Transfer…
   1,743.99  7.8K – 408.3K       234.09  trader_three ✓        516    100%  Mercadopago, Naranja X, Lemon Ca…
```

## Usage

```sh
binancio usdt ars                        # both sides of the market
binancio quote 500k ars usdt             # what 500,000 ARS buys right now
binancio quote 300 usdt ars              # what 300 USDT sells for
binancio usdt ars -b                     # best price per payment method
binancio                                 # pick from menus (remembers your last choice)
binancio usdt ars --pay mercadopago,uala # only these payment methods
binancio usdt ars --amount 500000        # only ads that take 500,000 ARS in one order
binancio usdt ves -m --min-completion 98 # merchants with ≥ 98% completion
binancio usdt ars --watch 20             # live, every 20 seconds
binancio usdt ars -o sell                # one side only
binancio methods ars                     # payment methods for a fiat
binancio assets ars                      # cryptos tradable for a fiat
```

### Quotes

`binancio quote <amount> <have> <want>` answers "how much do I get?". The currency you have decides the side: fiat means you buy, crypto means you sell. It only counts ads whose limits and availability fit the amount, picks the one that gives you the most, and compares it with a median ad and, for ARS and VES, with the reference dollar. Amounts take `500000`, `500_000`, `500k` or `1.5m`. The exit code is 3 when no ad takes the amount.

```
 binancio 2.0.0   500,000 ARS → USDT

   You get         286.63 USDT at 1,744.40 ARS/USDT
   At the median   284.90 USDT (best ad gives +1.73 more)
   At MEP          300.97 USDT (1,661.30 ARS/USD)
   Ads that fit    193 of 279
```

### Best price by payment method

`-b, --by-method [rows]` adds a table with the best buy and sell price, ad count and spread for each payment method. A negative spread there means someone sells cheaper than someone else buys with the same method, and it is marked with ⇄.

### Local dollar

For USD stablecoins in ARS and VES, Binancio shows the local dollar rates (official, MEP, CCL and blue for Argentina; BCV and parallel for Venezuela, from [dolarapi.com](https://dolarapi.com)) and how far P2P sits from the reference one. `--no-fx` turns it off.

### Risk flags

Ads are marked with ⚠ when the advertiser has fewer than 10 orders in 30 days, a completion rate under 90%, or a price far from the rest of the market. Not proof of anything, just worth a second look.

Arguments go in either order (`binancio ars usdt` works) and are case-insensitive. Payment methods match loosely: `mercadopago`, `"Mercado Pago"` and `MercadoPagoNew` are the same.

### Alerts

`--alert-below` fires when the best price to **buy** drops to that level; `--alert-above` fires when the best price to **sell** reaches it. Without `--watch` the exit code says whether it fired (0 yes, 3 no), so it composes with anything:

```sh
binancio usdt ars --alert-below 1700 && say "time to buy"
*/5 * * * * binancio usdt ars --alert-above 1800 && notify-send "sell now"
```

With `--watch`, the terminal bell rings when an alert starts firing.

### For scripts

```sh
binancio usdt ars --json | jq '.buy.median'
binancio quote 500k ars usdt --json | jq '.best.receive'
binancio usdt ars --json --watch 60 >> prices.jsonl   # one JSON line per refresh
binancio usdt ars --csv > ads.csv                      # every ad, both sides
binancio methods ars --json                            # also: assets, fiats
```

JSON reports carry `schemaVersion` and a `legend` explaining each side. With `--json`, errors go to stderr as `{"error":{"code","message"}}` with exit code 1; the codes are `missing_market`, `missing_fiat`, `bad_side`, `bad_amount`, `bad_quote_pair`, `unknown_payment_method`, `binance_error` and `network_error`.

Or use it as a library:

```js
import { getMarket } from "binancio";

const m = await getMarket({ asset: "USDT", fiat: "ARS", payMethods: ["MercadoPagoNew"] });
console.log(m.buy.stats.best, m.sell.stats.best, m.spread.pct);
```

### With AI agents (Claude, Codex, Cursor…)

Binancio is an [MCP](https://modelcontextprotocol.io) server too, so agents can ask it for P2P prices directly. It exposes five read-only tools: `get_p2p_market`, `quote_p2p_amount`, `list_payment_methods`, `list_p2p_assets` and `list_p2p_fiats`.

```sh
# Claude Code
claude mcp add binancio -- npx -y binancio mcp

# Codex
codex mcp add binancio -- npx -y binancio mcp
```

Any other MCP client (Claude Desktop, Cursor, Windsurf…) takes the same command in its config:

```json
{ "mcpServers": { "binancio": { "command": "npx", "args": ["-y", "binancio", "mcp"] } } }
```

Then ask things like *"¿a cuánto está el USDT con Mercado Pago?"* or *"how many USDT do I get for 500k ARS, and how does that compare with the MEP dollar?"*.

There is also a skill that teaches agents when to use Binancio and how to read its numbers (it works with or without the MCP server). For Claude Code:

```sh
mkdir -p ~/.claude/skills/binancio
curl -fsSL https://raw.githubusercontent.com/sanchezmarcos/binancio/master/skills/binancio/SKILL.md -o ~/.claude/skills/binancio/SKILL.md
```

For Codex, put the same file in `~/.codex/skills/binancio/SKILL.md`.

### All options

```
-p, --pay <methods>     only ads with these payment methods (repeat or comma-separate)
-a, --amount <fiat>     only ads that accept this fiat amount (500000, 500k)
-o, --operation <side>  only one side of the market: BUY or SELL
-m, --merchants         only verified merchants
--min-orders <n>        advertiser's minimum orders in the last 30 days
--min-completion <pct>  advertiser's minimum completion rate, 0–100
-n, --top <n>           how many of the best ads to list (0 hides them, default 5)
-b, --by-method [rows]  best price per payment method (default 10 rows)
--no-fx                 skip local dollar rates (ARS, VES)
--band <pct>            ads within this % of the top of the book count as the market (default 5)
--no-trim               count every ad, even far off-market ones
-w, --watch [seconds]   refresh every N seconds (default 30)
--alert-below <price>   alert when the best price to buy is at or below this
--alert-above <price>   alert when the best price to sell is at or above this
--json                  print JSON (one line per refresh with --watch)
--csv                   print every ad as CSV
-i, --interactive       pick the market from menus
--no-history            don't read or write local history and preferences
```

The v1 flags (`--ticker`, `--fiat`, `--pay-types`) still work.

## How the numbers are computed

- **Best price** is the first ad Binance would show you: the cheapest one to buy from, the highest bid to sell to.
- **Off-market ads** are left out of the stats. P2P books carry long tails of lowball bids and the odd ad far from the rest, which drag averages around. Binancio takes the median of the 20 best ads as the anchor and counts only ads within 5% of it (`--band` to change, `--no-trim` to count everything). They still show up in `--csv`.
- **Weighted avg** weights each ad by how much crypto it has available.
- **Spread** is the best buy price minus the best sell price. A negative spread means someone sells for less than someone else buys; usually the two ads want different payment methods or amounts, so check before counting on it (`-b` shows it per method).
- **Since …** compares the median with the last time you checked the same market and filters. History lives in `~/.local/state/binancio`; `--no-history` turns it off.

## What's new in 2.0

- Both sides of the market and the spread in one run.
- `quote`: what an amount gets you right now, from the ads that actually take it.
- Best price per payment method (`-b`).
- Official, MEP, CCL and blue dollar next to P2P for ARS; BCV and parallel for VES.
- ⚠ flags on ads from advertisers with little history, low completion or off-market prices.
- Fits 80-column terminals: less important columns drop out first.
- Agent-ready: `binancio mcp` (MCP server for Claude, Codex, Cursor…), a skill, JSON on every command with stable error codes.
- Median, weighted average, middle-80% range, liquidity and a price distribution sparkline; off-market ads filtered out.
- The best ads with limits, availability, advertiser reputation and payment methods.
- Filters: amount, several payment methods at once, merchants, minimum orders, minimum completion rate.
- `--watch`, alerts with exit codes, `--json`, `--csv`, and a JavaScript API.
- Change since your last check, remembered preferences.
- Assets, fiats and payment methods come live from Binance (cached for a day), so new ones work without a release.
- 3 requests in parallel instead of 14 in series, with timeouts and retries.
- Fixes from 1.x: `--fiat` was validated against the wrong list, `--pay-types` never matched mixed-case methods, min/max assumed sorted results, and an empty market crashed.

Requires Node.js 20 or newer.

## Installation

```sh
npm install -g binancio
```

## Support

In case you want to support Binancio development.

#### Gumroad link:
[https://sanchezmarcosme.gumroad.com/l/binancio](https://sanchezmarcosme.gumroad.com/l/binancio)

#### Ξ Ethereum address:

```
0xaA48b4238C0fF0112977395B247C0341acB8809F
```

## License

[MIT](/LICENSE) © [Sanchez Marcos](https://github.com/sanchezmarcos)
