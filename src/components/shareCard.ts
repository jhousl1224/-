import type { BirthProfile } from "../lib/types";
import {
  DAY_MASTER_COPY,
  NO_STAR_LINE,
  NO_STAR_TAGLINE,
  SIGN_LINES,
  STAR_LINES,
  STEM_WUXING,
  ZODIAC_LINES,
  seasonOf,
} from "../lib/shareCardData";

// 暖金大地 palette (keep in sync with base.css / DESIGN.md)
const C = {
  bg: "#fbf8f2",
  surface: "#fffdf9",
  sand: "#f2e8d8",
  line: "#d9c7a7",
  gold: "#c9a55c",
  goldText: "#8a6a2e",
  terracotta: "#a8653f",
  olive: "#7c7650",
  ink: "#3b2a1e",
  inkSoft: "#6e5a47",
};
const SERIF = '"Noto Serif TC", serif';
const SANS = '"Noto Sans TC", sans-serif';
const W = 1080;
const H = 1920;
const BRANCHES = "子丑寅卯辰巳午未申酉戌亥";
const SITE_NAME = "星語所 StarSelf";

interface CardData {
  title: string;
  tagline: string;
  ziweiMain: string;
  ziweiLine: string;
  ziweiShort: string;
  baziMain: string;
  baziLine: string;
  zodiacMain: string;
  zodiacLine: string;
  sign: string;
  signLine: string;
  keywords: string[];
  dayMaster: string;
  dayMasterTitle: string;
  seasonLine: string;
  poem: string[];
  animal: string;
}

function buildCardData(profile: BirthProfile): CardData {
  const stars = profile.ziwei.soulPalaceMajorStars.filter((s) => s in STAR_LINES);
  const soul = profile.ziwei.palaces.find((p) => p.isSoulPalace);
  const oppositeBranch = soul ? BRANCHES[(BRANCHES.indexOf(soul.earthlyBranch) + 6) % 12] : "";
  const borrowed =
    profile.ziwei.palaces.find((p) => p.earthlyBranch === oppositeBranch)?.majorStars.filter((s) => s in STAR_LINES) ?? [];

  const dm = profile.bazi.dayMaster;
  const dmWuxing = STEM_WUXING[dm] ?? "";
  const dmCopy = DAY_MASTER_COPY[dm] ?? DAY_MASTER_COPY["戊"];
  const yearWuxing = STEM_WUXING[profile.bazi.year.gan] ?? "";
  const animal = profile.zodiac.animal;

  const hasStar = stars.length > 0;
  return {
    title: hasStar ? stars.join("") : "命無正曜",
    tagline: hasStar ? STAR_LINES[stars[0]] : NO_STAR_TAGLINE,
    ziweiMain: hasStar ? profile.ziwei.fiveElementsClass : borrowed.length ? `借${borrowed.join("・")}` : "命無正曜",
    ziweiLine: hasStar ? STAR_LINES[stars[stars.length - 1]] : NO_STAR_LINE,
    ziweiShort: hasStar ? `命宮 ${stars.join("")}` : "命無正曜",
    baziMain: `${dm}${dmWuxing}日主`,
    baziLine: dmCopy.tileLine,
    zodiacMain: `${profile.bazi.year.ganZhi}・${yearWuxing}${animal}`,
    zodiacLine: ZODIAC_LINES[animal] ?? "",
    sign: profile.western.sign,
    signLine: SIGN_LINES[profile.western.sign] ?? "",
    keywords: dmCopy.keywords,
    dayMaster: dm,
    dayMasterTitle: `${dm}${dmWuxing}・${dmCopy.name}`,
    seasonLine: `生於${seasonOf(profile.bazi.month.zhi)}的${dmCopy.image}`,
    poem: dmCopy.poem,
    animal: `${yearWuxing}${animal}`,
  };
}

// ---------- drawing helpers ----------

function font(weight: number, size: number, family: string) {
  return `${weight} ${size}px ${family}`;
}

/** Draws text with manual letter spacing. align: left | center | right relative to x. */
function spaced(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
  align: "left" | "center" | "right" = "left",
) {
  const chars = [...text];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
  let cx = align === "center" ? x - total / 2 : align === "right" ? x - total : x;
  const prevAlign = ctx.textAlign;
  ctx.textAlign = "left";
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += widths[i] + spacing;
  });
  ctx.textAlign = prevAlign;
  return total;
}

function spacedWidth(ctx: CanvasRenderingContext2D, text: string, spacing: number) {
  const chars = [...text];
  return chars.reduce((a, ch) => a + ctx.measureText(ch).width, 0) + spacing * Math.max(0, chars.length - 1);
}

/** Shrinks the font until the text fits maxWidth. */
function fitSize(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, maxWidth: number, spacing = 0) {
  let s = size;
  ctx.font = font(weight, s, family);
  while (s > 12 && spacedWidth(ctx, text, spacing) > maxWidth) {
    s -= 2;
    ctx.font = font(weight, s, family);
  }
  return s;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Metallic gold fill spanning the glyph box from (top) to (top + size). */
function goldFill(ctx: CanvasRenderingContext2D, top: number, size: number) {
  const g = ctx.createLinearGradient(0, top, 0, top + size);
  g.addColorStop(0, "#d8bb7c");
  g.addColorStop(0.38, "#b8924a");
  g.addColorStop(0.62, "#85652a");
  g.addColorStop(0.82, "#c4a15a");
  g.addColorStop(1, "#8a6a2e");
  return g;
}

function goldText(ctx: CanvasRenderingContext2D, text: string, x: number, baseline: number, size: number, spacing: number) {
  ctx.save();
  ctx.fillStyle = goldFill(ctx, baseline - size * 0.88, size);
  ctx.shadowColor = "rgba(156, 122, 58, 0.28)";
  ctx.shadowBlur = size * 0.09;
  ctx.shadowOffsetY = size * 0.035;
  spaced(ctx, text, x, baseline, spacing, "center");
  ctx.restore();
}

function softShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = "rgba(120, 90, 50, 0.10)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
}

function noShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

let qrImage: Promise<HTMLImageElement | null> | null = null;
function loadQr() {
  if (!qrImage) {
    qrImage = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = `${import.meta.env.BASE_URL}share-qr.png`;
    });
  }
  return qrImage;
}

async function ensureFonts() {
  const specs = [
    font(900, 100, SERIF),
    font(700, 100, SERIF),
    font(500, 100, SERIF),
    font(700, 100, SANS),
    font(500, 100, SANS),
    font(400, 100, SANS),
  ];
  try {
    await Promise.all(specs.map((s) => document.fonts.load(s, "星語所命盤")));
  } catch {
    /* fall back to system fonts */
  }
}

// ---------- card A: 金框命盤 ----------

function drawCardA(ctx: CanvasRenderingContext2D, d: CardData, qr: HTMLImageElement | null) {
  const bg = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H * 0.75);
  bg.addColorStop(0, "#f4e6ce");
  bg.addColorStop(0.55, C.bg);
  bg.addColorStop(1, C.sand);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // double gold frame
  ctx.lineWidth = 2;
  ctx.strokeStyle = C.gold;
  roundRect(ctx, 72, 72, W - 144, H - 144, 28);
  ctx.stroke();
  ctx.strokeStyle = "rgba(201, 165, 92, 0.5)";
  roundRect(ctx, 84, 84, W - 168, H - 168, 18);
  ctx.stroke();

  const L = 138;
  const R = W - 138;
  const CW = R - L;
  ctx.textBaseline = "alphabetic";

  // header
  ctx.fillStyle = C.goldText;
  ctx.font = font(700, 30, SERIF);
  spaced(ctx, SITE_NAME, L, 182, 6, "left");
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 24, SANS);
  spaced(ctx, "我的命理速寫", R, 180, 4, "right");

  // title block
  ctx.fillStyle = C.terracotta;
  ctx.font = font(500, 30, SANS);
  spaced(ctx, "紫微命宮", W / 2, 292, 12, "center");
  const titleSize = fitSize(ctx, d.title, 900, 168, SERIF, CW, 12);
  goldText(ctx, d.title, W / 2, 292 + 40 + titleSize * 0.92, titleSize, 12);
  ctx.fillStyle = C.ink;
  ctx.font = font(500, 44, SERIF);
  spaced(ctx, d.tagline, W / 2, 292 + 40 + titleSize * 0.92 + 92, 6, "center");

  // 2×2 tiles
  const tiles = [
    { label: "紫微斗數", main: d.ziweiMain, line: d.ziweiLine },
    { label: "八字日主", main: d.baziMain, line: d.baziLine },
    { label: "生肖", main: d.zodiacMain, line: d.zodiacLine },
    { label: "太陽星座", main: d.sign, line: d.signLine },
  ];
  const gap = 24;
  const tw = (CW - gap) / 2;
  const th = 222;
  const top = 724;
  tiles.forEach((t, i) => {
    const x = L + (i % 2) * (tw + gap);
    const y = top + Math.floor(i / 2) * (th + gap);
    ctx.save();
    softShadow(ctx);
    ctx.fillStyle = C.surface;
    roundRect(ctx, x, y, tw, th, 20);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = C.line;
    roundRect(ctx, x, y, tw, th, 20);
    ctx.stroke();

    const inner = tw - 64;
    ctx.fillStyle = C.terracotta;
    ctx.font = font(500, 24, SANS);
    spaced(ctx, t.label, x + 32, y + 32 + 26, 6, "left");
    ctx.fillStyle = C.goldText;
    fitSize(ctx, t.main, 700, 44, SERIF, inner);
    ctx.fillText(t.main, x + 32, y + 32 + 26 + 20 + 50);
    ctx.fillStyle = C.inkSoft;
    fitSize(ctx, t.line, 400, 26, SANS, inner);
    ctx.fillText(t.line, x + 32, y + th - 40);
  });

  // keywords
  const kwTop = top + th * 2 + gap + 96;
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 26, SANS);
  spaced(ctx, "我的關鍵字", W / 2, kwTop, 8, "center");
  const chipColors = [C.terracotta, C.olive, C.goldText];
  ctx.font = font(700, 32, SANS);
  const chipW = d.keywords.map((k) => ctx.measureText(k).width + 68);
  const chipH = 80;
  const totalW = chipW.reduce((a, b) => a + b, 0) + 20 * (d.keywords.length - 1);
  let cx = W / 2 - totalW / 2;
  const chipY = kwTop + 32;
  d.keywords.forEach((k, i) => {
    ctx.fillStyle = chipColors[i % chipColors.length];
    roundRect(ctx, cx, chipY, chipW[i], chipH, chipH / 2);
    ctx.fill();
    ctx.fillStyle = C.surface;
    ctx.textAlign = "center";
    ctx.fillText(k, cx + chipW[i] / 2, chipY + 52);
    ctx.textAlign = "left";
    cx += chipW[i] + 20;
  });

  // footer
  const qrSize = 150;
  const qrY = H - 144 - 72 - qrSize + 40;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(L, qrY - 44);
  ctx.lineTo(R, qrY - 44);
  ctx.stroke();
  drawQr(ctx, qr, L, qrY, qrSize);
  ctx.fillStyle = C.ink;
  ctx.font = font(700, 40, SERIF);
  ctx.fillText("你是哪一種命格？", L + qrSize + 36, qrY + 66);
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 28, SANS);
  ctx.fillText("掃碼免費排盤・星語所 StarSelf", L + qrSize + 36, qrY + 114);
}

function drawQr(ctx: CanvasRenderingContext2D, qr: HTMLImageElement | null, x: number, y: number, size: number) {
  ctx.fillStyle = C.surface;
  roundRect(ctx, x, y, size, size, 16);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (qr) {
    ctx.save();
    roundRect(ctx, x + 4, y + 4, size - 8, size - 8, 12);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, x + 4, y + 4, size - 8, size - 8);
    ctx.restore();
  }
}

// ---------- card B: 極簡大字 ----------

function drawCardB(ctx: CanvasRenderingContext2D, d: CardData) {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, C.bg);
  bg.addColorStop(0.55, "#f6eddd");
  bg.addColorStop(1, "#e9d9be");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = C.goldText;
  ctx.font = font(700, 30, SERIF);
  spaced(ctx, SITE_NAME, W / 2, 162, 10, "center");

  // medallion
  const cy = 560;
  const r = 320;
  ctx.fillStyle = "rgba(168, 101, 63, 0.07)";
  ctx.beginPath();
  ctx.arc(W / 2, cy, r + 24, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(201, 165, 92, 0.35)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W / 2, cy, r + 25, 0, Math.PI * 2);
  ctx.stroke();
  ctx.save();
  ctx.shadowColor = "rgba(120, 90, 50, 0.12)";
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 30;
  const disc = ctx.createRadialGradient(W / 2, cy - 30, 0, W / 2, cy, r);
  disc.addColorStop(0, C.surface);
  disc.addColorStop(0.7, "#f7eedf");
  disc.addColorStop(1, "#f7eedf");
  ctx.fillStyle = disc;
  ctx.beginPath();
  ctx.arc(W / 2, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(W / 2, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.font = font(900, 420, SERIF);
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = goldFill(ctx, cy - 210, 420);
  ctx.shadowColor = "rgba(156, 122, 58, 0.3)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  ctx.fillText(d.dayMaster, W / 2, cy + 10);
  ctx.restore();
  noShadow(ctx);

  // titles
  ctx.fillStyle = C.ink;
  fitSize(ctx, d.dayMasterTitle, 700, 76, SERIF, W - 192, 10);
  spaced(ctx, d.dayMasterTitle, W / 2, 1028, 10, "center");
  ctx.fillStyle = C.terracotta;
  ctx.font = font(400, 34, SANS);
  spaced(ctx, d.seasonLine, W / 2, 1092, 4, "center");

  ctx.fillStyle = C.gold;
  ctx.fillRect(W / 2 - 60, 1150, 120, 2);

  ctx.fillStyle = C.goldText;
  ctx.font = font(500, 46, SERIF);
  ctx.textAlign = "center";
  d.poem.forEach((line, i) => ctx.fillText(line, W / 2, 1250 + i * 78));
  ctx.textAlign = "left";

  // footer
  const info = `紫微 ${d.ziweiShort}　｜　${d.animal}　｜　${d.sign}`;
  ctx.fillStyle = C.inkSoft;
  fitSize(ctx, info, 400, 28, SANS, W - 192, 2);
  spaced(ctx, info, W / 2, 1660, 2, "center");

  const cta = "測你的日主 → 星語所";
  ctx.font = font(700, 32, SANS);
  const bw = spacedWidth(ctx, cta, 4) + 96;
  const bh = 84;
  const by = 1706;
  ctx.fillStyle = C.terracotta;
  roundRect(ctx, W / 2 - bw / 2, by, bw, bh, bh / 2);
  ctx.fill();
  ctx.fillStyle = C.surface;
  spaced(ctx, cta, W / 2, by + 54, 4, "center");
}

// ---------- card C: 命理議會（付費限定） ----------

export interface CouncilSynthesis {
  headline: string;
  consensus: { title: string; basis: string[]; detail: string }[];
  divergence: string;
  advice: string[];
  summaryLine: string;
}

function drawCardC(ctx: CanvasRenderingContext2D, council: CouncilSynthesis, qr: HTMLImageElement | null) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, H, 0, W / 2, H, H * 0.6);
  glow.addColorStop(0, "#ead9bc");
  glow.addColorStop(0.5, "#f6eddd");
  glow.addColorStop(1, "rgba(251, 248, 242, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = C.goldText;
  ctx.font = font(700, 28, SERIF);
  spaced(ctx, SITE_NAME, W / 2, 146, 10, "center");
  ctx.font = font(900, 120, SERIF);
  goldText(ctx, "命理議會", W / 2, 296, 120, 14);
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 32, SANS);
  spaced(ctx, "紫微・八字・星座　三師會審", W / 2, 360, 4, "center");

  const seals = [
    { ch: "紫", color: C.terracotta },
    { ch: "八", color: C.goldText },
    { ch: "星", color: C.olive },
  ];
  seals.forEach((seal, i) => {
    const cx = W / 2 + (i - 1) * 178;
    const cy = 497;
    ctx.strokeStyle = C.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = seal.color;
    ctx.beginPath();
    ctx.arc(cx, cy, 75, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.surface;
    ctx.font = font(700, 56, SERIF);
    ctx.textAlign = "center";
    ctx.fillText(seal.ch, cx, cy + 20);
    ctx.textAlign = "left";
  });

  ctx.fillStyle = C.ink;
  ctx.font = font(700, 48, SERIF);
  spaced(ctx, "三套命理，一致認為我：", W / 2, 680, 4, "center");

  const L = 80;
  const boxW = W - 160;
  const items = council.consensus.slice(0, 3);
  items.forEach((item, i) => {
    const y = 745 + i * 207;
    ctx.save();
    softShadow(ctx);
    ctx.fillStyle = C.surface;
    roundRect(ctx, L, y, boxW, 183, 22);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    roundRect(ctx, L, y, boxW, 183, 22);
    ctx.stroke();

    ctx.font = font(900, 72, SERIF);
    ctx.save();
    ctx.fillStyle = goldFill(ctx, y + 36, 72);
    ctx.fillText("一二三"[i], L + 36, y + 100);
    ctx.restore();

    const textX = L + 138;
    const textW = boxW - 138 - 36;
    ctx.fillStyle = C.ink;
    fitSize(ctx, item.title, 700, 42, SANS, textW);
    ctx.fillText(item.title, textX, y + 78);
    ctx.fillStyle = C.terracotta;
    const basis = item.basis.join(" ・ ");
    fitSize(ctx, basis, 400, 27, SANS, textW);
    ctx.fillText(basis, textX, y + 134);
  });

  // 主席總結
  ctx.fillStyle = C.terracotta;
  ctx.font = font(400, 26, SANS);
  spaced(ctx, "主席總結", W / 2, 1425, 8, "center");
  const summary = council.summaryLine.trim();
  const cut = summary.indexOf("，");
  const lines = cut > 0 && cut < summary.length - 1 ? [summary.slice(0, cut + 1), summary.slice(cut + 1)] : [summary];
  ctx.fillStyle = C.goldText;
  lines.forEach((line, i) => {
    fitSize(ctx, line, 700, 44, SERIF, W - 200);
    ctx.textAlign = "center";
    ctx.fillText(line, W / 2, 1497 + i * 70);
    ctx.textAlign = "left";
  });

  // footer
  const fy = 1653;
  ctx.fillStyle = C.ink;
  roundRect(ctx, L, fy, boxW, 212, 22);
  ctx.fill();
  ctx.fillStyle = "#efdcaa";
  ctx.font = font(700, 40, SERIF);
  ctx.fillText("三位命理師怎麼看你？", L + 40, fy + 92);
  ctx.fillStyle = C.sand;
  ctx.font = font(400, 27, SANS);
  ctx.fillText("掃碼召開你的命理議會", L + 40, fy + 140);
  drawQr(ctx, qr, L + boxW - 40 - 140, fy + 36, 140);
}

// ---------- cards D / E: 深度報告・流年運勢（付費限定） ----------

interface ReportBlock {
  title: string;
  hint: string;
  body: string;
}

/** Splits an AI report (【標題｜摘要】 sections) into blocks. */
function parseReport(text: string): ReportBlock[] {
  return text
    .split(/\n(?=【)/)
    .map((block) => {
      const m = block.trim().match(/^【([^】]{1,50})】\s*([\s\S]*)$/);
      if (!m) return null;
      const [title, hint = ""] = m[1].split(/[｜|]/).map((x) => x.trim());
      return { title, hint, body: m[2].trim() };
    })
    .filter((b): b is ReportBlock => Boolean(b));
}

const findBlock = (blocks: ReportBlock[], key: string) => blocks.find((b) => b.title.includes(key));

/** The 方向 line of the closing 明燈 card. */
function lampDirection(blocks: ReportBlock[]) {
  const lamp = findBlock(blocks, "明燈");
  const line = lamp?.body.split(/\n+/).find((l) => /^方向[:：]/.test(l.trim()));
  return line ? line.trim().replace(/^方向[:：]\s*/, "") : "";
}

const NO_LINE_START = "，。、；：！？）」』》,.;:!?)";

/** Wraps CJK text into lines no wider than maxWidth (punctuation never starts a line). */
function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const lines: string[] = [];
  let cur = "";
  for (const ch of [...text]) {
    if (cur && ctx.measureText(cur + ch).width > maxWidth && !NO_LINE_START.includes(ch)) {
      lines.push(cur);
      cur = ch;
    } else cur += ch;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Picks the largest size (down to minSize) at which the text fits in maxLines. */
function fitWrap(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, minSize: number, family: string, maxWidth: number, maxLines: number) {
  let s = size;
  for (;;) {
    ctx.font = font(weight, s, family);
    const lines = wrapLines(ctx, text, maxWidth);
    if (lines.length <= maxLines || s <= minSize) return { size: s, lines: lines.slice(0, maxLines) };
    s -= 2;
  }
}

function paperBackground(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H * 0.7);
  glow.addColorStop(0, "#f2e2c4");
  glow.addColorStop(0.55, "rgba(251, 248, 242, 0.4)");
  glow.addColorStop(1, "rgba(251, 248, 242, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = "alphabetic";
}

/** Three summary rows: coloured topic seal + the section's one-line summary. */
function drawSummaryRows(ctx: CanvasRenderingContext2D, rows: { label: string; text: string }[], top: number, rowH = 140) {
  const L = 80;
  const boxW = W - 160;
  const colors = [C.terracotta, C.goldText, C.olive, "#9a7b5a", "#b07a56"];
  const r = Math.round(rowH * 0.33);
  rows.slice(0, 5).forEach((row, i) => {
    const y = top + i * (rowH + 24);
    ctx.save();
    softShadow(ctx);
    ctx.fillStyle = C.surface;
    roundRect(ctx, L, y, boxW, rowH, 22);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    roundRect(ctx, L, y, boxW, rowH, 22);
    ctx.stroke();

    const cx = L + 34 + r;
    const cy = y + rowH / 2;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.surface;
    ctx.font = font(700, Math.round(r * 0.87), SERIF);
    ctx.textAlign = "center";
    ctx.fillText(row.label, cx, cy + r * 0.3);
    ctx.textAlign = "left";

    const textX = cx + r + 30;
    const textW = L + boxW - 36 - textX;
    ctx.fillStyle = C.ink;
    const fit = fitWrap(ctx, row.text, 700, rowH >= 140 ? 40 : 36, 28, SANS, textW, 2);
    const lh = fit.size * 1.35;
    const startY = cy + fit.size * 0.36 - ((fit.lines.length - 1) * lh) / 2;
    fit.lines.forEach((line, li) => ctx.fillText(line, textX, startY + li * lh));
  });
}

/** The 明燈 panel: small label, then the direction in warm gold serif. */
function drawLampPanel(ctx: CanvasRenderingContext2D, label: string, text: string, top: number, height: number) {
  const L = 80;
  const boxW = W - 160;
  const g = ctx.createLinearGradient(0, top, 0, top + height);
  g.addColorStop(0, "#fdf6e6");
  g.addColorStop(1, C.sand);
  ctx.save();
  ctx.shadowColor = "rgba(201, 165, 92, 0.22)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = g;
  roundRect(ctx, L, top, boxW, height, 26);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 2;
  roundRect(ctx, L, top, boxW, height, 26);
  ctx.stroke();

  // small lamp flame
  const fx = W / 2;
  const fy = top + 58;
  const flame = ctx.createRadialGradient(fx, fy, 0, fx, fy, 26);
  flame.addColorStop(0, "#f3d27a");
  flame.addColorStop(1, "rgba(201, 165, 92, 0)");
  ctx.fillStyle = flame;
  ctx.beginPath();
  ctx.arc(fx, fy, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = C.terracotta;
  ctx.beginPath();
  ctx.moveTo(fx, fy - 18);
  ctx.quadraticCurveTo(fx + 12, fy, fx, fy + 12);
  ctx.quadraticCurveTo(fx - 12, fy, fx, fy - 18);
  ctx.fill();

  ctx.fillStyle = C.terracotta;
  ctx.font = font(500, 28, SANS);
  spaced(ctx, label, W / 2, top + 124, 8, "center");

  ctx.fillStyle = C.goldText;
  const fit = fitWrap(ctx, text, 700, height < 320 ? 40 : 44, 30, SERIF, boxW - 120, 3);
  const lh = fit.size * 1.55;
  const block = (fit.lines.length - 1) * lh;
  const startY = top + 124 + (height - 124) / 2 + fit.size * 0.35 - block / 2;
  ctx.textAlign = "center";
  fit.lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * lh));
  ctx.textAlign = "left";
}

function drawReportFooter(ctx: CanvasRenderingContext2D, qr: HTMLImageElement | null, title: string, sub: string) {
  const L = 80;
  const boxW = W - 160;
  const fy = 1653;
  ctx.fillStyle = C.ink;
  roundRect(ctx, L, fy, boxW, 212, 22);
  ctx.fill();
  ctx.fillStyle = "#efdcaa";
  ctx.font = font(700, 40, SERIF);
  ctx.fillText(title, L + 40, fy + 92);
  ctx.fillStyle = C.sand;
  ctx.font = font(400, 27, SANS);
  ctx.fillText(sub, L + 40, fy + 140);
  drawQr(ctx, qr, L + boxW - 40 - 140, fy + 36, 140);
}

function drawCardD(ctx: CanvasRenderingContext2D, text: string, qr: HTMLImageElement | null, full = false) {
  const blocks = parseReport(text);
  paperBackground(ctx);

  ctx.fillStyle = C.goldText;
  ctx.font = font(700, 28, SERIF);
  spaced(ctx, SITE_NAME, W / 2, 146, 10, "center");
  ctx.font = font(900, 104, SERIF);
  goldText(ctx, "我的命格", W / 2, 286, 104, 16);
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 30, SANS);
  spaced(ctx, "深度報告解讀・專屬命盤分析", W / 2, 346, 4, "center");

  // 命格一句話
  const oneLiner = findBlock(blocks, "一句話")?.body.split(/\n+/)[0] ?? "";
  ctx.fillStyle = C.gold;
  ctx.fillRect(W / 2 - 60, 398, 120, 2);
  ctx.fillStyle = C.ink;
  const fit = fitWrap(ctx, oneLiner, 700, 54, 40, SERIF, W - 220, 2);
  const lh = fit.size * 1.5;
  ctx.textAlign = "center";
  fit.lines.forEach((line, i) => ctx.fillText(line, W / 2, 498 + (fit.lines.length === 1 ? lh / 2 : 0) + i * lh));
  ctx.textAlign = "left";

  const rows = [
    { label: "情", text: findBlock(blocks, "感情")?.hint ?? "" },
    { label: "業", text: findBlock(blocks, "工作方向")?.hint || findBlock(blocks, "事業")?.hint || "" },
    { label: "財", text: findBlock(blocks, "財運")?.hint ?? "" },
    ...(full
      ? [
          { label: "健", text: findBlock(blocks, "健康")?.hint ?? "" },
          { label: "家", text: findBlock(blocks, "家庭")?.hint ?? "" },
        ]
      : []),
  ].filter((r) => r.text);
  if (rows.length > 3) {
    drawSummaryRows(ctx, rows, 650, 104);
    const end = 650 + rows.length * 128;
    drawLampPanel(ctx, "給我的一盞明燈", lampDirection(blocks), end + 18, 1610 - end - 18);
  } else {
    drawSummaryRows(ctx, rows, 680);
    drawLampPanel(ctx, "給我的一盞明燈", lampDirection(blocks), 1196, 400);
  }
  drawReportFooter(ctx, qr, "你的命盤藏著什麼？", "掃碼免費排盤・星語所");
}

function drawCardE(ctx: CanvasRenderingContext2D, text: string, year: number, qr: HTMLImageElement | null, full = false) {
  const blocks = parseReport(text);
  paperBackground(ctx);

  const overview = findBlock(blocks, "總論");
  const gz = overview?.title.match(/[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/)?.[0] ?? "";

  ctx.fillStyle = C.goldText;
  ctx.font = font(700, 28, SERIF);
  spaced(ctx, SITE_NAME, W / 2, 146, 10, "center");
  ctx.fillStyle = C.terracotta;
  ctx.font = font(500, 32, SANS);
  spaced(ctx, `${year}`, W / 2, 222, 14, "center");
  ctx.font = font(900, 130, SERIF);
  goldText(ctx, gz ? `${gz}年` : `${year}`, W / 2, 360, 130, 18);
  ctx.fillStyle = C.inkSoft;
  ctx.font = font(400, 30, SANS);
  spaced(ctx, "我的流年運勢・逐月解析", W / 2, 424, 4, "center");

  ctx.fillStyle = C.gold;
  ctx.fillRect(W / 2 - 60, 470, 120, 2);
  ctx.fillStyle = C.ink;
  const fit = fitWrap(ctx, overview?.hint ?? "", 700, 54, 40, SERIF, W - 220, 2);
  const lh = fit.size * 1.5;
  ctx.textAlign = "center";
  fit.lines.forEach((line, i) => ctx.fillText(line, W / 2, 566 + (fit.lines.length === 1 ? lh / 2 : 0) + i * lh));
  ctx.textAlign = "left";

  const rows = [
    { label: "情", text: findBlock(blocks, "感情")?.hint ?? "" },
    { label: "業", text: findBlock(blocks, "事業")?.hint ?? "" },
    { label: "財", text: findBlock(blocks, "財運")?.hint ?? "" },
    ...(full
      ? [
          { label: "健", text: findBlock(blocks, "健康")?.hint ?? "" },
          { label: "家", text: findBlock(blocks, "家庭")?.hint ?? "" },
        ]
      : []),
  ].filter((r) => r.text);
  if (rows.length > 3) {
    const rowH = rows.length > 4 ? 100 : 112;
    drawSummaryRows(ctx, rows, 690, rowH);
    const end = 690 + rows.length * (rowH + 24);
    drawLampPanel(ctx, "這一年的明燈", lampDirection(blocks), end + 18, 1610 - end - 18);
  } else {
    drawSummaryRows(ctx, rows, 730);
    drawLampPanel(ctx, "這一年的明燈", lampDirection(blocks), 1240, 356);
  }
  drawReportFooter(ctx, qr, `你的 ${year} 會怎麼走？`, "掃碼免費排盤・星語所");
}

/** AI reports shown on the page, so the share modal can offer cards D / E. */
const reports: { deep?: string; liunian?: { text: string; year: number } } = {};
export function rememberReportForShare(kind: "deep" | "liunian", text: string, year?: number) {
  if (kind === "deep") reports.deep = text;
  else reports.liunian = { text, year: year ?? new Date().getFullYear() + 1 };
}
window.addEventListener("starself:report-reset", () => {
  delete reports.deep;
  delete reports.liunian;
});

// ---------- public API ----------

export type ShareCardStyle = "A" | "B" | "C" | "D" | "E";

export async function renderShareCard(
  profile: BirthProfile,
  style: ShareCardStyle,
  council?: CouncilSynthesis,
  full = false,
): Promise<HTMLCanvasElement> {
  await ensureFonts();
  const qr = await loadQr();
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const d = buildCardData(profile);
  if (style === "C" && council) drawCardC(ctx, council, qr);
  else if (style === "D" && reports.deep) drawCardD(ctx, reports.deep, qr, full);
  else if (style === "E" && reports.liunian) drawCardE(ctx, reports.liunian.text, reports.liunian.year, qr, full);
  else if (style === "B") drawCardB(ctx, d);
  else drawCardA(ctx, d, qr);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

/** Full-screen preview with style switcher, share and save. */
export function openShareCardModal(profile: BirthProfile, council?: CouncilSynthesis, start?: ShareCardStyle) {
  const styles: { key: ShareCardStyle; zh: string; en: string }[] = [];
  if (council) styles.push({ key: "C", zh: "命理議會", en: "Council" });
  if (reports.deep) styles.push({ key: "D", zh: "深度報告", en: "Reading" });
  if (reports.liunian) styles.push({ key: "E", zh: "流年運勢", en: "Forecast" });
  styles.push({ key: "A", zh: "金框命盤", en: "Gold Frame" }, { key: "B", zh: "極簡大字", en: "Minimal" });
  let index = Math.max(0, styles.findIndex((x) => x.key === start));
  const cache = new Map<string, { canvas: HTMLCanvasElement; url: string }>();
  let full = false; // 顯示健康與家庭 (off by default: those are private)
  const cacheKey = (key: ShareCardStyle) => (key === "D" || key === "E") && full ? `${key}+` : key;

  const overlay = document.createElement("div");
  overlay.className = "share-modal";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "分享卡");
  overlay.innerHTML = `
    <div class="share-modal__panel">
      <div class="share-modal__head">
        <p class="share-modal__title"><span class="zh">我的分享卡</span><span class="en">My Share Card</span></p>
        <button type="button" class="share-modal__close" data-role="close" aria-label="關閉">✕</button>
      </div>
      <div class="share-modal__tabs" role="tablist">
        ${styles
          .map(
            (s, i) =>
              `<button type="button" role="tab" class="share-modal__tab${i === index ? " is-active" : ""}" data-index="${i}"><span class="zh">${s.zh}</span><span class="en">${s.en}</span></button>`,
          )
          .join("")}
      </div>
      <div class="share-modal__stage" data-role="stage">
        <div class="share-modal__loading" data-role="loading"><span class="zh">製作中…</span><span class="en">Creating…</span></div>
        <img class="share-modal__img" data-role="img" alt="分享卡預覽" />
      </div>
      <label class="share-modal__toggle" data-role="full-wrap" hidden>
        <input type="checkbox" data-role="full" />
        <span class="zh">顯示健康與家庭</span><span class="en">Include health &amp; family</span>
      </label>
      <p class="share-modal__hint"><span class="zh">左右滑動切換風格</span><span class="en">Swipe to switch styles</span></p>
      <div class="share-modal__actions">
        <button type="button" class="btn-primary" data-role="share"><span class="zh">分享到 IG／LINE</span><span class="en">Share</span></button>
        <button type="button" class="share-modal__secondary" data-role="save"><span class="zh">儲存圖片</span><span class="en">Save image</span></button>
      </div>
      <p class="share-modal__note" data-role="note"></p>
    </div>
  `;
  document.body.appendChild(overlay);
  document.body.style.overflow = "hidden";

  const img = overlay.querySelector('[data-role="img"]') as HTMLImageElement;
  const loading = overlay.querySelector('[data-role="loading"]') as HTMLElement;
  const note = overlay.querySelector('[data-role="note"]') as HTMLElement;
  const tabs = [...overlay.querySelectorAll<HTMLButtonElement>(".share-modal__tab")];
  const fullWrap = overlay.querySelector('[data-role="full-wrap"]') as HTMLElement;
  const fullBox = overlay.querySelector('[data-role="full"]') as HTMLInputElement;
  fullBox.addEventListener("change", () => {
    full = fullBox.checked;
    void show(index);
  });

  async function show(i: number) {
    index = (i + styles.length) % styles.length;
    tabs.forEach((t, ti) => t.classList.toggle("is-active", ti === index));
    note.textContent = "";
    const key = styles[index].key;
    fullWrap.hidden = key !== "D" && key !== "E";
    const ck = cacheKey(key);
    if (!cache.has(ck)) {
      loading.style.display = "flex";
      img.style.opacity = "0";
      const canvas = await renderShareCard(profile, key, council, full);
      cache.set(ck, { canvas, url: canvas.toDataURL("image/png") });
    }
    if (cacheKey(styles[index].key) !== ck) return;
    img.src = cache.get(ck)!.url;
    img.style.opacity = "1";
    loading.style.display = "none";
  }

  function close() {
    overlay.remove();
    document.body.style.overflow = "";
    document.removeEventListener("keydown", onKey);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") close();
  }
  document.addEventListener("keydown", onKey);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });
  overlay.querySelector('[data-role="close"]')!.addEventListener("click", close);
  tabs.forEach((t) => t.addEventListener("click", () => void show(Number(t.dataset.index))));

  // swipe left / right on the preview
  const stage = overlay.querySelector('[data-role="stage"]') as HTMLElement;
  let startX = 0;
  stage.addEventListener("touchstart", (e) => (startX = e.touches[0].clientX), { passive: true });
  stage.addEventListener(
    "touchend",
    (e) => {
      const dx = e.changedTouches[0].clientX - startX;
      if (Math.abs(dx) > 40) void show(index + (dx < 0 ? 1 : -1));
    },
    { passive: true },
  );

  const fileName = () => `starself-card-${styles[index].key}.png`;

  overlay.querySelector('[data-role="share"]')!.addEventListener("click", async () => {
    const entry = cache.get(cacheKey(styles[index].key));
    if (!entry) return;
    const blob = await canvasToBlob(entry.canvas);
    if (!blob) return;
    const file = new File([blob], fileName(), { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "我的命理分享卡" });
        return;
      } catch (err) {
        if ((err as DOMException).name === "AbortError") return;
      }
    }
    note.textContent = "這個瀏覽器不支援直接分享，請長按圖片儲存後再分享。";
  });

  overlay.querySelector('[data-role="save"]')!.addEventListener("click", () => {
    const entry = cache.get(cacheKey(styles[index].key));
    if (!entry) return;
    const a = document.createElement("a");
    a.href = entry.url;
    a.download = fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    note.textContent = "如果沒有自動下載，請長按圖片選「儲存影像」。";
  });

  void show(index);
}
