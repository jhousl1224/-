# 星語所 StarSelf — 設計規範（暖金大地）

整個網站與分享卡都照這份規範。改樣式前先讀這份，不要自己發明新顏色。

- 設計稿畫布（只有擁有者能開）：https://claude.ai/artifact/GuGv2vmANW8xUyLTHVwnFU （「暖金大地版」分頁）
- 設計稿原始檔：`design-reference/`（Palette、Home、Result、CardA、CardB、CardC）。數值以這些檔案為準。

## 風格

金白為主、大地色點綴：溫暖、安心、有質感。淺色底，不再使用深藍夜空。

## 色彩（`src/styles/base.css` 的 CSS 變數）

| 變數 | 色碼 | 名稱 | 用途 |
|---|---|---|---|
| `--bg` | #FBF8F2 | 象牙白 | 頁面底色 |
| `--surface` | #FFFDF9 | 暖白 | 卡片、輸入框 |
| `--sand` | #F2E8D8 | 沙米 | 次要區塊、切換列 |
| `--line` | #D9C7A7 | 駝沙 | 框線 |
| `--gold` | #C9A55C | 香檳金 | 只用在裝飾線、大標題，**不可用於小字** |
| `--gold-text` | #8A6A2E | 古銅金 | 一般金色文字、次要按鈕 |
| `--terracotta` | #A8653F | 赭陶 | 主要按鈕、重點 |
| `--olive` | #7C7650 | 橄欖苔 | 標籤、輔色 |
| `--ink` | #3B2A1E | 深可可 | 主文字 |
| `--ink-soft` | #6E5A47 | 胡桃 | 次要文字 |
| `--on-accent` | #FFFDF9 | — | 赭陶／橄欖／古銅底上的字 |

金屬金字（只用在大標題）：`var(--gold-metal)` 搭配 `background-clip: text`，加 `drop-shadow(0 1px 0 rgba(90,60,20,.3))`。

## 字體

- 標題：Noto Serif TC（700／900）
- 內文：Noto Sans TC（400／500／700），行高 1.6～1.7

## 元件

- 主要按鈕 `.btn-primary`：赭陶底、暖白字、全圓角、高度 ≥ 48px
- 次要按鈕：暖白底、1px 古銅金框、古銅金字
- 卡片：暖白底、1px 駝沙框、圓角 16～20px、陰影 `0 8px 24px rgba(120,90,50,.08)`
- 星空背景：淺色底上改為稀疏、極淡的金色光點（透明度 ≤ 0.25）

## 分享卡（`src/components/shareCard.ts`）

- 1080×1920，用 Canvas 2D 繪製；畫之前先 `document.fonts.load` 所有字重。
- A 金框命盤、B 極簡大字；C 命理議會等付費議會功能上線後再做（設計稿見 `design-reference/CardC.html`）。
- 文案在 `src/lib/shareCardData.ts`。卡片上不得出現出生日期、時間、地點。
- QR Code 圖檔：`public/share-qr.png`，內容固定為 https://jhousl1224.github.io/-/ 。網址改了要重新產生。

## 安全

本專案是公開的。API 金鑰、綠界 HashKey／HashIV 等機密**絕對不能**寫進程式碼，要放在後端（例如 Cloudflare Workers）的環境變數。

## 後端與收款（`worker/`）

- Cloudflare Worker `starself-api`：綠界建立訂單與付款驗證、命理議會（三位 AI 命理師＋互評＋主席整合）。
- 價格只在 `worker/src/index.ts` 的 `PRODUCTS` 決定（前端顯示的價格要同步改）。
- 部署由 `.github/workflows/deploy-pages.yml` 自動完成；沒設定 `CLOUDFLARE_API_TOKEN` 時會跳過後端，網站維持免費預覽模式。
- GitHub → Settings → Secrets and variables → Actions：
  - Secrets：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`ANTHROPIC_API_KEY`；正式收款再加 `ECPAY_MERCHANT_ID`、`ECPAY_HASH_KEY`、`ECPAY_HASH_IV`
  - Variables：`ECPAY_MODE` = `production`（不設定就是綠界測試環境）
- 綠界測試卡號：4311-9522-2222-2222，安全碼 222，有效期限填未來日期。

## 聯絡資訊與購買須知（`src/components/footer.ts`）

- 綠界審核要求銷售頁顯示「與綠界賣家資料相同」的 email：目前為 starself1224@gmail.com。綠界登記的 email 若改了，這裡要同步改。
- 頁尾含商品價格、付款方式、退款說明、隱私、內容聲明；價格改動時要和 `worker/src/index.ts` 的 `PRODUCTS` 一起改。

## 定價（2026-12 起）

| 項目 | 價格 | product key |
|---|---|---|
| 尊榮全解鎖（議會＋深度報告解讀＋兩年流年） | NT$299 上市優惠 → **2027/2/1 起 NT$399** | `premium` |
| 命理議會解盤 | NT$199 | `council` |
| 深度報告解讀 | NT$149 | `base` |
| 今年／明年流年 | 各 NT$69 | `thisyear` / `nextyear` |

- 舊的「全部解鎖 NT$249」（`all`）已下架，後端保留只為了相容舊訂單。
- 網頁上已公告上市優惠至 2027/1/31，之後要真的改成 NT$399：改 `worker/src/index.ts` 的 `PRODUCTS.premium`、`src/components/council.ts` 的 `PREMIUM_PRICE`、`hero.ts`、`result.ts`、`footer.ts` 的文字。
