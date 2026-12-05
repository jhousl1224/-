import { API_BASE } from "../lib/api";
import type { BirthInput, BirthProfile } from "../lib/types";

export type Product = "base" | "thisyear" | "nextyear" | "all" | "council" | "premium";

const REQUEST_EVENTS: Record<string, Product> = {
  "starself:unlock-request": "base",
  "starself:unlock-request:nextyear": "nextyear",
  "starself:council-request": "council",
  "starself:premium-request": "premium",
};

const GRANT_EVENTS: Record<Exclude<Product, "council" | "premium">, string> = {
  base: "starself:unlock-grant",
  thisyear: "starself:unlock-grant:thisyear",
  nextyear: "starself:unlock-grant:nextyear",
  all: "starself:unlock-grant:all",
};

const PURCHASES_KEY = "starself:purchases";
const PENDING_KEY = "starself:pending";

type ReportKind = "deep" | "liunian";

interface Purchases {
  [chartKey: string]: { products: Product[]; councilOrders: string[]; reportOrders?: Partial<Record<ReportKind, string>> };
}

/** Which AI reports each product includes. */
const REPORTS_OF: Partial<Record<Product, ReportKind[]>> = {
  base: ["deep"],
  nextyear: ["liunian"],
  all: ["deep", "liunian"],
  premium: ["deep", "liunian"],
};

interface Pending {
  orderNo: string;
  product: Product;
  input: BirthInput;
}

let current: { input: BirthInput; profile: BirthProfile } | null = null;
let busy = false;

function chartKey(input: BirthInput) {
  return [
    input.calendarType,
    input.year,
    input.month,
    input.day,
    input.hour,
    input.minute,
    input.isLeapMonth ? 1 : 0,
    input.gender,
    input.birthplace.id,
  ].join("|");
}

async function chartHash(input: BirthInput) {
  try {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(chartKey(input)));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode — purchases just won't persist across reloads */
  }
}

function recordPurchase(input: BirthInput, product: Product, orderNo: string) {
  const all = readJson<Purchases>(PURCHASES_KEY, {});
  const entry = (all[chartKey(input)] ??= { products: [], councilOrders: [] });
  if (product === "council" || product === "premium") {
    if (orderNo && !entry.councilOrders.includes(orderNo)) entry.councilOrders.push(orderNo);
  }
  const report = product === "premium" ? "all" : product === "council" ? null : product;
  if (report && !entry.products.includes(report)) entry.products.push(report);
  if (orderNo) {
    for (const kind of REPORTS_OF[product] ?? []) (entry.reportOrders ??= {})[kind] = orderNo;
  }
  writeJson(PURCHASES_KEY, all);
}

function clearReportOrder(input: BirthInput, kind: ReportKind) {
  const all = readJson<Purchases>(PURCHASES_KEY, {});
  const entry = all[chartKey(input)];
  if (!entry?.reportOrders?.[kind]) return;
  delete entry.reportOrders[kind];
  writeJson(PURCHASES_KEY, all);
}

function recordReportOrder(input: BirthInput, kind: ReportKind, orderNo: string) {
  const all = readJson<Purchases>(PURCHASES_KEY, {});
  const entry = (all[chartKey(input)] ??= { products: [], councilOrders: [] });
  (entry.reportOrders ??= {})[kind] = orderNo;
  writeJson(PURCHASES_KEY, all);
}

// ---------- small status banner ----------

let noticeEl: HTMLElement | null = null;
let noticeTimer: number | undefined;
export function notice(zh: string, en = "", sticky = false) {
  if (!noticeEl) {
    noticeEl = document.createElement("div");
    noticeEl.className = "pay-notice";
    noticeEl.setAttribute("role", "status");
    document.body.appendChild(noticeEl);
  }
  noticeEl.innerHTML = `<span class="zh">${zh}</span>${en ? `<span class="en">${en}</span>` : ""}`;
  noticeEl.classList.add("is-visible");
  window.clearTimeout(noticeTimer);
  if (!sticky) noticeTimer = window.setTimeout(() => noticeEl?.classList.remove("is-visible"), 4200);
}

function hideNotice() {
  noticeEl?.classList.remove("is-visible");
}

// ---------- checkout ----------

async function startCheckout(product: Product) {
  if (!current || busy) return;
  busy = true;
  notice("正在前往安全付款頁面…", "Taking you to secure checkout…", true);
  try {
    const res = await fetch(`${API_BASE}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        product,
        profile: current.profile, // every report is written by AI from this chart
        chart: await chartHash(current.input),
      }),
    });
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as { action: string; fields: Record<string, string>; orderNo: string };
    writeJson(PENDING_KEY, { orderNo: data.orderNo, product, input: current.input } satisfies Pending);

    const form = document.createElement("form");
    form.method = "POST";
    form.action = data.action;
    form.style.display = "none";
    for (const [k, v] of Object.entries(data.fields)) {
      const field = document.createElement("input");
      field.type = "hidden";
      field.name = k;
      field.value = v;
      form.appendChild(field);
    }
    document.body.appendChild(form);
    form.submit();
  } catch {
    busy = false;
    notice("付款頁面暫時打不開，請稍後再試。", "Checkout is unavailable right now — please try again shortly.");
  }
}

function grant(product: Product) {
  if (product === "council") return;
  if (product === "premium") product = "all";
  window.dispatchEvent(new CustomEvent(GRANT_EVENTS[product]));
}

/** Re-applies everything this chart has already paid for (after each render). */
export async function applyPurchases() {
  if (!current) return;
  const input = current.input;

  // purchases remembered by the server (any device, private browsing, cleared storage)
  if (API_BASE) {
    try {
      const hash = await chartHash(input);
      if (hash) {
        const res = await fetch(`${API_BASE}/api/purchases/${hash}`);
        if (res.ok) {
          const data = (await res.json()) as {
            products: Product[];
            councilOrders: string[];
            reportOrders?: Partial<Record<ReportKind, string | null>>;
          };
          data.products.forEach((p) => recordPurchase(input, p, ""));
          data.councilOrders.forEach((no) => recordPurchase(input, "council", no));
          for (const [kind, no] of Object.entries(data.reportOrders ?? {})) {
            if (no) recordReportOrder(input, kind as ReportKind, no);
            else if (kind === "liunian") clearReportOrder(input, "liunian"); // last year's 流年 doesn't unlock this year's
          }
        }
      }
    } catch {
      /* offline: fall back to what this browser remembers */
    }
  }
  if (!current || current.input !== input) return; // the chart changed while we were waiting

  const entry = readJson<Purchases>(PURCHASES_KEY, {})[chartKey(input)];
  if (!entry) return;
  entry.products.forEach((p) => grant(p));
  entry.councilOrders.forEach((orderNo) =>
    window.dispatchEvent(new CustomEvent("starself:council-grant", { detail: { orderNo } })),
  );
  for (const [kind, orderNo] of Object.entries(entry.reportOrders ?? {})) {
    if (orderNo) window.dispatchEvent(new CustomEvent("starself:report-grant", { detail: { kind, orderNo } }));
  }
}

export function setCurrentChart(input: BirthInput, profile: BirthProfile) {
  current = { input, profile };
}

export const paymentsEnabled = () => Boolean(API_BASE);

async function waitForPaid(orderNo: string) {
  for (let i = 0; i < 12; i++) {
    try {
      const res = await fetch(`${API_BASE}/api/order/${orderNo}`);
      if (res.ok) {
        const data = (await res.json()) as { status: string };
        if (data.status === "paid") return true;
      }
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

/**
 * Wires the unlock buttons to checkout and handles the return from 綠界.
 * `showChart` re-renders a saved birth input (used after coming back from payment).
 */
export async function initPayments(showChart: (input: BirthInput) => Promise<void>) {
  for (const [eventName, product] of Object.entries(REQUEST_EVENTS)) {
    window.addEventListener(eventName, () => {
      if (!API_BASE) {
        // Backend not deployed yet: keep the previous free-preview behaviour.
        grant(product);
        return;
      }
      void startCheckout(product);
    });
  }

  const params = new URLSearchParams(location.search);
  const orderNo = params.get("order");
  if (!orderNo || !API_BASE) return;
  params.delete("order");
  const clean = `${location.pathname}${params.toString() ? `?${params}` : ""}${location.hash}`;
  history.replaceState(null, "", clean);

  const pending = readJson<Pending | null>(PENDING_KEY, null);
  if (!pending || pending.orderNo !== orderNo) return;

  notice("正在確認付款結果…", "Confirming your payment…", true);
  const paid = await waitForPaid(orderNo);
  if (paid) {
    recordPurchase(pending.input, pending.product, orderNo);
    localStorage.removeItem(PENDING_KEY);
    hideNotice();
    notice("付款成功，已為你解鎖！", "Payment received — unlocked!");
  } else {
    notice("尚未收到付款結果。如果已經扣款，請稍後重新整理頁面。", "We haven't received the payment result yet. If you were charged, refresh in a moment.");
  }
  await showChart(pending.input);
}
