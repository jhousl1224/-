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
  base: { amount: 199, name: "星語所深度報告解讀" },
  nextyear: { amount: 199, name: "星語所流年運勢逐月解析" },
  // retired products: kept only so old orders still resolve
  thisyear: { amount: 69, name: "星語所今年流年解析" },
  all: { amount: 249, name: "星語所全部解鎖組合" },
  council: { amount: 199, name: "星語所命理議會解盤" },
  // 上市優惠 NT$299 (planned to return to NT$399 after 2027-01-31 — see DESIGN.md)
  premium: { amount: 299, name: "星語所尊榮全解鎖" },
};

/** Products that include a 命理議會 run. */
const HAS_COUNCIL = new Set(["council", "premium"]);

/** Which products unlock each AI-written report. */
const REPORT_GRANTS: Record<string, Set<string>> = {
  deep: new Set(["base", "all", "premium"]),
  liunian: new Set(["nextyear", "all", "premium"]),
};
/** Products that can still be bought (retired ones are refused at checkout). */
const ON_SALE = new Set(["base", "nextyear", "council", "premium"]);
/** Every product on sale is written by AI from the customer's chart, so the chart is required. */
const NEEDS_PROFILE = ON_SALE;

/** 流年 sold from October on is for the coming year; before that, for the current year. */
function liunianYear(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600_000);
  return t.getUTCMonth() + 1 >= 10 ? t.getUTCFullYear() + 1 : t.getUTCFullYear();
}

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
  profile?: unknown; // chart data, used to write the AI reports
  year?: number; // 流年 year this order covers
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
    .map((x: any) => {
      const major = x.majorStars?.length ? x.majorStars.join("、") : "無主星";
      const minor = x.minorStars?.length ? `；輔星 ${x.minorStars.join("、")}` : "";
      const hua = x.mutagens?.length ? `；生年四化 ${x.mutagens.join("、")}` : "";
      return `${x.name}(${x.heavenlyStem ?? ""}${x.earthlyBranch})：${major}${minor}${hua}${x.isBodyPalace ? "【身宮】" : ""}`;
    })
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

// ---------- AI 深度報告解讀 / 流年運勢 ----------

const WUXING_OF_STEM = "木木火火土土金金水水";
const MONTH_RANGES = [
  "2/4–3/5", "3/6–4/4", "4/5–5/4", "5/5–6/5", "6/6–7/6", "7/7–8/6",
  "8/7–9/6", "9/7–10/7", "10/8–11/6", "11/7–12/6", "12/7–隔年1/4", "隔年1/5–2/3",
];
/** 紫微流年四化（依流年天干） */
const SIHUA: Record<string, [string, string, string, string]> = {
  甲: ["廉貞", "破軍", "武曲", "太陽"], 乙: ["天機", "天梁", "紫微", "太陰"],
  丙: ["天同", "天機", "文昌", "廉貞"], 丁: ["太陰", "天同", "天機", "巨門"],
  戊: ["貪狼", "太陰", "右弼", "天機"], 己: ["武曲", "貪狼", "天梁", "文曲"],
  庚: ["太陽", "武曲", "太陰", "天同"], 辛: ["巨門", "太陽", "文曲", "文昌"],
  壬: ["天梁", "紫微", "左輔", "武曲"], 癸: ["破軍", "巨門", "太陰", "貪狼"],
};

/** 十神 of `other` stem relative to the day master. */
function tenGod(dm: string, other: string) {
  const a = STEMS.indexOf(dm), b = STEMS.indexOf(other);
  if (a < 0 || b < 0) return "";
  const order = "木火土金水";
  const ea = order.indexOf(WUXING_OF_STEM[a]), eb = order.indexOf(WUXING_OF_STEM[b]);
  const same = a % 2 === b % 2;
  const rel = (eb - ea + 5) % 5; // 0 同我 1 我生 2 我剋 3 剋我 4 生我
  return [["比肩", "劫財"], ["食神", "傷官"], ["偏財", "正財"], ["七殺", "正官"], ["偏印", "正印"]][rel][same ? 0 : 1];
}

/** Facts about a 流年 computed by code, so the model never has to work them out itself. */
function liunianFacts(p: any, year: number) {
  const gz = yearGanZhi(year);
  const dm = p.bazi?.dayMaster ?? "";
  const palaces: any[] = p.ziwei?.palaces ?? [];
  const palaceOf = (star: string) =>
    palaces.find((x) => [...(x.majorStars ?? []), ...(x.minorStars ?? [])].includes(star));
  const yearPalace = palaces.find((x) => x.earthlyBranch === gz[1]);
  const hua = (SIHUA[gz[0]] ?? []).map((star, i) => {
    const pal = palaceOf(star);
    return `${star}化${"祿權科忌"[i]}→${pal ? `本命${pal.name}(${pal.earthlyBranch})` : "命盤中未列出此星"}`;
  });
  const firstStem = ((STEMS.indexOf(gz[0]) % 5) * 2 + 2) % 10;
  const months = MONTH_RANGES.map((range, i) => {
    const stem = STEMS[(firstStem + i) % 10];
    const branch = BRANCHES[(2 + i) % 12];
    return `${branch}月 ${stem}${branch}（國曆約 ${range}）天干為日主的${tenGod(dm, stem)}`;
  });
  return [
    `【${year} 流年資料（由程式算好，以此為準）】`,
    `流年干支：${gz}；流年天干 ${gz[0]} 對日主 ${dm} 為「${tenGod(dm, gz[0])}」`,
    `流年命宮：落在本命${yearPalace ? `${yearPalace.name}(${yearPalace.earthlyBranch})，主星 ${yearPalace.majorStars?.length ? yearPalace.majorStars.join("、") : "無"}` : "（未知）"}`,
    `流年四化（${gz[0]}年）：${hua.join("；")}`,
    `流月（以節氣分月）：\n${months.join("\n")}`,
  ].join("\n");
}

function statusLabel(p: any) {
  return `${p.input?.relationshipStatus === "stable" ? "穩定交往" : "單身"}・${p.input?.careerStatus === "stable" ? "在職穩定" : "待業中"}`;
}

const REPORT_RULES = `${RULES} 健康只談作息與保養傾向，不提疾病名稱。每一段都要點出命盤依據（哪一宮、哪顆星、哪一柱、五行或十神），讓客戶感覺這是專門寫給他的。只輸出報告本文，不要開場白或結語。
除了「一句話」「明燈」「三個關鍵提醒」「逐月重點」以外，每個標題都要在後面加「｜」與一句 8～14 字的重點摘要，寫出這一段最想讓客戶記住的事，要具體、不要空話，例如【感情｜認定才投入，說清楚比猜更好】。`;

function reportParts(kind: string, p: any, year: number) {
  const chart = chartText(p);
  if (kind === "deep") {
    return {
      system: `你是付費命理平台「星語所」的資深命理師，正在為客戶撰寫【深度報告解讀】。${REPORT_RULES}`,
      parts: [
        (_prev: string[]) =>
          `客戶命盤（已由排盤程式算好，以此為準，不要重算）：\n${chart}\n\n請寫報告的前半部，標題用【】，約 800～950 字：\n【你的命格一句話】（30 字內）\n【感情｜重點摘要】\n【事業｜重點摘要】（談工作風格、優勢與機會從哪裡來）\n【適合的工作方向｜重點摘要】（依命盤列出 3～4 種適合的工作類型或領域，每種一行寫「類型：為什麼適合（命盤依據）」，要具體到職務或產業；最後用一兩句說明比較不適合哪類工作環境與原因。依他選的現況（${statusLabel(p)}）調整：在職就談如何在現職發揮或下一步，待業就談優先投遞的方向）\n【財運｜重點摘要】`,
        (prev: string[]) =>
          `客戶命盤：\n${chart}\n\n報告前半部已寫好如下（不要重複其中的內容，語氣與判斷保持一致）：\n${prev[0]}\n\n請接著寫後半部，標題用【】，約 550～650 字：\n【健康與作息｜重點摘要】\n【家庭與親人｜重點摘要】\n【現況分析：${statusLabel(p)}的你｜重點摘要】（依他選的現況給具體建議）\n【給你的一盞明燈】（這是報告的收尾，給可能正在迷茫、身心疲累的人一個方向感。剛好三行，每行開頭照寫：\n方向：一句話把整份分析收斂成一個方向，40 字內，要點出命盤依據\n第一步：這週就能做的，很小、具體、沒力氣的人也做得到的一件事，35 字內\n想對你說：從他命盤裡的優點出發，溫暖真誠地鼓勵他，60～90 字；不說教、不打包票、不用「一定會」，也不要空泛的心靈雞湯）`,
      ],
    };
  }
  const gz = yearGanZhi(year);
  const facts = liunianFacts(p, year);
  return {
    system: `你是付費命理平台「星語所」的資深命理師，正在為客戶撰寫【${year} 流年運勢・逐月解析】。${REPORT_RULES} 依據要說明流年與本命的互動（流年十神、與本命四柱的刑沖合害、流年命宮、流年四化落宮），資料不足的月份就簡短一般性提醒，不要硬掰。`,
    parts: [
      (_prev: string[]) =>
        `客戶命盤（已由排盤程式算好，以此為準，不要重算）：\n${chart}\n\n${facts}\n\n請寫前半部，標題用【】，約 520～620 字：\n【${year} ${gz}年總論｜重點摘要】（80～120 字，這一年的主旋律與依據）\n【感情｜重點摘要】【事業｜重點摘要】【財運｜重點摘要】【健康｜重點摘要】【家庭｜重點摘要】（家庭談與家人、長輩的互動，以及居家與照顧上的變動；各 60～90 字，現況：${statusLabel(p)}）`,
      (prev: string[]) =>
        `客戶命盤：\n${chart}\n\n${facts}\n\n前半部已寫好如下（判斷要一致，不要重複）：\n${prev[0]}\n\n請接著寫後半部，標題用【】：\n【逐月重點】12 個月，依上面流月清單的順序，每月一行，格式：「寅月（國曆約 2/4–3/5）：重點一句＋提醒一句」，每月 45 字內\n【全年三個關鍵提醒】（條列 3 點）\n【這一年的明燈】（這是報告的收尾，給可能正在迷茫、身心疲累的人一個方向感。剛好三行，每行開頭照寫：\n方向：一句話把整份分析收斂成一個方向，40 字內，要點出命盤依據\n第一步：這一年開始時就能做的，很小、具體、沒力氣的人也做得到的一件事，35 字內\n想對你說：從他命盤裡的優點出發，溫暖真誠地鼓勵他，60～90 字；不說教、不打包票、不用「一定會」，也不要空泛的心靈雞湯）`,
    ],
  };
}

interface ReportRecord {
  parts: string[];
  busySince?: string;
  failures?: number;
  lastError?: string;
}

/** Writes one part per request (same reason as the council: stay inside the request time limit). */
async function handleReport(env: Env, no: string, kind: string, body: { profile?: any }) {
  const grants = REPORT_GRANTS[kind];
  const order = await getOrder(env, no);
  if (!grants || !order || !grants.has(order.product)) return json(env, { error: "not_found" }, 404);
  if (order.status !== "paid") return json(env, { status: "unpaid" }, 402);

  // orders paid before reports were AI-written carry no chart: accept it once, if it is the paid chart
  if (!order.profile && body.profile?.input && order.chart) {
    if ((await sha256Hex(chartKeyFromInput(body.profile.input))) === order.chart) {
      order.profile = body.profile;
      await putOrder(env, no, order);
    }
  }
  if (!order.profile) return json(env, { status: "failed", error: "missing_profile" }, 409);
  const year = order.year ?? liunianYear(new Date(order.paidAt ?? order.createdAt));

  const key = `report:${kind === "liunian" ? "v4" : "v3"}:${no}:${kind}`; // bump when the report format changes
  const rec = ((await env.ORDERS.get(key, "json")) as ReportRecord | null) ?? { parts: [] };
  const spec = reportParts(kind, order.profile, year);
  const done = () => json(env, { status: "done", text: rec.parts.join("\n\n"), year });
  if (rec.parts.length >= spec.parts.length) return done();
  if (rec.busySince && Date.now() - Date.parse(rec.busySince) < 150_000) {
    return json(env, { status: "running", step: rec.parts.length, of: spec.parts.length });
  }

  const save = (r: ReportRecord) => env.ORDERS.put(key, JSON.stringify(r), { expirationTtl: ORDER_TTL });
  await save({ ...rec, busySince: new Date().toISOString() });
  try {
    const i = rec.parts.length;
    let text = "";
    for (let attempt = 0; attempt < 2 && text.length < 200; attempt++) {
      text = (await claude(env, MODEL_READER, spec.system, spec.parts[i](rec.parts), 6000)).trim();
    }
    if (text.length < 200) throw new Error(`short ${kind} part ${i} (${text.length})`);
    rec.parts.push(text);
    delete rec.busySince;
    rec.failures = 0;
    await save(rec);
    return rec.parts.length >= spec.parts.length
      ? done()
      : json(env, { status: "running", step: rec.parts.length, of: spec.parts.length });
  } catch (err) {
    await save({ ...rec, busySince: undefined, failures: (rec.failures ?? 0) + 1, lastError: String(err).slice(0, 300) });
    return json(env, { status: "failed", error: String(err).slice(0, 200) }, 500);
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
      if (!product || !ON_SALE.has(body.product ?? "")) return json(env, { error: "unknown_product" }, 400);
      if (NEEDS_PROFILE.has(body.product ?? "") && !body.profile) return json(env, { error: "missing_profile" }, 400);
      const cfg = ecpayConfig(env);
      if (!cfg.merchantId || !cfg.hashKey || !cfg.hashIv) return json(env, { error: "payment_not_configured" }, 503);

      const no = newTradeNo();
      await putOrder(env, no, {
        product: body.product!,
        amount: product.amount,
        status: "pending",
        createdAt: new Date().toISOString(),
        profile: body.profile,
        year: REPORT_GRANTS.liunian.has(body.product!) ? liunianYear() : undefined,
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
      const reportOrder = (kind: string) => [...orders].reverse().find((o) => REPORT_GRANTS[kind].has(o.product))?.no ?? null;
      // a 流年 report covers one year: once the site sells the next year, last year's purchase no longer unlocks it
      let liunian: string | null = null;
      for (const o of [...orders].reverse()) {
        if (!REPORT_GRANTS.liunian.has(o.product)) continue;
        const full = await getOrder(env, o.no);
        const year = full?.year ?? liunianYear(new Date(full?.paidAt ?? full?.createdAt ?? Date.now()));
        if (year === liunianYear()) {
          liunian = o.no;
          break;
        }
      }
      return json(env, {
        products: [...new Set(products)],
        councilOrders: orders.filter((o) => HAS_COUNCIL.has(o.product)).map((o) => o.no),
        reportOrders: { deep: reportOrder("deep"), liunian },
      });
    }

    const councilMatch = path.match(/^\/api\/council\/([A-Z0-9]{6,20})$/);
    if (councilMatch && request.method === "POST") return handleCouncil(env, councilMatch[1]);

    const reportMatch = path.match(/^\/api\/report\/([A-Z0-9]{6,20})\/(deep|liunian)$/);
    if (reportMatch && request.method === "POST") {
      const body = (await request.json().catch(() => ({}))) as { profile?: unknown };
      return handleReport(env, reportMatch[1], reportMatch[2], body);
    }


    return json(env, { error: "not_found" }, 404);
  },
};
