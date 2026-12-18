# Working on Binancio

Binancio is a Node.js CLI, library and MCP server that reads the public Binance P2P order book. TypeScript (strict) compiled to ESM in `dist/`, Node 20+.

## Commands

- `npm test`: all tests, offline, through `tsx` (no build needed). Keep them offline: mock `fetch` (see `test/api.test.ts`) instead of calling Binance.
- `npm run typecheck`: `tsc` over `src` and `test`. Run it with the tests; `tsx` strips types without checking them.
- `npm run build`: compile `src` to `dist` (JavaScript plus `.d.ts`). `npm pack` and `npm publish` run it on their own; `dist` is not committed.
- `npx tsx src/bin.ts usdt ars`: run the CLI from the checkout. Add `BINANCIO_NO_STORE=1` to keep your runs out of the local history and preferences.
- `npx tsx src/bin.ts mcp`: the MCP server on stdio.
- `docs/demo/build.sh`: rebuild `docs/demo.gif` (needs Google Chrome, `vhs`, `ffmpeg`).

## Layout

- `src/types.ts`: shared shapes (`Ad`, `Market`, `SideStats`…), exported to library users.
- `src/api.ts`: HTTP to Binance (retries, paging) and `normalizeAd`. The only place that knows Binance's field names.
- `src/stats.ts`: pure functions (median, outlier band, spread, per-method table, quotes, risk flags).
- `src/market.ts`: `getMarket` (both sides in parallel) and the cached catalogs.
- `src/agent.ts`: JSON reports shared by `--json` and MCP. Their shape is a public contract: bump `SCHEMA_VERSION` on breaking changes.
- `src/mcp.ts`: hand-rolled JSON-RPC MCP server. The SDK is a devDependency only (tests use its client); don't make it a runtime dependency.
- `src/render.ts`: terminal output. Must fit 80 columns; `test/features.test.ts` checks it.
- `src/cli.ts`: commander wiring, interactive mode, watch and alerts. `src/bin.ts` is the executable.
- `src/fx.ts`: local dollar rates (dolarapi.com) for ARS and VES, best effort.
- `skills/binancio/SKILL.md`: the skill agents load to use Binancio. Update it when commands, tools or JSON fields change.

## Conventions

- Runtime dependencies stay minimal: every `npx binancio` downloads them.
- User-facing errors are `BinancioError(code, message)` from `src/errors.ts`; the codes are listed in the skill and README, so keep them stable.
- `buy` always means the person buys the crypto (lower is better), `sell` that they sell it (higher is better).
- Deploys/releases: publish to npm only when the maintainer asks.
