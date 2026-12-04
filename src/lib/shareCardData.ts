// Copy for the shareable story cards (分享卡). Short lines only — they are drawn large on a 1080×1920 canvas.

export const STAR_LINES: Record<string, string> = {
  紫微: "天生主角，自帶氣場",
  天機: "腦筋靈活，點子不斷",
  太陽: "熱心發光，照亮別人",
  武曲: "果斷務實，執行力強",
  天同: "隨和樂觀，福氣自來",
  廉貞: "外冷內熱，愛恨分明",
  天府: "穩重大器，懂得守成",
  太陰: "細膩溫柔，心思縝密",
  貪狼: "多才多藝，魅力十足",
  巨門: "口才犀利，追根究柢",
  天相: "公正可靠，貴人緣好",
  天梁: "成熟穩重，愛照顧人",
  七殺: "敢衝敢闖，獨當一面",
  破軍: "勇於破舊，開創新局",
};

export const NO_STAR_LINE = "靈活多變，適應力強";
export const NO_STAR_TAGLINE = "借星而行，越走越亮";

export interface DayMasterCopy {
  /** e.g. 大地之人 */
  name: string;
  /** imagery used in the season line: 生於寒冬的「厚土」 */
  image: string;
  /** one short line for the 八字 tile on card A */
  tileLine: string;
  keywords: [string, string, string];
  poem: [string, string, string];
}

export const DAY_MASTER_COPY: Record<string, DayMasterCopy> = {
  甲: {
    name: "大樹之人",
    image: "大樹",
    tileLine: "正直向上，有擔當",
    keywords: ["正直", "有擔當", "向上生長"],
    poem: ["像一棵樹，往上長，", "風再大，根也不動。", "你的直，是你的底氣。"],
  },
  乙: {
    name: "花藤之人",
    image: "藤花",
    tileLine: "柔中帶韌，懂變通",
    keywords: ["溫柔", "有韌性", "懂變通"],
    poem: ["看起來柔軟，", "其實比誰都韌。", "繞個彎，你總會開花。"],
  },
  丙: {
    name: "太陽之人",
    image: "烈日",
    tileLine: "熱情大方，光芒外放",
    keywords: ["熱情", "大方", "有感染力"],
    poem: ["你一出現，", "整個空間都亮了。", "記得也照照自己。"],
  },
  丁: {
    name: "燭光之人",
    image: "燭火",
    tileLine: "溫暖細膩，照亮身邊",
    keywords: ["細膩", "溫暖", "有洞察力"],
    poem: ["不是最大的火，", "卻是夜裡最暖的光。", "你懂得照亮別人。"],
  },
  戊: {
    name: "大地之人",
    image: "厚土",
    tileLine: "穩重可靠，扛得住事",
    keywords: ["扛得住", "說到做到", "讓人安心"],
    poem: ["穩得住，扛得起，", "說話直，心很軟。", "不是慢，是在打地基。"],
  },
  己: {
    name: "田園之人",
    image: "沃土",
    tileLine: "包容細心，默默付出",
    keywords: ["包容", "細心", "會照顧人"],
    poem: ["你像一片田，", "誰來都能被好好接住。", "也別忘了替自己施肥。"],
  },
  庚: {
    name: "刀劍之人",
    image: "精鋼",
    tileLine: "果斷俐落，講義氣",
    keywords: ["果斷", "講義氣", "行動派"],
    poem: ["說一不二，", "該出手時絕不猶豫。", "你的硬，是為了保護人。"],
  },
  辛: {
    name: "珠玉之人",
    image: "珠玉",
    tileLine: "精緻有品味，重細節",
    keywords: ["有品味", "重細節", "自尊心強"],
    poem: ["你是被時間磨亮的玉，", "越細看越有光。", "值得被好好珍惜。"],
  },
  壬: {
    name: "江河之人",
    image: "江河",
    tileLine: "聰明大氣，格局開闊",
    keywords: ["聰明", "大氣", "愛自由"],
    poem: ["像一條大河，", "走得遠，裝得多。", "你的心，比海還寬。"],
  },
  癸: {
    name: "雨露之人",
    image: "雨露",
    tileLine: "敏銳溫柔，直覺很準",
    keywords: ["敏銳", "溫柔", "直覺準"],
    poem: ["安靜的雨，", "滋養了身邊每個人。", "你的溫柔很有力量。"],
  },
};

export const ZODIAC_LINES: Record<string, string> = {
  鼠: "機靈敏捷，反應快",
  牛: "踏實勤懇，靠得住",
  虎: "勇敢果決，有魄力",
  兔: "溫和細膩，人緣好",
  龍: "自信大器，有企圖心",
  蛇: "冷靜睿智，看得透",
  馬: "熱情奔放，愛自由",
  羊: "溫和細膩，重視情分",
  猴: "聰明幽默，點子多",
  雞: "認真細心，追求完美",
  狗: "忠誠正直，重承諾",
  豬: "真誠樂天，福氣好",
};

export const SIGN_LINES: Record<string, string> = {
  牡羊座: "衝勁十足，敢當第一",
  金牛座: "穩定踏實，懂得享受",
  雙子座: "聰明好奇，反應超快",
  巨蟹座: "顧家念舊，溫柔體貼",
  獅子座: "自信大方，天生舞台",
  處女座: "細心務實，追求完美",
  天秤座: "優雅公正，人緣很好",
  天蠍座: "深情專注，洞察力強",
  射手座: "樂觀自由，熱愛冒險",
  摩羯座: "務實耐久，越老越強",
  水瓶座: "獨立創新，想法特別",
  雙魚座: "浪漫敏感，同理心強",
};

export const STEM_WUXING: Record<string, string> = {
  甲: "木",
  乙: "木",
  丙: "火",
  丁: "火",
  戊: "土",
  己: "土",
  庚: "金",
  辛: "金",
  壬: "水",
  癸: "水",
};

/** Season of birth from the month pillar's earthly branch. */
export function seasonOf(monthBranch: string): string {
  if ("寅卯辰".includes(monthBranch)) return "春天";
  if ("巳午未".includes(monthBranch)) return "盛夏";
  if ("申酉戌".includes(monthBranch)) return "秋天";
  return "寒冬";
}
