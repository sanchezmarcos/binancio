# Binancio — Binance P2P prices in your terminal

Binancio reads every ad on Binance P2P for a crypto/fiat pair and tells you what the market really pays: the best price on each side, the median, the spread, how prices moved since you last looked, and the best ads to take right now.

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
binancio                                 # pick from menus (remembers your last choice)
binancio usdt ars --pay mercadopago,uala # only these payment methods
binancio usdt ars --amount 500000        # only ads that take 500,000 ARS in one order
binancio usdt ves -m --min-completion 98 # merchants with ≥ 98% completion
binancio usdt ars --watch 20             # live, every 20 seconds
binancio usdt ars -o sell                # one side only
binancio methods ars                     # payment methods for a fiat
binancio assets ars                      # cryptos tradable for a fiat
```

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
binancio usdt ars --json | jq '.buy.stats.median'
binancio usdt ars --json --watch 60 >> prices.jsonl   # one JSON line per refresh
binancio usdt ars --csv > ads.csv                      # every ad, both sides
```

Or use it as a library:

```js
import { getMarket } from "binancio";

const m = await getMarket({ asset: "USDT", fiat: "ARS", payMethods: ["MercadoPagoNew"] });
console.log(m.buy.stats.best, m.sell.stats.best, m.spread.pct);
```

### All options

```
-p, --pay <methods>     only ads with these payment methods (repeat or comma-separate)
-a, --amount <fiat>     only ads that accept this fiat amount
-o, --operation <side>  only one side of the market: BUY or SELL
-m, --merchants         only verified merchants
--min-orders <n>        advertiser's minimum orders in the last 30 days
--min-completion <pct>  advertiser's minimum completion rate, 0–100
-n, --top <n>           how many of the best ads to list (0 hides them, default 5)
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
- **Spread** is the best buy price minus the best sell price. A negative spread happens when the best ads on each side want different payment methods.
- **Since …** compares the median with the last time you checked the same market and filters. History lives in `~/.local/state/binancio`; `--no-history` turns it off.

## What's new in 2.0

- Both sides of the market and the spread in one run.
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
