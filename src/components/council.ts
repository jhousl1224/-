import { API_BASE } from "../lib/api";
import type { BirthProfile } from "../lib/types";
import { paymentsEnabled } from "./payments";
import { openShareCardModal, type CouncilSynthesis } from "./shareCard";

import { PRICE } from "../lib/pricing";

export const COUNCIL_PRICE = PRICE.council;
export const PREMIUM_PRICE = PRICE.premium;

interface CouncilResult {
  synthesis: CouncilSynthesis;
  readings: { key: string; name: string; text: string }[];
}

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** Readings come back as plain text with 【】 headings — show them safely with light formatting. */
function formatReading(text: string) {
  return esc(text)
    .replace(/【([^】]{1,20})】/g, '<strong class="council-reading__h">【$1】</strong>')
    .replace(/\n+/g, "<br>");
}

const STEPS = [
  { zh: "三位命理師正在各自解盤…", en: "Three readers are studying your chart…" },
  { zh: "命理師正在匿名互評…", en: "The readers are reviewing each other…" },
  { zh: "主席正在整合最終報告…", en: "The chair is writing your final report…" },
];

export function mountCouncilOffer(content: HTMLElement, profile: BirthProfile) {
  const box = document.createElement("div");
  box.className = "council";
  content.appendChild(box);

  const enabled = paymentsEnabled();
  box.innerHTML = `
    <div class="council__head">
      <p class="council__title"><span class="zh">命理議會解盤</span><span class="en">The Reading Council</span></p>
      <span class="council__tag"><span class="zh">三師會審</span><span class="en">3 readers</span></span>
    </div>
    <p class="council__desc"><span class="zh">紫微、八字、星座三位 AI 命理師各自解盤、匿名互評，再由主席整合成一份只屬於你的議會報告，附專屬議會分享卡。</span><span class="en">Three AI readers — Zi Wei, Bazi and astrology — each read your chart, review one another anonymously, and a chair combines it all into one report made for you, with a council share card.</span></p>
    ${
      enabled
        ? `<div class="council__premium" data-role="premium">
      <p class="council__premium-badge"><span class="zh">最划算・上市優惠</span><span class="en">Best value · Launch offer</span></p>
      <button type="button" class="btn-primary council__buy" data-role="buy-premium">
        <span class="zh">⭐ 尊榮全解鎖 NT$${PREMIUM_PRICE}</span><span class="en">⭐ Premium — everything · NT$${PREMIUM_PRICE}</span>
      </button>
      <p class="council__premium-desc"><span class="zh">命理議會＋深度報告解讀＋流年運勢（單買合計 NT$${PRICE.separateTotal}）</span><span class="en">Council + in-depth reading + forecast (NT$${PRICE.separateTotal} separately)</span></p>
    </div>
    <button type="button" class="council__single" data-role="buy-council">
      <span class="zh">只要命理議會 NT$${COUNCIL_PRICE}</span><span class="en">Council only · NT$${COUNCIL_PRICE}</span>
    </button>`
        : `<button type="button" class="btn-primary council__buy" disabled><span class="zh">即將開放</span><span class="en">Coming soon</span></button>`
    }
  `;
  if (enabled) {
    const consent = document.createElement("p");
    consent.className = "council__note";
    consent.innerHTML = `<span class="zh">點擊付款即表示同意<a href="#terms">購買須知</a>（數位內容付款後立即提供，不適用七天猶豫期）。</span><span class="en">By paying you agree to the <a href="#terms">purchase terms</a>.</span>`;
    box.appendChild(consent);
  }
  box.querySelector('[data-role="buy-premium"]')?.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("starself:premium-request"));
  });
  box.querySelector('[data-role="buy-council"]')?.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("starself:council-request"));
  });
  // reports already fully unlocked: the premium bundle no longer makes sense, offer the council alone
  const hidePremium = () => box.querySelector<HTMLElement>('[data-role="premium"]')?.remove();
  window.addEventListener("starself:unlock-grant:all", hidePremium);

  let shownOrder = "";
  const onGrant = (e: Event) => {
    if (!box.isConnected) {
      window.removeEventListener("starself:council-grant", onGrant);
      return;
    }
    const orderNo = (e as CustomEvent<{ orderNo: string }>).detail?.orderNo;
    if (!orderNo || orderNo === shownOrder) return;
    shownOrder = orderNo;
    void runCouncil(box, profile, orderNo);
  };
  window.addEventListener("starself:council-grant", onGrant);
}

async function runCouncil(box: HTMLElement, profile: BirthProfile, orderNo: string) {
  box.innerHTML = `
    <p class="council__title"><span class="zh">命理議會進行中</span><span class="en">Council in session</span></p>
    <div class="progress-wrap"><div class="progress-track"><div class="progress-fill" data-role="fill"></div></div></div>
    <p class="council__step" data-role="step"></p>
    <p class="council__wait"><span class="zh">大約需要 1 分鐘，請不要關閉頁面。</span><span class="en">This takes about a minute — please keep this page open.</span></p>
  `;
  const fill = box.querySelector('[data-role="fill"]') as HTMLElement;
  const stepEl = box.querySelector('[data-role="step"]') as HTMLElement;
  const started = Date.now();
  const timer = window.setInterval(() => {
    const t = (Date.now() - started) / 1000;
    const pct = Math.min(95, (t / 70) * 100);
    fill.style.width = `${pct}%`;
    const step = STEPS[t < 25 ? 0 : t < 40 ? 1 : 2];
    stepEl.innerHTML = `<span class="zh">${step.zh}</span><span class="en">${step.en}</span>`;
  }, 500);

  try {
    let result: CouncilResult | null = null;
    let failures = 0;
    let lastError = "";
    for (let attempt = 0; attempt < 30 && !result; attempt++) {
      // each call advances the council by one stage (readers → reviews → chair)
      const res = await fetch(`${API_BASE}/api/council/${orderNo}`, { method: "POST" }).catch(() => null);
      const data = (res ? await res.json().catch(() => ({})) : {}) as { status?: string; result?: CouncilResult; error?: string; stage?: string };
      if (data.error) lastError = `${data.stage ?? ""} ${data.error}`.trim();
      if (data.status === "done" && data.result) result = data.result;
      else if (data.status === "running") await new Promise((r) => setTimeout(r, 1500));
      else if (++failures < 3) await new Promise((r) => setTimeout(r, 4000));
      else throw new Error(lastError || data.status || (res ? `HTTP ${res.status}` : "network"));
    }
    if (!result) throw new Error("timeout");
    window.clearInterval(timer);
    renderReport(box, profile, result);
  } catch (err) {
    window.clearInterval(timer);
    const code = esc(String((err as Error)?.message ?? err).slice(0, 120));
    box.innerHTML = `
      <p class="council__title"><span class="zh">議會暫時中斷了</span><span class="en">The council was interrupted</span></p>
      <p class="council__desc"><span class="zh">你的付款已經保留，不需要重新付款。請稍後按下方按鈕重試。</span><span class="en">Your payment is safe — no need to pay again. Please try again in a moment.</span></p>
      <button type="button" class="share-card-btn" data-role="retry"><span class="zh">重新召開議會</span><span class="en">Try again</span></button>
      <p class="council__note">錯誤代碼：${code}</p>
    `;
    box.querySelector('[data-role="retry"]')!.addEventListener("click", () => void runCouncil(box, profile, orderNo));
  }
}

function renderReport(box: HTMLElement, profile: BirthProfile, result: CouncilResult) {
  const s = result.synthesis;
  box.innerHTML = `
    <p class="council__eyebrow"><span class="zh">命理議會・主席報告</span><span class="en">Council report</span></p>
    <h3 class="council__headline">${esc(s.headline)}</h3>
    <p class="council__section"><span class="zh">三套命理一致認為</span><span class="en">All three agree</span></p>
    <div class="council__consensus">
      ${s.consensus
        .map(
          (c, i) => `
        <div class="council__point">
          <span class="council__num">${"一二三四五"[i] ?? i + 1}</span>
          <div>
            <p class="council__point-title">${esc(c.title)}</p>
            <p class="council__basis">${c.basis.map(esc).join(" ・ ")}</p>
            <p class="council__detail">${esc(c.detail)}</p>
          </div>
        </div>`,
        )
        .join("")}
    </div>
    <p class="council__section"><span class="zh">說法分歧與主席整合</span><span class="en">Where they differ</span></p>
    <p class="council__text">${esc(s.divergence)}</p>
    <p class="council__section"><span class="zh">具體建議</span><span class="en">What to do</span></p>
    <ul class="council__advice">${s.advice.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
    <div class="council__summary">
      <span class="zh">主席總結</span><span class="en">The chair's word</span>
      <p>${esc(s.summaryLine).replace("，", "，<br>")}</p>
    </div>
    <button type="button" class="share-card-btn" data-role="card"><span class="zh">產生我的議會分享卡</span><span class="en">Create my council card</span></button>
    <div class="council__readings">
      ${result.readings
        .map(
          (r) => `<details class="council-reading"><summary>${esc(r.name)}的完整解盤</summary><div class="council-reading__body">${formatReading(r.text)}</div></details>`,
        )
        .join("")}
    </div>
    <p class="council__note"><span class="zh">本報告由 AI 依傳統命理整理，僅供參考，人生仍由你的選擇決定。</span><span class="en">Generated by AI from traditional systems — for reflection, not prediction.</span></p>
  `;
  box.querySelector('[data-role="card"]')!.addEventListener("click", () => openShareCardModal(profile, s));
}
