/**
 * 星語所 StarSelf API — Cloudflare Worker
 *
 * - 綠界（ECPay）全方位金流：建立訂單、驗證付款結果
 * - 命理議會：付款後由三位 AI 命理師解盤、互評，主席整合
 *
 * 機密（API 金鑰、綠界 HashKey/HashIV）只放在 Worker secrets，絕不寫進程式碼。
 */

export interface Env {
  ORDERS: KVNamespace;
  SITE_URL: string; // e.g. https://jhousl1224.github.io/-/
  ECPAY_MODE?: string; // "production" | anything else = stage (test)
  ECPAY_MERCHANT_ID?: string;
  ECPAY_HASH_KEY?: string;
  ECPAY_HASH_IV?: string;
  ANTHROPIC_API_KEY?: string;
}

// ---------- products (prices are decided here, never by the browser) ----------

const PRODUCTS: Record<string, { amount: number; name: string }> = {
  base: { amount: 149, name: "星語所完整命盤報告" },
  thisyear: { amount: 69, name: "星語所今年流年解析" },
  nextyear: { amount: 69, name: "星語所明年流年解析" },
  all: { amount: 249, name: "星語所全部解鎖組合" },
  council: { amount: 199, name: "星語所命理議會解盤" },
  // 上市優惠 NT$299 (planned to return to NT$399 after 2027-01-31 — see DESIGN.md)
  premium: { amount: 299, name: "星語所尊榮全解鎖" },
};

/** Products that include a 命理議會 run. */
const HAS_COUNCIL = new Set(["council", "premium"]);

// 綠界公開的測試特店（stage 環境專用，不是機密）
const STAGE = { merchantId: "3002607", hashKey: "pwFHCqoQZGmho4w6", hashIv: "EkRm7iFT261dpevs" };

function ecpayConfig(env: Env) {
  const production = env.ECPAY_MODE === "production";
  return {
    production,
    endpoint: production
      ? "https://payment.ecpay.com.tw/Cashier/AioCheckOut/V5"
      : "https://payment-stage.ecpay.com.tw/Cashier/AioCheckOut/V5",
    merchantId: production ? env.ECPAY_MERCHANT_ID ?? "" : STAGE.merchantId,
    hashKey: production ? env.ECPAY_HASH_KEY ?? "" : STAGE.hashKey,
    hashIv: production ? env.ECPAY_HASH_IV ?? "" : STAGE.hashIv,
  };
}

// ---------- helpers ----------

function siteOrigin(env: Env) {
  return new URL(env.SITE_URL).origin;
}

function cors(env: Env): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": siteOrigin(env),
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function json(env: Env, data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...cors(env) },
  });
}

/** .NET-style URL encoding that ECPay's CheckMacValue expects. */
function ecpayEncode(s: string) {
  return encodeURIComponent(s)
    .replace(/%20/g, "+")
    .replace(/~/g, "%7e")
    .replace(/'/g, "%27")
    .toLowerCase();
}

async function checkMacValue(params: Record<string, string>, hashKey: string, hashIv: string) {
  const keys = Object.keys(params)
    .filter((k) => k !== "CheckMacValue")
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0));
  const raw = `HashKey=${hashKey}&${keys.map((k) => `${k}=${params[k]}`).join("&")}&HashIV=${hashIv}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ecpayEncode(raw)));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function taipeiDate(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${t.getUTCFullYear()}/${p(t.getUTCMonth() + 1)}/${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())}`;
}

function newTradeNo() {
  const rand = crypto.getRandomValues(new Uint8Array(6));
  const suffix = [...rand].map((b) => (b % 36).toString(36)).join("");
  return `SS${Date.now().toString(36)}${suffix}`.toUpperCase().slice(0, 20);
}

interface Order {
  product: string;
  amount: number;
  status: "pending" | "paid";
  createdAt: string;
  paidAt?: string;
  ecpayTradeNo?: string;
  profile?: unknown; // chart data, only for the council product
  chart?: string; // sha-256 of the birth-data key, to restore purchases on any device
}

const ORDER_TTL = 60 * 60 * 24 * 90; // keep orders 90 days

async function getOrder(env: Env, no: string): Promise<Order | null> {
  return (await env.ORDERS.get(`order:${no}`, "json")) as Order | null;
}

async function putOrder(env: Env, no: string, order: Order) {
  await env.ORDERS.put(`order:${no}`, JSON.stringify(order), { expirationTtl: ORDER_TTL });
}

async function sha256Hex(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Same key the website builds from the birth data (see src/components/payments.ts). */
function chartKeyFromInput(i: any) {
  if (!i) return "";
  return [i.calendarType, i.year, i.month, i.day, i.hour, i.minute, i.isLeapMonth ? 1 : 0, i.gender, i.birthplace?.id].join("|");
}

interface PurchaseIndex {
  orders: { no: string; product: string }[];
}

async function indexPurchase(env: Env, chart: string, no: string, product: string) {
  const key = `chart:${chart}`;
  const idx = ((await env.ORDERS.get(key, "json")) as PurchaseIndex | null) ?? { orders: [] };
  if (!idx.orders.some((o) => o.no === no)) idx.orders.push({ no, product });
  await env.ORDERS.put(key, JSON.stringify(idx), { expirationTtl: ORDER_TTL });
}

/** Verifies an ECPay callback and marks the order paid. Returns the trade number when valid. */
async function handleEcpayCallback(env: Env, request: Request) {
  const form = await request.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => (params[k] = String(v)));
  const cfg = ecpayConfig(env);
  const expected = await checkMacValue(params, cfg.hashKey, cfg.hashIv);
  const no = params.MerchantTradeNo ?? "";
  if (!no || expected !== params.CheckMacValue) return { ok: false, no };
  const order = await getOrder(env, no);
  if (!order) return { ok: false, no };
  if (params.RtnCode === "1" && Number(params.TradeAmt) === order.amount && order.status !== "paid") {
    order.status = "paid";
    order.paidAt = new Date().toISOString();
    order.ecpayTradeNo = params.TradeNo;
    await putOrder(env, no, order);
    if (order.chart) await indexPurchase(env, order.chart, no, order.product);
  }
  return { ok: true, no };
}

// ---------- 命理議會 ----------

const MODEL_READER = "claude-sonnet-5-5";
const MODEL_REVIEWER = "claude-haiku-5-5";
const MODEL_CHAIR = "claude-sonnet-5-5"; // fast enough to stay well inside the request time limit

async function claude(env: Env, model: string, system: string, user: string, maxTokens: number) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": env.ANTHROPIC_API_KEY ?? "",
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
    });
    if (res.ok) {
      const data = (await res.json()) as { content: { type: string; text?: string }[]; stop_reason?: string };
      const text = data.content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      if (data.stop_reason === "max_tokens") throw new Error(`truncated at max_tokens (${model})`);
      return text;
    }
    if (attempt === 1 || (res.status < 500 && res.status !== 429)) {
      throw new Error(`Claude API ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Claude API failed");
}

const STEMS = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES = "子丑寅卯辰巳午未申酉戌亥";
const yearGanZhi = (y: number) => STEMS[(y - 4) % 10] + BRANCHES[(y - 4) % 12];

/* eslint-disable @typescript-eslint/no-explicit-any */
function chartText(p: any) {
  const pal = (p.ziwei?.palaces ?? [])
    .map((x: any) => `${x.name}(${x.heavenlyStem ?? ""}${x.earthlyBranch})：${x.majorStars?.length ? x.majorStars.join("、") : "無主星"}${x.isBodyPalace ? "【身宮】" : ""}`)
    .join("\n");
  const b = p.bazi ?? {};
  const now = new Date();
  const y = now.getUTCFullYear();
  return [
    `【紫微斗數】五行局：${p.ziwei?.fiveElementsClass ?? ""}；命主：${p.ziwei?.soulStar ?? ""}；身主：${p.ziwei?.bodyStar ?? ""}`,
    `命宮主星：${p.ziwei?.soulPalaceMajorStars?.length ? p.ziwei.soulPalaceMajorStars.join("、") : "命無正曜（借對宮主星）"}`,
    `十二宮：\n${pal}`,
    `【八字】年柱 ${b.year?.ganZhi}｜月柱 ${b.month?.ganZhi}｜日柱 ${b.day?.ganZhi}｜時柱 ${b.time?.ganZhi}；日主：${b.dayMaster}`,
    `五行個數：${Object.entries(b.wuxingCount ?? {}).map(([k, v]) => `${k}${v}`).join(" ")}`,
    `【生肖】${p.zodiac?.animal ?? ""}　【太陽星座】${p.western?.sign ?? ""}（只有太陽星座，沒有月亮與上升）`,
    `【流年】今年 ${y} 為 ${yearGanZhi(y)} 年；明年 ${y + 1} 為 ${yearGanZhi(y + 1)} 年。`,
    `【現況】感情：${p.input?.relationshipStatus === "stable" ? "穩定交往" : "單身"}；工作：${p.input?.careerStatus === "stable" ? "在職穩定" : "待業中"}`,
  ].join("\n");
}

const RULES =
  "用繁體中文。語氣溫暖、專業、具體，每個論點都要點出命盤依據。不做醫療、生死、災難性斷言，不用「一定會」這類絕對語，也不要給投資標的建議。不要編造命盤裡沒有的資料（例如不要自己推算四化以外的星曜或月亮星座）。";

const READERS = [
  { key: "ziwei", name: "紫微斗數命理師", focus: "只用紫微斗數的命盤資料解讀" },
  { key: "bazi", name: "八字命理師", focus: "只用八字四柱的資料解讀，可判斷日主強弱與喜用神並說明理由" },
  { key: "western", name: "西洋占星與生肖命理師", focus: "只用太陽星座與生肖解讀" },
];

function extractJson(text: string): any {
  const cleaned = text.replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(`no JSON in chair output (len ${text.length})`);
  const body = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    // common model slip: trailing commas before } or ]
    return JSON.parse(body.replace(/,\s*([}\]])/g, "$1"));
  }
}

function validSynthesis(x: any) {
  return (
    x &&
    typeof x.headline === "string" &&
    Array.isArray(x.consensus) &&
    x.consensus.length > 0 &&
    x.consensus.every((c: any) => typeof c.title === "string" && Array.isArray(c.basis)) &&
    Array.isArray(x.advice) &&
    typeof x.summaryLine === "string"
  );
}

const LABELS = ["甲", "乙", "丙"];

function readerCall(env: Env, chart: string, i: number) {
  const r = READERS[i];
  return claude(
    env,
    MODEL_READER,
    `你是付費命理平台「星語所」命理議會中的【${r.name}】。${r.focus}。${RULES}`,
    `客戶命盤（已由排盤程式算好，以此為準，不要重算）：\n${chart}\n\n請寫一份 450 字內的解盤，標題用【】：\n【一句話總評】\n【性格核心】\n【事業與財運】\n【感情與人際】\n【今明兩年提醒】`,
    8000, // room for the model's own reasoning plus the ~450-character reading; only used tokens are billed
  );
}

/** One reading, retried once if the model returns (almost) nothing. */
async function reading(env: Env, chart: string, i: number) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = (await readerCall(env, chart, i)).trim();
    if (text.length >= 80) return text;
  }
  throw new Error(`empty reading from ${READERS[i].key}`);
}

async function stageReviews(env: Env, chart: string, readings: string[]) {
  return Promise.all(
    READERS.map((_, i) => {
      const others = [0, 1, 2].filter((j) => j !== i);
      const body = others.map((j) => `=== 解盤${LABELS[j]} ===\n${readings[j]}`).join("\n\n");
      return claude(
        env,
        MODEL_REVIEWER,
        `你是命理議會的匿名評審，誠實嚴格，不客套。${RULES}`,
        `客戶命盤：\n${chart}\n\n以下是兩份匿名解盤：\n\n${body}\n\n請用 200 字內評分：每份給「依據具體度、內容獨特度、實用度」各 1-10 分，各一句最大優點與最大問題；最後列出兩份都指向的共同結論。`,
        4000,
      );
    }),
  );
}

async function stageChair(env: Env, chart: string, readings: string[], reviews: string[]) {
  const chairInput = [
    ...READERS.map((r, i) => `=== ${r.name}（解盤${LABELS[i]}） ===\n${readings[i]}`),
    ...reviews.map((t, i) => `=== 評審 ${i + 1} 的互評 ===\n${t}`),
  ].join("\n\n");
  const chairText = await claude(
    env,
    MODEL_CHAIR,
    `你是命理議會主席，負責整合三位命理師的解盤與互評，產出給付費客戶看的最終報告。${RULES} 只輸出 JSON，不要其他文字。`,
    `客戶命盤：\n${chart}\n\n${chairInput}\n\n請輸出以下 JSON（繁體中文）：
{
  "headline": "一句話總評，25 字內",
  "consensus": [
    { "title": "三套命理都指向的結論，12 字內", "basis": ["紫微依據 6 字內", "八字依據 6 字內", "星座或生肖依據 6 字內"], "detail": "2 到 3 句說明" }
  ],
  "divergence": "三家說法分歧之處，以及主席如何整合，2 到 4 句",
  "advice": ["具體可執行的建議，每條 30 字內"],
  "summaryLine": "主席總結一句話，20 字內，中間用一個「，」分成兩段"
}
consensus 剛好 3 條；advice 3 到 4 條。整份 JSON 控制在 700 字以內。評審指出的錯誤或空泛之處不要採用。`,
    10000,
  );
  const synthesis = extractJson(chairText);
  if (!validSynthesis(synthesis)) throw new Error("chair JSON missing fields");
  if (typeof synthesis.divergence !== "string") synthesis.divergence = "";
  return synthesis;
}

interface CouncilRecord {
  stage: "readers" | "reviews" | "chair" | "done";
  busySince?: string; // set while a stage is being computed
  failures?: number;
  lastError?: string;
  readings?: string[];
  reviews?: string[];
  result?: unknown;
}

/**
 * Advances the council by ONE stage per request, so no single request runs long enough
 * to hit Cloudflare's response timeout. The browser keeps calling until status is "done".
 */
async function handleCouncil(env: Env, no: string) {
  const order = await getOrder(env, no);
  if (!order || !HAS_COUNCIL.has(order.product)) return json(env, { error: "not_found" }, 404);
  if (order.status !== "paid") return json(env, { status: "unpaid" }, 402);

  const key = `council:${no}`;
  const stored = (await env.ORDERS.get(key, "json")) as CouncilRecord | null;
  // records from the old single-request version have no stage: start them over
  const rec: CouncilRecord = stored?.stage ? stored : { stage: "readers" };
  if (rec.stage === "done") {
    const result = rec.result as { readings?: { key: string; text: string }[] } | undefined;
    const missing = (result?.readings ?? []).findIndex((r) => !r.text || r.text.trim().length < 80);
    if (result?.readings && missing >= 0) {
      try {
        result.readings[missing].text = await reading(env, chartText(order.profile), missing);
        await env.ORDERS.put(key, JSON.stringify(rec), { expirationTtl: ORDER_TTL });
      } catch {
        /* keep the report as it is; it can be retried on the next visit */
      }
    }
    return json(env, { status: "done", result: rec.result });
  }
  if (rec.busySince && Date.now() - Date.parse(rec.busySince) < 150_000) {
    return json(env, { status: "running", stage: rec.stage });
  }

  const save = (r: CouncilRecord) => env.ORDERS.put(key, JSON.stringify(r), { expirationTtl: ORDER_TTL });
  await save({ ...rec, busySince: new Date().toISOString() });

  const chart = chartText(order.profile);
  try {
    let next: CouncilRecord;
    if (rec.stage === "readers") {
      // one reader per request, so a slow reading can't push the request past the time limit
      const readings = [...(rec.readings ?? [])];
      const idx = [0, 1, 2].find((i) => !readings[i] || readings[i].trim().length < 80) ?? 3;
      if (idx < 3) readings[idx] = await reading(env, chart, idx);
      const allDone = [0, 1, 2].every((i) => readings[i] && readings[i].trim().length >= 80);
      next = { ...rec, stage: allDone ? "reviews" : "readers", readings };
    } else if (rec.stage === "reviews") {
      next = { ...rec, stage: "chair", reviews: await stageReviews(env, chart, rec.readings ?? []) };
    } else {
      const synthesis = await stageChair(env, chart, rec.readings ?? [], rec.reviews ?? []);
      const result = {
        synthesis,
        readings: READERS.map((r, i) => ({ key: r.key, name: r.name, text: rec.readings?.[i] ?? "" })),
        createdAt: new Date().toISOString(),
      };
      next = { stage: "done", result };
    }
    delete next.busySince;
    next.failures = 0;
    await save(next);
    return next.stage === "done"
      ? json(env, { status: "done", result: next.result })
      : json(env, { status: "running", stage: next.stage });
  } catch (err) {
    const failures = (rec.failures ?? 0) + 1;
    await save({ ...rec, busySince: undefined, failures, lastError: String(err).slice(0, 300) });
    return json(env, { status: "failed", stage: rec.stage, error: String(err).slice(0, 200) }, 500);
  }
}

// ---------- router ----------

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "");

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });

    if (path === "/api/health") {
      const cfg = ecpayConfig(env);
      return json(env, { ok: true, ecpay: cfg.production ? "production" : "stage", ai: Boolean(env.ANTHROPIC_API_KEY) });
    }

    if (path === "/api/checkout" && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { product?: string; profile?: unknown; chart?: string };
      const product = PRODUCTS[body.product ?? ""];
      if (!product) return json(env, { error: "unknown_product" }, 400);
      if (HAS_COUNCIL.has(body.product ?? "") && !body.profile) return json(env, { error: "missing_profile" }, 400);
      const cfg = ecpayConfig(env);
      if (!cfg.merchantId || !cfg.hashKey || !cfg.hashIv) return json(env, { error: "payment_not_configured" }, 503);

      const no = newTradeNo();
      await putOrder(env, no, {
        product: body.product!,
        amount: product.amount,
        status: "pending",
        createdAt: new Date().toISOString(),
        profile: HAS_COUNCIL.has(body.product!) ? body.profile : undefined,
        chart: typeof body.chart === "string" && /^[0-9a-f]{64}$/.test(body.chart) ? body.chart : undefined,
      });

      const api = url.origin;
      const fields: Record<string, string> = {
        MerchantID: cfg.merchantId,
        MerchantTradeNo: no,
        MerchantTradeDate: taipeiDate(),
        PaymentType: "aio",
        TotalAmount: String(product.amount),
        TradeDesc: "StarSelf",
        ItemName: product.name,
        ReturnURL: `${api}/api/ecpay/notify`,
        OrderResultURL: `${api}/api/ecpay/result`,
        ClientBackURL: env.SITE_URL,
        ChoosePayment: "Credit",
        EncryptType: "1",
        NeedExtraPaidInfo: "N",
      };
      fields.CheckMacValue = await checkMacValue(fields, cfg.hashKey, cfg.hashIv);
      return json(env, { action: cfg.endpoint, fields, orderNo: no });
    }

    // server-to-server payment notification from ECPay
    if (path === "/api/ecpay/notify" && request.method === "POST") {
      const r = await handleEcpayCallback(env, request);
      return new Response(r.ok ? "1|OK" : "0|CheckMacValue Error", { headers: { "Content-Type": "text/plain" } });
    }

    // the customer's browser comes back here after paying
    if (path === "/api/ecpay/result" && request.method === "POST") {
      const r = await handleEcpayCallback(env, request);
      const back = new URL(env.SITE_URL);
      if (r.no) back.searchParams.set("order", r.no);
      return Response.redirect(back.toString(), 303);
    }

    const orderMatch = path.match(/^\/api\/order\/([A-Z0-9]{6,20})$/);
    if (orderMatch && request.method === "GET") {
      const order = await getOrder(env, orderMatch[1]);
      if (!order) return json(env, { error: "not_found" }, 404);
      return json(env, { status: order.status, product: order.product });
    }

    // purchases already paid for this chart (lets customers come back on any device)
    const purchasesMatch = path.match(/^\/api\/purchases\/([0-9a-f]{64})$/);
    if (purchasesMatch && request.method === "GET") {
      const chart = purchasesMatch[1];
      // one-time migration: index council orders paid before purchases were remembered per chart
      if (!(await env.ORDERS.get("migrated:chart-index-v1"))) {
        const list = await (env.ORDERS as any).list({ prefix: "order:" });
        for (const k of list.keys) {
          const o = (await env.ORDERS.get(k.name, "json")) as Order | null;
          if (o?.status !== "paid" || !HAS_COUNCIL.has(o.product)) continue;
          const input = (o.profile as any)?.input;
          if (input) await indexPurchase(env, await sha256Hex(chartKeyFromInput(input)), k.name.slice("order:".length), o.product);
        }
        await env.ORDERS.put("migrated:chart-index-v1", new Date().toISOString());
      }
      const idx = (await env.ORDERS.get(`chart:${chart}`, "json")) as PurchaseIndex | null;
      const orders = idx?.orders ?? [];
      // 尊榮全解鎖 = every report ("all") + a council run
      const products = orders.flatMap((o) => (o.product === "premium" ? ["all"] : o.product === "council" ? [] : [o.product]));
      return json(env, {
        products: [...new Set(products)],
        councilOrders: orders.filter((o) => HAS_COUNCIL.has(o.product)).map((o) => o.no),
      });
    }

    const councilMatch = path.match(/^\/api\/council\/([A-Z0-9]{6,20})$/);
    if (councilMatch && request.method === "POST") return handleCouncil(env, councilMatch[1]);


    return json(env, { error: "not_found" }, 404);
  },
};
