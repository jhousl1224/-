import { API_BASE } from "../lib/api";
import type { BirthProfile } from "../lib/types";
import { openShareCardModal, rememberReportForShare } from "./shareCard";

export type ReportKind = "deep" | "liunian";

function esc(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The report comes back as plain text with 【】 headings: show it safely with light formatting. */
function formatReport(text: string) {
  return esc(text.trim())
    .split(/\n(?=【)/)
    .map((block) => {
      const m = block.match(/^【([^】]{1,50})】\s*([\s\S]*)$/);
      if (!m) return `<p>${block.replace(/\n+/g, "<br>")}</p>`;
      const [title, hint] = m[1].split(/[｜|]/).map((x) => x.trim());
      if (title.includes("明燈")) return lampCard(title, m[2]);
      const body = m[2].trim().replace(/\n+/g, "<br>");
      return `<section class="ai-report__block"><h3 class="ai-report__h">${title}${hint ? `<span class="ai-report__hint">${hint}</span>` : ""}</h3>${body ? `<p>${body}</p>` : ""}</section>`;
    })
    .join("");
}

const LAMP_LABELS: [RegExp, string][] = [
  [/^方向[:：]/, "你現在最該走的方向"],
  [/^第一步[:：]/, "可以踏出的第一步"],
  [/^想對你說[:：]/, "想對你說的話"],
];

/** The closing "一盞明燈" card: one direction, one small first step, a few warm words. Input is already escaped. */
function lampCard(title: string, body: string) {
  const rows = body
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const hit = LAMP_LABELS.find(([re]) => re.test(line));
      return hit
        ? `<p class="ai-lamp__label">${hit[1]}</p><p class="ai-lamp__text">${line.replace(hit[0], "").trim()}</p>`
        : `<p class="ai-lamp__text">${line}</p>`;
    })
    .join("");
  return `<section class="ai-lamp"><h3 class="ai-lamp__title">🪔 ${title}</h3>${rows}<p class="ai-lamp__care">如果你最近真的覺得很累，也可以找信任的人聊聊。你不需要一個人扛著。</p></section>`;
}

const COPY: Record<ReportKind, { title: string; titleEn: string; wait: string[] }> = {
  deep: {
    title: "你的深度報告解讀",
    titleEn: "Your in-depth reading",
    wait: ["命理師正在細看你的命盤…", "正在撰寫感情、事業與財運…", "正在撰寫健康、家庭與現況分析…"],
  },
  liunian: {
    title: "你的流年運勢・逐月解析",
    titleEn: "Your year ahead, month by month",
    wait: ["正在對照流年與你的本命…", "正在撰寫全年總論…", "正在逐月整理重點…"],
  },
};

/**
 * A panel that writes this chart's own report with AI once it has been paid for.
 * It listens for `starself:report-grant` ({ kind, orderNo }).
 */
export function mountAiReport(parent: HTMLElement, kind: ReportKind, profile: BirthProfile, onShown?: () => void) {
  const box = document.createElement("div");
  box.className = "ai-report";
  box.hidden = true;
  parent.appendChild(box);

  let shownOrder = "";
  const onGrant = (e: Event) => {
    if (!box.isConnected) {
      window.removeEventListener("starself:report-grant", onGrant);
      return;
    }
    const d = (e as CustomEvent<{ kind: ReportKind; orderNo: string }>).detail;
    if (!d || d.kind !== kind || !d.orderNo || d.orderNo === shownOrder) return;
    shownOrder = d.orderNo;
    box.hidden = false;
    onShown?.();
    void run(box, kind, profile, d.orderNo);
  };
  window.addEventListener("starself:report-grant", onGrant);
  return box;
}

async function run(box: HTMLElement, kind: ReportKind, profile: BirthProfile, orderNo: string) {
  const copy = COPY[kind];
  box.innerHTML = `
    <p class="ai-report__eyebrow"><span class="zh">${copy.title}</span><span class="en">${copy.titleEn}</span></p>
    <div class="progress-wrap"><div class="progress-track"><div class="progress-fill" data-role="fill"></div></div></div>
    <p class="council__step" data-role="step"></p>
    <p class="council__wait"><span class="zh">依你的命盤專屬撰寫，大約需要 1 分鐘，請不要關閉頁面。</span><span class="en">Written for your chart — about a minute, please keep this page open.</span></p>
  `;
  const fill = box.querySelector('[data-role="fill"]') as HTMLElement;
  const stepEl = box.querySelector('[data-role="step"]') as HTMLElement;
  let step = 0;
  const started = Date.now();
  const timer = window.setInterval(() => {
    const t = (Date.now() - started) / 1000;
    fill.style.width = `${Math.min(95, (t / 60) * 100)}%`;
    stepEl.textContent = copy.wait[Math.min(copy.wait.length - 1, t < 8 ? 0 : 1 + step)];
  }, 500);

  try {
    let text = "";
    let year: number | undefined;
    let failures = 0;
    let lastError = "";
    for (let attempt = 0; attempt < 30 && !text; attempt++) {
      // each call writes one part of the report; once written it is kept, so reopening is instant
      const res = await fetch(`${API_BASE}/api/report/${orderNo}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profile }),
      }).catch(() => null);
      const data = (res ? await res.json().catch(() => ({})) : {}) as { status?: string; text?: string; year?: number; step?: number; error?: string };
      if (data.error) lastError = data.error;
      if (typeof data.step === "number") step = data.step;
      if (data.status === "done" && data.text) {
        text = data.text;
        year = data.year;
      } else if (data.status === "running") await new Promise((r) => setTimeout(r, 1500));
      else if (++failures < 3) await new Promise((r) => setTimeout(r, 4000));
      else throw new Error(lastError || data.status || (res ? `HTTP ${res.status}` : "network"));
    }
    if (!text) throw new Error("timeout");
    window.clearInterval(timer);
    const title = kind === "liunian" && year ? `你的 ${year} 流年運勢・逐月解析` : copy.title;
    box.innerHTML = `
      <p class="ai-report__eyebrow"><span class="zh">${esc(title)}</span><span class="en">${copy.titleEn}</span></p>
      <div class="ai-report__body">${formatReport(text)}</div>
      <button type="button" class="share-card-btn" data-role="card"><span class="zh">產生我的${kind === "deep" ? "深度報告" : "流年運勢"}分享卡</span><span class="en">Create my share card</span></button>
      <p class="council__note"><span class="zh">分享卡預設只放重點摘要；健康與家庭要自己勾選才會顯示。</span><span class="en">Share cards show only the highlights.</span></p>
      <p class="council__note"><span class="zh">本報告由 AI 依你的命盤專屬撰寫，僅供參考，人生仍由你的選擇決定。</span><span class="en">Written by AI for your chart — for reflection, not prediction.</span></p>
    `;
    rememberReportForShare(kind, text, year);
    box.querySelector('[data-role="card"]')!.addEventListener("click", () =>
      openShareCardModal(profile, undefined, kind === "deep" ? "D" : "E"),
    );
  } catch (err) {
    window.clearInterval(timer);
    const code = esc(String((err as Error)?.message ?? err).slice(0, 120));
    box.innerHTML = `
      <p class="ai-report__eyebrow"><span class="zh">報告暫時沒有寫完</span><span class="en">The report was interrupted</span></p>
      <p class="council__desc"><span class="zh">你的付款已經保留，不需要重新付款。請稍後按下方按鈕繼續。</span><span class="en">Your payment is safe — no need to pay again. Please try again in a moment.</span></p>
      <button type="button" class="share-card-btn" data-role="retry"><span class="zh">繼續撰寫報告</span><span class="en">Try again</span></button>
      <p class="council__note">錯誤代碼：${code}</p>
    `;
    box.querySelector('[data-role="retry"]')!.addEventListener("click", () => void run(box, kind, profile, orderNo));
  }
}
