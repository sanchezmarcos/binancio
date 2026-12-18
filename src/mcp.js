// Model Context Protocol server over stdio: `binancio mcp`.
//
// Hand-rolled on purpose. A tools-only server is a few JSON-RPC methods, and
// the official SDK would add express, hono and a dozen more packages to every
// `npx binancio`. The test suite drives this server with the official client.

import { createInterface } from "node:readline";
import { listAssets, listFiats, listPayMethods } from "./market.js";
import { marketTool, quoteReport, runQuote } from "./agent.js";

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = `Binancio reads live Binance P2P ads (no account or API key needed).
- "What is USDT/the dollar worth in ARS (or any fiat) on P2P?" → get_p2p_market.
- "How much do I get for 500,000 ARS?" or "What do 300 USDT sell for?" → quote_p2p_amount.
- Payment method names are matched loosely; list_payment_methods gives the exact ones for a fiat.
Buy prices are what the user pays per unit (lower is better); sell prices are what they receive (higher is better).
Prices change by the minute: quote the timestamp and don't present a quote as guaranteed. Ads carry risk flags (few orders, low completion, off-market price); mention them when recommending an ad. A negative spread rarely means free money: the ads usually differ in payment method or limits.`;

const filterProps = {
  payment_methods: {
    type: "array",
    items: { type: "string" },
    description: 'Only ads accepting any of these methods, e.g. ["mercadopago", "uala"]. Loose names are fine.',
  },
  merchants_only: { type: "boolean", description: "Only Binance-verified merchants." },
  min_orders: { type: "integer", minimum: 0, description: "Advertiser's minimum completed orders in the last 30 days." },
  min_completion: { type: "number", minimum: 0, maximum: 100, description: "Advertiser's minimum completion rate, 0–100." },
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };

export const TOOLS = [
  {
    name: "get_p2p_market",
    title: "Binance P2P market",
    description:
      "Live Binance P2P market for a crypto/fiat pair: best price, median, volume-weighted average and liquidity on the buy and sell sides, the spread, the best ads (limits, advertiser reputation, payment methods, risk flags) and, for USD stablecoins in ARS or VES, the local official/MEP/CCL/blue (or BCV/parallel) dollar with the gap to P2P. Use it for questions like 'how much is USDT in Argentina today' or 'what is the P2P dollar in Venezuela'.",
    inputSchema: {
      type: "object",
      properties: {
        asset: { type: "string", description: "Crypto code, e.g. USDT, BTC, ETH, USDC." },
        fiat: { type: "string", description: "Fiat code, e.g. ARS, VES, COP, EUR, USD." },
        side: { type: "string", enum: ["BUY", "SELL", "BOTH"], default: "BOTH", description: "BUY: the user buys crypto. SELL: the user sells crypto." },
        amount: { type: "number", exclusiveMinimum: 0, description: "Only ads that accept this fiat amount in one order." },
        ...filterProps,
        top_ads: { type: "integer", minimum: 0, maximum: 20, default: 5, description: "How many of the best ads to include per side." },
        by_payment_method: { type: "boolean", default: false, description: "Also include the best buy/sell price per payment method." },
      },
      required: ["asset", "fiat"],
      additionalProperties: false,
    },
    annotations: { title: "Binance P2P market", ...READ_ONLY },
    run: (a) =>
      marketTool(
        {
          asset: a.asset,
          fiat: a.fiat,
          side: a.side,
          amount: a.amount,
          payMethods: a.payment_methods,
          merchantsOnly: a.merchants_only,
          minOrders: a.min_orders,
          minCompletion: a.min_completion,
        },
        { top: a.top_ads ?? 5, methods: Boolean(a.by_payment_method) }
      ),
  },
  {
    name: "quote_p2p_amount",
    title: "Quote an amount on Binance P2P",
    description:
      "How much a given amount gets right now on Binance P2P, counting only ads whose limits and availability fit it. Holding fiat means buying crypto (e.g. 500000 ARS → USDT); holding crypto means selling it (e.g. 300 USDT → ARS). Returns the best fitting ad, the result at the median price and, for USD stablecoins in ARS/VES, at the reference dollar.",
    inputSchema: {
      type: "object",
      properties: {
        amount: { type: "number", exclusiveMinimum: 0, description: "How much the user has, in the `have` currency." },
        have: { type: "string", description: "Currency the user has, e.g. ARS or USDT." },
        want: { type: "string", description: "Currency the user wants, e.g. USDT or ARS." },
        ...filterProps,
        options: { type: "integer", minimum: 1, maximum: 20, default: 3, description: "How many fitting ads to include." },
      },
      required: ["amount", "have", "want"],
      additionalProperties: false,
    },
    annotations: { title: "Quote an amount on Binance P2P", ...READ_ONLY },
    run: async (a) =>
      quoteReport(
        await runQuote({
          amount: a.amount,
          have: a.have,
          want: a.want,
          payMethods: a.payment_methods,
          merchantsOnly: a.merchants_only,
          minOrders: a.min_orders,
          minCompletion: a.min_completion,
        }),
        { top: a.options ?? 3 }
      ),
  },
  {
    name: "list_payment_methods",
    title: "P2P payment methods for a fiat",
    description: "Payment methods Binance P2P offers for a fiat currency, with the identifiers the other tools accept.",
    inputSchema: {
      type: "object",
      properties: { fiat: { type: "string", description: "Fiat code, e.g. ARS." } },
      required: ["fiat"],
      additionalProperties: false,
    },
    annotations: { title: "P2P payment methods", ...READ_ONLY },
    run: async (a) => ({ fiat: a.fiat.toUpperCase(), methods: await listPayMethods(a.fiat.toUpperCase()) }),
  },
  {
    name: "list_p2p_assets",
    title: "Cryptos tradable on P2P for a fiat",
    description: "Crypto assets tradable on Binance P2P against a fiat currency.",
    inputSchema: {
      type: "object",
      properties: { fiat: { type: "string", description: "Fiat code, e.g. ARS." } },
      required: ["fiat"],
      additionalProperties: false,
    },
    annotations: { title: "P2P assets", ...READ_ONLY },
    run: async (a) => ({ fiat: a.fiat.toUpperCase(), assets: await listAssets(a.fiat.toUpperCase()) }),
  },
  {
    name: "list_p2p_fiats",
    title: "Fiat currencies on P2P",
    description: "Fiat currencies Binance lists for P2P. The list is known to miss some live markets (EUR, for one), so try get_p2p_market before telling the user a fiat is unsupported.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "P2P fiats", ...READ_ONLY },
    run: async () => ({ fiats: await listFiats() }),
  },
];

/** Check arguments against the tool's schema closely enough to give agents clear errors. */
export function validateArgs(tool, args) {
  const { properties, required = [] } = tool.inputSchema;
  if (args === null || typeof args !== "object" || Array.isArray(args)) return "arguments must be an object";
  for (const key of required) if (args[key] === undefined) return `missing required argument "${key}"`;
  for (const [key, value] of Object.entries(args)) {
    const spec = properties[key];
    if (!spec) return `unknown argument "${key}"`;
    const ok =
      spec.type === "string" ? typeof value === "string" && value.trim() !== "" :
      spec.type === "number" ? typeof value === "number" && Number.isFinite(value) :
      spec.type === "integer" ? Number.isInteger(value) :
      spec.type === "boolean" ? typeof value === "boolean" :
      spec.type === "array" ? Array.isArray(value) && value.every((v) => typeof v === "string") :
      true;
    if (!ok) return `"${key}" must be ${spec.type === "array" ? "an array of strings" : `a ${spec.type}`}`;
    if (spec.enum && !spec.enum.includes(String(value).toUpperCase())) return `"${key}" must be one of ${spec.enum.join(", ")}`;
    if (spec.minimum != null && value < spec.minimum) return `"${key}" must be ≥ ${spec.minimum}`;
    if (spec.maximum != null && value > spec.maximum) return `"${key}" must be ≤ ${spec.maximum}`;
    if (spec.exclusiveMinimum != null && value <= spec.exclusiveMinimum) return `"${key}" must be > ${spec.exclusiveMinimum}`;
  }
  return null;
}

const toolError = (message) => ({ content: [{ type: "text", text: message }], isError: true });

export async function callTool(name, args = {}) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return null;
  const problem = validateArgs(tool, args);
  if (problem) return toolError(`Invalid arguments for ${name}: ${problem}.`);
  try {
    const result = await tool.run(args);
    return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
  } catch (err) {
    // Tool failures go back to the model as results it can read and act on.
    const msg = err?.userFacing || err?.name === "BinanceError" ? err.message : `Could not reach Binance P2P: ${err?.cause?.code ?? err?.message ?? err}`;
    return toolError(err?.code ? `${msg} (${err.code})` : msg);
  }
}

/** Handle one JSON-RPC message; returns the response, or null for notifications. */
export async function handle(msg, { version }) {
  const reply = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") return msg?.id !== undefined ? fail(-32600, "Invalid request") : null;
  const isNotification = msg.id === undefined;

  switch (msg.method) {
    case "initialize": {
      const asked = msg.params?.protocolVersion;
      return reply({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "binancio", title: "Binancio", version },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS.map(({ run, ...t }) => t) });
    case "tools/call": {
      const result = await callTool(msg.params?.name, msg.params?.arguments ?? {});
      return result ? reply(result) : fail(-32602, `Unknown tool: ${msg.params?.name}`);
    }
    default:
      return isNotification ? null : fail(-32601, `Method not found: ${msg.method}`);
  }
}

/** Serve MCP on stdin/stdout until stdin closes. Logs only to stderr. */
export function serve({ version, input = process.stdin, output = process.stdout } = {}) {
  const rl = createInterface({ input, crlfDelay: Infinity });
  const send = (obj) => output.write(JSON.stringify(obj) + "\n");
  rl.on("line", async (line) => {
    if (!line.trim()) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    // Batches came and went in 2025-03-26; answer them anyway.
    const batch = Array.isArray(msg) ? msg : [msg];
    const replies = (await Promise.all(batch.map((m) => handle(m, { version }).catch((e) => ({ jsonrpc: "2.0", id: m?.id ?? null, error: { code: -32603, message: String(e?.message ?? e) } }))))).filter(Boolean);
    if (Array.isArray(msg)) replies.length && send(replies);
    else if (replies[0]) send(replies[0]);
  });
  return new Promise((resolve) => rl.on("close", resolve));
}
