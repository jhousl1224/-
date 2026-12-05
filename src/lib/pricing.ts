/** Prices shown on the site. The worker (worker/src/index.ts) decides what is actually charged — keep both in step. */
export const PRICE = {
  deep: 199,
  liunian: 199,
  council: 199,
  premium: 299, // 上市優惠 until 2027/1/31
  premiumRegular: 399,
  separateTotal: 597, // deep + liunian + council
};

/** 流年 sold from October on is for the coming year; before that, for the current year (same rule as the worker). */
export function liunianYear(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600_000);
  return t.getUTCMonth() + 1 >= 10 ? t.getUTCFullYear() + 1 : t.getUTCFullYear();
}
