import type { PurchaseChannelName } from "./inventory-types";

/**
 * M12 "e-commerce import": parses text the user pasted from a shopping app
 * (a share message or a link). Purely local: nothing is fetched, because
 * there is no legal personal API for these platforms. The result only fills
 * the purchase form; the user checks it.
 */
export type ShopLinkResult = {
  channel: PurchaseChannelName | null;
  productUrl: string | null;
  shareCode: string | null;
  title: string | null;
  itemId: string | null;
  warnings: string[];
};

const HOSTS: Array<[RegExp, PurchaseChannelName]> = [
  [/(^|\.)tmall\.(com|hk)$/, "TMALL"],
  [/(^|\.)(goofish\.com|2\.taobao\.com|idle\.taobao\.com)$/, "XIANYU"],
  [/(^|\.)(taobao\.com|tb\.cn)$/, "TAOBAO"],
  [/(^|\.)(jd\.com|jd\.hk|3\.cn)$/, "JD"],
  [/(^|\.)(yangkeduo\.com|pinduoduo\.com)$/, "PINDUODUO"],
  [/(^|\.)1688\.com$/, "ALIBABA_1688"],
];

/** Query parameters that identify the item; everything else is tracking. */
const KEEP_PARAMS: Record<string, string[]> = {
  TAOBAO: ["id"],
  TMALL: ["id", "skuId"],
  XIANYU: ["id", "itemId"],
  JD: [],
  PINDUODUO: ["goods_id"],
  ALIBABA_1688: [],
};

const URL_PATTERN = /https?:\/\/[^\s"'<>，。！？【】「」（）()]+/i;

function channelOfHost(host: string): PurchaseChannelName | null {
  const lower = host.toLowerCase();
  for (const [pattern, channel] of HOSTS) {
    if (pattern.test(lower)) return channel;
  }
  return null;
}

function itemIdOf(url: URL, channel: PurchaseChannelName): string | null {
  if (channel === "JD") {
    return url.pathname.match(/\/(\d{5,20})\.html$/)?.[1] ?? null;
  }
  if (channel === "ALIBABA_1688") {
    return url.pathname.match(/\/offer\/(\d{5,20})\.html$/)?.[1] ?? null;
  }
  const param =
    url.searchParams.get("id") ??
    url.searchParams.get("itemId") ??
    url.searchParams.get("goods_id");
  return param && /^\d{5,20}$/.test(param) ? param : null;
}

function cleanUrl(url: URL, channel: PurchaseChannelName | null): string {
  const clean = new URL(`${url.protocol}//${url.host}${url.pathname}`);
  for (const name of channel ? (KEEP_PARAMS[channel] ?? []) : []) {
    const value = url.searchParams.get(name);
    if (value) clean.searchParams.set(name, value);
  }
  return clean.toString();
}

function titleOf(text: string): string | null {
  const bracketed =
    text.match(/「([^」]{2,120})」/)?.[1] ??
    text.match(/【(?!淘宝|天猫|京东|闲鱼|拼多多|1688)([^】]{2,120})】/)?.[1];
  if (bracketed) return bracketed.trim();
  return null;
}

export function parseShopShare(raw: string): ShopLinkResult {
  const text = raw.slice(0, 2000);
  const warnings: string[] = [];
  const result: ShopLinkResult = {
    channel: null,
    productUrl: null,
    shareCode: null,
    title: titleOf(text),
    itemId: null,
    warnings,
  };

  const match = text.match(URL_PATTERN);
  if (match) {
    try {
      const url = new URL(match[0]);
      if (url.username || url.password) throw new Error("credentials");
      result.channel = channelOfHost(url.hostname);
      result.productUrl = cleanUrl(url, result.channel);
      if (result.channel) result.itemId = itemIdOf(url, result.channel);
      if (!result.channel) warnings.push("没认出是哪个平台，请手动选择渠道");
      if (/^(m\.tb\.cn|3\.cn|e\.tb\.cn)$/i.test(url.hostname)) {
        warnings.push("这是短链接，系统不会打开它；商品编号需要手动核对");
      }
    } catch {
      warnings.push("链接格式不正确");
    }
  }

  // Taobao-style passwords such as ￥AbC123xyz￥ or (AbC123xyz).
  const code = text.match(/[￥$¥€]([A-Za-z0-9]{8,16})[￥$¥€]/)?.[1];
  if (code) result.shareCode = code;

  if (!result.channel) {
    if (/淘宝|手淘/.test(text)) result.channel = "TAOBAO";
    else if (/天猫/.test(text)) result.channel = "TMALL";
    else if (/京东/.test(text)) result.channel = "JD";
    else if (/闲鱼/.test(text)) result.channel = "XIANYU";
    else if (/拼多多/.test(text)) result.channel = "PINDUODUO";
    else if (/1688|阿里巴巴/.test(text)) result.channel = "ALIBABA_1688";
  }

  if (!result.productUrl && !result.shareCode) {
    warnings.push("没有找到链接或口令；可以手动填写，或在“AI 草稿”里识别截图");
  }
  return result;
}
