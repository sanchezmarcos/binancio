---
name: binancio
description: Live Binance P2P prices for any crypto/fiat pair (USDT/ARS, USDT/VES, BTC/EUR…) with the binancio CLI or its MCP tools. Use when someone asks what USDT, the crypto dollar or the P2P dollar costs in a country, how much they get for an amount of pesos/bolívares/euros or of USDT, which payment method pays best (Mercado Pago, Uala, SEPA…), how P2P compares with the official, MEP, CCL or blue dollar, or wants to watch or alert on a P2P price.
---

# Binancio: Binance P2P prices

Binancio reads the public Binance P2P order book. No account or API key.

## Pick the interface

1. If tools named `get_p2p_market`, `quote_p2p_amount`, `list_payment_methods`, `list_p2p_assets` or `list_p2p_fiats` are available (the `binancio` MCP server), use them.
2. Otherwise run the CLI with `--json` and parse stdout: `npx -y binancio …` (Node.js 20+). Never run it without `--json` for yourself: the default output is a terminal view.

## Questions → commands

| Question | MCP tool | CLI |
|---|---|---|
| What does USDT cost in Argentina? | `get_p2p_market {asset:"USDT", fiat:"ARS"}` | `npx -y binancio usdt ars --json -n 3` |
| How many USDT for 500,000 ARS? | `quote_p2p_amount {amount:500000, have:"ARS", want:"USDT"}` | `npx -y binancio quote 500k ars usdt --json` |
| How many pesos for 300 USDT? | `quote_p2p_amount {amount:300, have:"USDT", want:"ARS"}` | `npx -y binancio quote 300 usdt ars --json` |
| Best price with Mercado Pago? | add `payment_methods:["mercadopago"]` | add `--pay mercadopago` |
| Which payment method pays best? | `get_p2p_market {…, by_payment_method:true}` | add `-b 20` |
| Only reliable counterparties | `merchants_only`, `min_orders`, `min_completion` | `-m`, `--min-orders 50`, `--min-completion 98` |
| Payment method names for a fiat | `list_payment_methods {fiat:"ARS"}` | `npx -y binancio methods ars --json` |

Codes are case-insensitive and payment method names are matched loosely ("mercado pago" works). For a recurring check the CLI has `--watch <seconds>` and `--alert-below/--alert-above <price>` (exit code 0 when the alert fires, 3 when it doesn't); set those up for the person rather than polling yourself.

## Reading the results

- `buy` is the side where the person **buys** the crypto: prices are what they pay, lower is better. `sell` is where they **sell**: prices are what they receive, higher is better. Mixing these up is the most common mistake; the report's `legend` restates it.
- `best` is the first ad Binance shows. `median` and `vwap` are the honest "market price"; they leave out off-market ads (`offMarketAds`).
- `fx` (USD stablecoins in ARS and VES only) carries the official/MEP/CCL/blue or BCV/parallel dollar. The CLI view shows the gap as "P2P vs MEP".
- In quotes, `best.receive` is what the person gets from the single best ad that accepts the amount; P2P orders fill against one ad, never a sum of ads. `adsThatFit: 0` means no ad takes that amount: suggest a smaller amount or fewer filters.
- Ads carry `flags` (few orders, low completion, price far from the market). Mention them when you point at a specific ad.

## Be careful to

- Give the time of the data (`at`) and say prices move by the minute; never present a quote as guaranteed.
- Not call a negative spread free money: the ads usually differ in payment method, limits or requirements.
- Not conclude a fiat is unsupported from `list_p2p_fiats` alone (it misses live markets such as EUR); a market with zero ads is the real signal.
- Not give financial advice beyond the numbers; the person executes trades in Binance themselves.

## Errors

With `--json`, failures go to stderr as `{"error":{"code","message"}}` with exit code 1. Codes: `missing_market`, `missing_fiat`, `bad_side`, `bad_amount`, `bad_quote_pair`, `unknown_payment_method` (the message suggests close names; `methods <fiat>` lists them), `binance_error`, `network_error` (retry once, then tell the person). MCP tools return the same messages as `isError` results.
