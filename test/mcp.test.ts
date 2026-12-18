import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { handle, TOOLS, validateArgs } from "../src/mcp.js";

const bin = fileURLToPath(new URL("../src/bin.ts", import.meta.url));
// Responses are read loosely here; the assertions check their shape.
const call = (method: string, params?: object, id = 1): Promise<any> =>
  handle({ jsonrpc: "2.0", id, method, params }, { version: "9.9.9" });

test("initialize negotiates the protocol version", async () => {
  const known = await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(known.result.protocolVersion, "2025-06-18");
  assert.equal(known.result.serverInfo.name, "binancio");
  assert.equal(known.result.serverInfo.version, "9.9.9");
  assert.ok(known.result.capabilities.tools);
  assert.match(known.result.instructions, /quote_p2p_amount/);

  const future = await call("initialize", { protocolVersion: "2099-01-01" });
  assert.equal(future.result.protocolVersion, "2025-11-25");
});

test("notifications get no reply; unknown methods get -32601", async () => {
  assert.equal(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, {}), null);
  assert.equal((await call("nope/nope")).error.code, -32601);
  assert.deepEqual((await call("ping")).result, {});
  assert.equal(((await handle({ id: 3, method: "ping" }, {})) as any).error.code, -32600);
});

test("tools/list exposes read-only tools with schemas and no internals", async () => {
  const { result } = await call("tools/list");
  const names = result.tools.map((t: { name: string }) => t.name);
  assert.deepEqual(names, ["get_p2p_market", "quote_p2p_amount", "list_payment_methods", "list_p2p_assets", "list_p2p_fiats"]);
  for (const t of result.tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.ok(t.description.length > 40, t.name);
    assert.equal(t.annotations.readOnlyHint, true);
    assert.equal(t.run, undefined);
  }
});

test("argument validation gives the model readable errors", async () => {
  const market = TOOLS.find((t) => t.name === "get_p2p_market");
  assert.ok(market);
  assert.equal(validateArgs(market, { asset: "USDT", fiat: "ARS" }), null);
  assert.match(String(validateArgs(market, { asset: "USDT" })), /missing required argument "fiat"/);
  assert.match(String(validateArgs(market, { asset: "USDT", fiat: "ARS", side: "HOLD" })), /one of BUY, SELL, BOTH/);
  assert.match(String(validateArgs(market, { asset: "USDT", fiat: "ARS", top_ads: 99 })), /≤ 20/);
  assert.match(String(validateArgs(market, { asset: "USDT", fiat: "ARS", payment_methods: "mp" })), /array of strings/);
  assert.match(String(validateArgs(market, { asset: "USDT", fiat: "ARS", colour: "x" })), /unknown argument "colour"/);

  const res = await call("tools/call", { name: "quote_p2p_amount", arguments: { amount: -5, have: "ARS", want: "USDT" } });
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /"amount" must be > 0/);
  assert.equal((await call("tools/call", { name: "nope", arguments: {} })).error.code, -32602);
});

test("the official MCP client can connect over stdio and list and call tools", async () => {
  const transport = new StdioClientTransport({ command: process.execPath, args: ["--import", "tsx", bin, "mcp"], env: { ...process.env, BINANCIO_NO_STORE: "1" } });
  const client = new Client({ name: "binancio-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    assert.equal(client.getServerVersion()?.name, "binancio");
    const { tools } = await client.listTools();
    assert.equal(tools.length, 5);
    // A call that fails validation, so the test stays offline.
    const res = await client.callTool({ name: "get_p2p_market", arguments: { asset: "USDT" } });
    assert.equal(res.isError, true);
    const [first] = res.content as { type: string; text: string }[];
    assert.match(first?.text ?? "", /missing required argument "fiat"/);
  } finally {
    await client.close();
  }
});
