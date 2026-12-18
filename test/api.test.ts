import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchAds, normalizeAd, post, type RawAd } from "../src/api.js";

const row = (advNo: string, price: number | string, extra: Partial<RawAd["adv"]> = {}): RawAd => ({
  adv: {
    advNo,
    price: String(price),
    tradableQuantity: "10",
    minSingleTransAmount: "100",
    maxSingleTransAmount: "1000",
    dynamicMaxSingleTransAmount: "900",
    payTimeLimit: 15,
    tradeMethods: [{ identifier: "MercadoPagoNew", tradeMethodName: "Mercadopago" }],
    ...extra,
  },
  advertiser: { userNo: "u", nickName: "nick", userType: "merchant", monthOrderCount: 7, monthFinishRate: 0.98, positiveRate: 1 },
});

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

test("normalizeAd maps the fields we use", () => {
  const a = normalizeAd(row("1", "1740.50"));
  assert.equal(a.price, 1740.5);
  assert.equal(a.available, 10);
  assert.equal(a.maxFiat, 900);
  assert.deepEqual(a.methods, ["Mercadopago"]);
  assert.deepEqual(a.methodIds, ["MercadoPagoNew"]);
  assert.equal(a.advertiser.merchant, true);
  assert.equal(a.advertiser.completion, 0.98);
});

test("fetchAds pages in parallel, dedupes and sorts best-first", async () => {
  const bodies: { page: number; rows: number; transAmount?: string }[] = [];
  const fetchImpl: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    bodies.push(body);
    if (body.page === 1) return json({ success: true, code: "000000", total: 150, data: [row("a", 105), row("b", 101)] });
    return json({ success: true, code: "000000", total: 150, data: [row("b", 101), row("c", 103)] });
  };
  const { ads, total } = await fetchAds({ asset: "USDT", fiat: "ARS", side: "BUY", amount: 5000 }, { fetchImpl, retries: 0 });
  assert.equal(total, 150);
  assert.deepEqual(ads.map((a) => a.id), ["b", "c", "a"]);
  assert.equal(bodies.length, 2);
  assert.equal(bodies[0]?.rows, 100);
  assert.equal(bodies[0]?.transAmount, "5000");

  const sell = await fetchAds({ asset: "USDT", fiat: "ARS", side: "SELL" }, { fetchImpl, retries: 0 });
  assert.deepEqual(sell.ads.map((a) => a.price), [105, 103, 101]);
});

test("post retries on 5xx and then succeeds", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => (++calls < 2 ? json({}, 503) : json({ success: true, code: "000000", data: [] }));
  const res = await post("/x", {}, { fetchImpl, retries: 2 });
  assert.equal(calls, 2);
  assert.deepEqual(res.data, []);
});

test("post surfaces Binance error messages without retrying", async () => {
  let calls = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    return json({ success: false, code: "345", message: "bad fiat" });
  };
  await assert.rejects(post("/x", {}, { fetchImpl, retries: 3 }), /bad fiat/);
  assert.equal(calls, 1);
});
