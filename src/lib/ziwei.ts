import { astro, util } from "iztro";
import type { BirthInput, ZiweiResult } from "./types";

export function calcZiwei(input: BirthInput): ZiweiResult {
  const dateStr = `${input.year}-${input.month}-${input.day}`;
  const timeIndex = util.timeToIndex(input.hour);
  const genderName = input.gender === "male" ? "男" : "女";

  const astrolabe =
    input.calendarType === "solar"
      ? astro.bySolar(dateStr, timeIndex, genderName, true, "zh-TW")
      : astro.byLunar(dateStr, timeIndex, genderName, input.isLeapMonth, true, "zh-TW");

  const palaces = astrolabe.palaces.map((palace) => ({
    name: palace.name,
    heavenlyStem: palace.heavenlyStem,
    earthlyBranch: palace.earthlyBranch,
    majorStars: palace.majorStars.map((s) => s.name),
    // 輔星與生年四化，給 AI 報告用（例如「文昌化忌」）
    minorStars: (palace.minorStars ?? []).map((s) => s.name),
    mutagens: [...palace.majorStars, ...(palace.minorStars ?? [])]
      .filter((s) => s.mutagen)
      .map((s) => `${s.name}化${s.mutagen}`),
    isSoulPalace: palace.earthlyBranch === astrolabe.earthlyBranchOfSoulPalace,
    isBodyPalace: palace.isBodyPalace,
  }));

  const soulPalace = palaces.find((p) => p.isSoulPalace);

  return {
    soulStar: astrolabe.soul,
    bodyStar: astrolabe.body,
    soulPalace: soulPalace?.name ?? "命宮",
    soulPalaceMajorStars: soulPalace?.majorStars ?? [],
    fiveElementsClass: astrolabe.fiveElementsClass,
    palaces,
  };
}
