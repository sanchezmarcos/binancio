# Working on Binancio

Binancio is a Node.js CLI, library and MCP server that reads the public Binance P2P order book. Plain ESM JavaScript, Node 20+, no build step.

## Commands

- `npm test`: all tests, offline (`node --test`). Keep them offline: mock `fetch` (see `test/api.test.js`) instead of calling Binance.
- `node bin/binancio.js usdt ars`: run the CLI from the checkout. Add `BINANCIO_NO_STORE=1` to keep your runs out of the local history and preferences.
- `node bin/binancio.js mcp`: the MCP server on stdio.
- `docs/demo/build.sh`: rebuild `docs/demo.gif` (needs Google Chrome, `vhs`, `ffmpeg`).

## Layout

- `src/api.js`: HTTP to Binance (retries, paging) and `normalizeAd`. The only place that knows Binance's field names.
- `src/stats.js`: pure functions (median, outlier band, spread, per-method table, quotes, risk flags).
- `src/market.js`: `getMarket` (both sides in parallel) and the cached catalogs.
- `src/agent.js`: JSON reports shared by `--json` and MCP. Their shape is a public contract: bump `SCHEMA_VERSION` on breaking changes.
- `src/mcp.js`: hand-rolled JSON-RPC MCP server. The SDK is a devDependency only (tests use its client); don't make it a runtime dependency.
- `src/render.js`: terminal output. Must fit 80 columns; `test/features.test.js` checks it.
- `src/cli.js`: commander wiring, interactive mode, watch and alerts.
- `src/fx.js`: local dollar rates (dolarapi.com) for ARS and VES, best effort.
- `skills/binancio/SKILL.md`: the skill agents load to use Binancio. Update it when commands, tools or JSON fields change.

## Conventions

- Runtime dependencies stay minimal: every `npx binancio` downloads them.
- User-facing errors are `BinancioError(code, message)` from `src/errors.js`; the codes are listed in the skill and README, so keep them stable.
- `buy` always means the person buys the crypto (lower is better), `sell` that they sell it (higher is better).
- Deploys/releases: publish to npm only when the maintainer asks.
