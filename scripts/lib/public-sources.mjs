const WHATS_YOUR_COMBINATIONS = 'https://whatsyour.fun/rankings/combinations';
const WHATS_YOUR_LINEUPS = 'https://whatsyour.fun/rankings/lineups';
const WXQ_WIKI_LINEUPS = 'https://wxqwiki.com/lineups';
const WXQ_WIKI_TIER = 'https://wxqwiki.com/tier';
const VOID_ELEMENTS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

function htmlMarkup(html) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
}

function assertCompletePublicDocument(html, targetTag) {
  const markup = htmlMarkup(html);
  if (!/^\s*<!doctype\s+html\b/i.test(markup) ||
      !/<html\b[^>]*>/i.test(markup) || !/<body\b[^>]*>/i.test(markup) ||
      !/<\/body>\s*<\/html>\s*$/i.test(markup)) {
    throw new Error('公开页面 HTML 文档不完整');
  }
  const stack = [];
  let targetOpen = 0;
  let targetClose = 0;
  for (const match of markup.matchAll(/<\/?[a-z][^>]*>/gi)) {
    const token = match[0];
    const tag = token.match(/^<\/?\s*([a-z][\w:-]*)/i)?.[1].toLowerCase();
    if (!tag) continue;
    if (tag === targetTag) {
      if (token.startsWith('</')) targetClose += 1;
      else targetOpen += 1;
    }
    if (token.startsWith('</')) {
      if (stack.pop() !== tag) throw new Error(`公开页面 HTML 容器闭合异常：${tag}`);
    } else if (!VOID_ELEMENTS.has(tag) && !/\/\s*>$/.test(token)) {
      stack.push(tag);
    }
  }
  if (stack.length || targetOpen < 1 || targetOpen !== targetClose) {
    throw new Error(`公开页面 HTML ${targetTag} 容器不完整`);
  }
}

function findContainerEnd(value, start, opening, closing) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < value.length; index += 1) {
    const character = value[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === opening) depth += 1;
    else if (character === closing) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function ssrDeclaredRankingCount(html, segment, windowDays) {
  const segmentKey = segment === '王者1000-4999' ? 'king-1000' :
    segment === '王者5000+' ? 'king-5000' : null;
  if (!segmentKey) throw new Error('whatsYour.fun 缺少可识别的段位 SSR 声明');
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map(([, content]) => content)
    .find((content) => content.includes('sampleShare') && content.includes('windows'));
  if (!script) throw new Error('whatsYour.fun 缺少排行 SSR 声明');
  const envelope = script.match(/^\s*self\.__next_f\.push\((\[[\s\S]*\])\)\s*;?\s*$/);
  if (!envelope) throw new Error('whatsYour.fun 排行 SSR 声明格式发生变化');
  let payload;
  try {
    payload = JSON.parse(envelope[1])[1];
  } catch {
    throw new Error('whatsYour.fun 排行 SSR 声明无法读取');
  }
  if (typeof payload !== 'string') throw new Error('whatsYour.fun 排行 SSR 声明缺少正文');
  const segmentMarker = `"${segmentKey}":{`;
  const segmentStart = payload.indexOf(segmentMarker);
  if (segmentStart < 0) throw new Error('whatsYour.fun 缺少当前段位的 SSR 声明');
  const objectStart = segmentStart + segmentMarker.length - 1;
  const objectEnd = findContainerEnd(payload, objectStart, '{', '}');
  if (objectEnd < 0) throw new Error('whatsYour.fun SSR 段位数据未闭合');
  let segmentWindows;
  try {
    segmentWindows = JSON.parse(payload.slice(objectStart, objectEnd + 1));
  } catch {
    throw new Error('whatsYour.fun SSR 段位数据无法读取');
  }
  const declaredRows = segmentWindows[String(windowDays)];
  if (!Array.isArray(declaredRows) || !declaredRows.length ||
      declaredRows.some((row) => !row || !Number.isFinite(row.sampleShare))) {
    throw new Error('whatsYour.fun 缺少当前窗口的完整 SSR 排行声明');
  }
  return declaredRows.length;
}

function isIsoDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function normalizedPublicUrl(value, baseUrl = value, expectedOrigin = new URL(baseUrl).origin) {
  let base;
  let url;
  try {
    base = new URL(baseUrl);
    url = new URL(value, base);
  } catch {
    throw new Error('公开来源包含无效 URL');
  }
  if (base.protocol !== 'https:' || url.protocol !== 'https:' || url.origin !== base.origin ||
      url.origin !== expectedOrigin ||
      url.username || url.password) {
    throw new Error('公开来源 URL 必须是同源的绝对 HTTPS 地址');
  }
  return url.href;
}

function validatePeriod(meta) {
  if (!isIsoDate(meta.snapshotDate) || !isIsoDate(meta.startDate) || !isIsoDate(meta.endDate) ||
      !meta.segment || meta.endDate > meta.snapshotDate ||
      (Date.parse(meta.endDate) - Date.parse(meta.startDate)) / 86_400_000 + 1 !== meta.windowDays ||
      !Number.isSafeInteger(meta.gameCount) || meta.gameCount < 1) {
    throw new Error('whatsYour.fun 公开元数据的日期、段位或窗口无效');
  }
}

function decodeHtml(value) {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)))
    .replace(/&#x([0-9a-f]+);/gi, (_, number) => String.fromCodePoint(Number.parseInt(number, 16)));
}

function textOf(html) {
  return decodeHtml(htmlMarkup(html)
    .replace(/<br\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function numberFromCommaText(value) {
  const number = Number(value.replace(/,/g, ''));
  if (!Number.isFinite(number)) throw new Error(`公开页面出现无效数字：${value}`);
  return number;
}

function percentage(value, context) {
  const match = textOf(value).match(/^(\d+(?:\.\d+)?)%$/);
  if (!match) throw new Error(`${context} 缺少百分比`);
  const parsed = Number(match[1]);
  if (parsed < 0 || parsed > 100) throw new Error(`${context} 超出百分比范围`);
  return parsed;
}

function selectedButton(html, labels) {
  const selected = [...html.matchAll(/<button\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/button>/gi)]
    .filter(([, classes]) => classes.includes('border-amber-400/50'))
    .map(([, , content]) => textOf(content));
  return labels.find((label) => selected.includes(label)) ?? null;
}

function anchors(html) {
  return [...html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .map(([, href, content]) => ({ href: decodeHtml(href), text: textOf(content) }));
}

function combinationMeta(html, sourceUrl, capturedAt) {
  const body = textOf(html);
  const snapshotDate = body.match(/数据快照\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  const period = body.match(/近\s*(\d+)\s*日[（(]\s*(\d{4}-\d{2}-\d{2})\s*[~～至]\s*(\d{4}-\d{2}-\d{2})\s*[）)]/);
  const gameCount = body.match(/([\d,]+)\s*场对局/)?.[1];
  const sampleCount = body.match(/([\d,]+)\s*份样本/)?.[1];
  const coveragePct = body.match(/覆盖率\s*([\d.]+)\s*%/)?.[1];
  if (!snapshotDate || !period || !gameCount || !sampleCount || !coveragePct || !body.includes('巅峰赛')) {
    throw new Error('whatsYour.fun 组合榜缺少快照、巅峰赛窗口或样本元数据');
  }
  return {
    sourceUrl,
    capturedAt,
    snapshotDate,
    startDate: period[2],
    endDate: period[3],
    windowDays: Number(period[1]),
    mode: '巅峰赛',
    segment: selectedButton(html, ['王者1000-4999', '王者5000+']),
    gameCount: numberFromCommaText(gameCount),
    sampleCount: numberFromCommaText(sampleCount),
    coveragePct: Number(coveragePct),
  };
}

export function parseWhatsYourCombinations(html, { sourceUrl = WHATS_YOUR_COMBINATIONS, capturedAt = new Date().toISOString() } = {}) {
  sourceUrl = normalizedPublicUrl(sourceUrl, sourceUrl, new URL(WHATS_YOUR_COMBINATIONS).origin);
  assertCompletePublicDocument(html, 'table');
  const rawHtml = html;
  html = htmlMarkup(html);
  const meta = combinationMeta(html, sourceUrl, capturedAt);
  validatePeriod(meta);
  if (!Number.isSafeInteger(meta.sampleCount) || meta.sampleCount < 1 ||
      !Number.isFinite(meta.coveragePct) || meta.coveragePct < 0 || meta.coveragePct > 100) {
    throw new Error('whatsYour.fun 样本数或覆盖率无效');
  }
  const rows = [];
  for (const [, rowHtml] of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...rowHtml.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(([, cell]) => cell);
    if (!cells.length) continue;
    if (cells.length !== 7) throw new Error('whatsYour.fun 组合榜列数发生变化');
    const rankText = textOf(cells[0]);
    const rank = Number(rankText);
    const rowAnchors = anchors(cells[1]);
    const lord = rowAnchors.find((anchor) => anchor.href.startsWith('/rankings/lords/'))?.text;
    const lineup = rowAnchors.find((anchor) => anchor.href.startsWith('/rankings/lineups/'))?.text;
    const faction = textOf(cells[2]);
    if (!Number.isInteger(rank) || !lord || !lineup || !faction) throw new Error('whatsYour.fun 组合榜包含不完整数据行');
    rows.push({
      rank,
      lord,
      lineup,
      faction,
      sharePct: percentage(cells[3], '组合份额'),
      firstPct: percentage(cells[4], '组合登顶率'),
      top3Pct: percentage(cells[5], '组合前三率'),
      avg: Number(textOf(cells[6])),
    });
  }
  const declaredCount = ssrDeclaredRankingCount(rawHtml, meta.segment, meta.windowDays);
  if (rows.length !== declaredCount) {
    throw new Error(`whatsYour.fun 组合榜可见行数 ${rows.length} 与 SSR 声明 ${declaredCount} 不一致`);
  }
  if (!rows.length || rows.some((row) => !Number.isFinite(row.avg) || row.avg < 1 || row.avg > 6)) {
    throw new Error('whatsYour.fun 组合榜没有完整可解析的公开数据行');
  }
  if (rows.some((row, index) => row.rank !== index + 1)) throw new Error('whatsYour.fun 组合榜排名不连续');
  meta.combinationCount = rows.length;
  return { meta, combinations: rows };
}

function dtValue(html, label) {
  const terms = [...html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/gi)];
  const match = terms.find(([, term]) => textOf(term) === label);
  if (!match) throw new Error(`whatsYour.fun 阵容榜缺少${label}`);
  return percentage(match[2], `阵容${label}`);
}

export function parseWhatsYourLineups(html, { sourceUrl = WHATS_YOUR_LINEUPS, capturedAt = new Date().toISOString() } = {}) {
  sourceUrl = normalizedPublicUrl(sourceUrl, sourceUrl, new URL(WHATS_YOUR_LINEUPS).origin);
  assertCompletePublicDocument(html, 'section');
  const rawHtml = html;
  html = htmlMarkup(html);
  const body = textOf(html);
  const snapshotDate = body.match(/数据快照\s*(\d{4}-\d{2}-\d{2})/)?.[1];
  const period = body.match(/近\s*(\d+)\s*日[（(]\s*(\d{4}-\d{2}-\d{2})\s*[~～至]\s*(\d{4}-\d{2}-\d{2})\s*[）)]/);
  const gameCount = body.match(/([\d,]+)\s*场对局/)?.[1];
  if (!snapshotDate || !period || !gameCount || !body.includes('巅峰赛')) {
    throw new Error('whatsYour.fun 阵容榜缺少快照、巅峰赛窗口或场次元数据');
  }
  const meta = {
    sourceUrl,
    capturedAt,
    snapshotDate,
    startDate: period[2],
    endDate: period[3],
    windowDays: Number(period[1]),
    mode: '巅峰赛',
    segment: selectedButton(html, ['王者1000-4999', '王者5000+']),
    gameCount: numberFromCommaText(gameCount),
  };
  validatePeriod(meta);
  const rows = [];
  const sectionRegex = /<section\b(?=[^>]*class="[^"]*bg-card p-4[^"]*")[^>]*>([\s\S]*?)<\/section>/gi;
  for (const [, section] of html.matchAll(sectionRegex)) {
    const lineupLink = anchors(section).find((anchor) => anchor.href.startsWith('/rankings/lineups/'));
    if (!lineupLink) throw new Error('whatsYour.fun 阵容卡缺少公开详情链接');
    const rankText = section.match(/<header\b[\s\S]*?<span\b[^>]*>(\d+)<\/span>/i)?.[1];
    const rank = Number(rankText);
    const familyText = section.match(/href="\/rankings\/lineups\/[^"]+"[^>]*>[\s\S]*?<\/a>\s*<span\b[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    if (!Number.isInteger(rank) || !familyText) throw new Error('whatsYour.fun 阵容榜缺少排名或流派');
    const detailUrl = section.match(/<a\b[^>]*href="(\/lineups\/[^"]+)"/i)?.[1];
    const heroes = [...section.matchAll(/<a\b(?=[^>]*href="\/cards\/)[^>]*title="([^"]+)"[^>]*>/gi)]
      .map(([, name]) => decodeHtml(name).replace(/\s*\(觉醒\)$/, ''));
    rows.push({
      rank,
      name: lineupLink.text,
      faction: textOf(familyText),
      heroes: [...new Set(heroes)],
      sharePct: dtValue(section, '登场份额'),
      firstPct: dtValue(section, '登顶率'),
      top3Pct: dtValue(section, '前三率'),
      url: normalizedPublicUrl(detailUrl ?? lineupLink.href, sourceUrl),
    });
  }
  const declaredCount = ssrDeclaredRankingCount(rawHtml, meta.segment, meta.windowDays);
  if (rows.length !== declaredCount) {
    throw new Error(`whatsYour.fun 阵容榜可见行数 ${rows.length} 与 SSR 声明 ${declaredCount} 不一致`);
  }
  if (!rows.length) throw new Error('whatsYour.fun 阵容榜没有完整可解析的公开数据行');
  if (rows.some((row, index) => row.rank !== index + 1)) throw new Error('whatsYour.fun 阵容榜排名不连续');
  meta.lineupCount = rows.length;
  return { meta, lineups: rows };
}

function parseUses(value) {
  const match = value.match(/使用\s*([\d,.]+)\s*(w|万)/i);
  if (!match) return null;
  return Math.round(Number(match[1].replace(/,/g, '')) * 10000);
}

export function parseWxqWikiLineups(html, { sourceUrl = WXQ_WIKI_LINEUPS, tierUrl = WXQ_WIKI_TIER, capturedAt = new Date().toISOString(), tierHtml = '' } = {}) {
  sourceUrl = normalizedPublicUrl(sourceUrl, sourceUrl, new URL(WXQ_WIKI_LINEUPS).origin);
  tierUrl = normalizedPublicUrl(tierUrl, tierUrl, new URL(WXQ_WIKI_TIER).origin);
  html = htmlMarkup(html);
  const countText = html.match(/<span\b[^>]*class="count"[^>]*>(\d+)<\/span>/i)?.[1];
  if (!countText) throw new Error('wxqwiki.com 阵容库缺少公开总数');
  const rows = [];
  const cardRegex = /<a\b(?=[^>]*class="[^"]*\blineup-card\b[^"]*")([^>]*)>([\s\S]*?)<\/a>/gi;
  for (const [, attributes, cardHtml] of html.matchAll(cardRegex)) {
    const href = attributes.match(/\bhref="([^"]+)"/i)?.[1];
    const key = attributes.match(/\bdata-key="([^"]+)"/i)?.[1];
    const nameHtml = cardHtml.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1];
    const metaHtml = cardHtml.match(/<div\b[^>]*class="meta"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
    if (!href || !key || !nameHtml || !metaHtml) throw new Error('wxqwiki.com 阵容卡缺少名称、键或公开元数据');
    const metaItems = [...metaHtml.matchAll(/<span\b[^>]*>([\s\S]*?)<\/span>/gi)].map(([, item]) => textOf(item));
    const lordItem = metaItems.find((item) => item.startsWith('棋手：')) ?? '';
    const uses = parseUses(metaItems.find((item) => item.startsWith('使用 ')) ?? '');
    const scoreText = metaItems.find((item) => item.startsWith('评分 '));
    const likesText = metaItems.find((item) => item.startsWith('赞 '));
    if (uses === null || !lordItem) throw new Error(`wxqwiki.com 阵容 ${key} 缺少使用量或适配棋手`);
    const heroes = [...cardHtml.matchAll(/<img\b[^>]*title="([^"]+)"[^>]*>/gi)]
      .map(([, hero]) => decodeHtml(hero).replace(/\s*\(觉醒\)$/, '').trim())
      .filter(Boolean);
    const tagHeroes = [...cardHtml.matchAll(/<span\b[^>]*class="tag"[^>]*>([\s\S]*?)<\/span>/gi)]
      .map(([, hero]) => textOf(hero))
      .filter(Boolean);
    const name = textOf(nameHtml.replace(/<span\b[^>]*>[\s\S]*?<\/span>/gi, '')).trim();
    const lords = lordItem.replace(/^棋手：/, '').split(/\s*\/\s*/).filter(Boolean);
    const lineupHeroes = [...new Set([...heroes, ...tagHeroes])];
    const scoreMatch = scoreText?.match(/评分\s*([\d.]+)/);
    const likesMatch = likesText?.match(/赞\s*([\d,]+)/);
    if ((scoreText && !scoreMatch) || (likesText && !likesMatch)) throw new Error(`wxqwiki.com 阵容 ${key} 的评分字段无效`);
    if (!name || !lords.length || !lineupHeroes.length) throw new Error(`wxqwiki.com 阵容 ${key} 缺少名称、适配棋手或阵容成员`);
    if (!Number.isSafeInteger(uses) || uses < 0 ||
        (scoreMatch && (Number(scoreMatch[1]) < 0 || Number(scoreMatch[1]) > 10))) {
      throw new Error(`wxqwiki.com 阵容 ${key} 的使用量或评分范围无效`);
    }
    rows.push({
      key,
      name,
      lords,
      heroes: lineupHeroes,
      uses,
      score: scoreMatch ? Number(scoreMatch[1]) : null,
      likes: likesMatch ? Number(likesMatch[1].replace(/,/g, '')) : null,
      tags: metaItems.filter((item) => !/^(?:棋手：|使用\s|评分\s|赞\s)/.test(item)),
      url: normalizedPublicUrl(href, sourceUrl),
    });
  }
  const visibleLineupLinkCount = [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"[^>]*>/gi)]
    .filter(([, href]) => {
      const url = new URL(href, sourceUrl);
      return url.origin === new URL(sourceUrl).origin && /^\/lineup\/[^/]+\/?$/.test(url.pathname);
    }).length;
  if (visibleLineupLinkCount !== rows.length) {
    throw new Error(`wxqwiki.com 可见阵容详情链接 ${visibleLineupLinkCount} 条与成功解析的卡片 ${rows.length} 条不一致`);
  }
  if (rows.length < Math.min(50, Number(countText))) {
    throw new Error('wxqwiki.com 阵容卡未达到可见总量对应的前 50 条完整性要求');
  }
  if (!rows.length) throw new Error('wxqwiki.com 阵容库没有完整可解析的公开阵容卡');
  if (new Set(rows.map((row) => row.key)).size !== rows.length ||
      rows.some((row, index) => index > 0 && row.uses > rows[index - 1].uses)) {
    throw new Error('wxqwiki.com 阵容卡重复或使用量顺序异常');
  }
  const selectedRows = rows.slice(0, 50);

  if (!tierHtml) throw new Error('wxqwiki.com 缺少公开强度榜日期和数量页面');
  const tierBody = textOf(tierHtml);
  const titleDate = tierHtml.match(/阵容强度榜[（(](\d{4}-\d{2}-\d{2})[）)]/)?.[1] ?? null;
  const visibleDate = tierBody.match(/阵容强度榜\s*[·・]\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  const tierCounts = tierBody.match(/当前仍在官方营地[^。]*?(\d+)\s*套阵容/);
  const ratedCounts = tierBody.match(/(\d+)\s*套有评分[^。]*?(\d+)\s*套/);
  const formattedVisibleDate = visibleDate
    ? `${visibleDate[1]}-${String(visibleDate[2]).padStart(2, '0')}-${String(visibleDate[3]).padStart(2, '0')}`
    : null;
  if (!titleDate || !formattedVisibleDate || !tierCounts || !ratedCounts ||
      !isIsoDate(titleDate) || !isIsoDate(formattedVisibleDate) ||
      Number(tierCounts[1]) !== Number(ratedCounts[1]) + Number(ratedCounts[2])) {
    throw new Error('wxqwiki.com 强度榜日期或在榜计数不完整');
  }
  return {
    meta: {
      sourceUrl,
      tierSourceUrl: tierUrl,
      capturedAt,
      snapshotDate: titleDate,
      visibleDate: formattedVisibleDate,
      lineupCount: numberFromCommaText(countText),
      listedLineupCount: tierCounts ? Number(tierCounts[1]) : null,
      ratedLineupCount: ratedCounts ? Number(ratedCounts[1]) : null,
      unratedLineupCount: ratedCounts ? Number(ratedCounts[2]) : null,
      renderedLineupCount: rows.length,
      collectedLineupCount: selectedRows.length,
      collectionScope: '公开阵容库页面按使用量展示的前 50 张卡片',
    },
    lineups: selectedRows,
  };
}

export function comparablePublicSnapshot(value) {
  if (Array.isArray(value)) return value.map(comparablePublicSnapshot);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).filter((key) => key !== 'capturedAt').sort()
      .map((key) => [key, comparablePublicSnapshot(value[key])]));
  }
  return value;
}

export const PUBLIC_SOURCE_URLS = Object.freeze({
  whatsYourCombinations: WHATS_YOUR_COMBINATIONS,
  whatsYourLineups: WHATS_YOUR_LINEUPS,
  wxqWikiLineups: WXQ_WIKI_LINEUPS,
  wxqWikiTier: WXQ_WIKI_TIER,
});

const DEFAULT_FETCH_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAYS = [2000, 5000];

export async function fetchPublicHtml(
  url,
  {
    fetchImpl = fetch,
    timeoutMs = 60_000,
    attempts = DEFAULT_FETCH_ATTEMPTS,
    retryDelays = DEFAULT_RETRY_DELAYS,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {},
) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) {
      if (attempt < attempts) {
        const delay = retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? 0;
        if (delay > 0) await sleep(delay);
        continue;
      }
      throw new Error(`公开页面请求失败：${url}（${error.message}）`);
    }
    if (!response.ok) throw new Error(`公开页面请求失败：${response.status} ${url}`);
    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('text/html')) {
      throw new Error(`公开页面不是 HTML：${contentType} ${url}`);
    }
    try {
      return await response.text();
    } catch (error) {
      if (attempt < attempts) {
        const delay = retryDelays[Math.min(attempt - 1, retryDelays.length - 1)] ?? 0;
        if (delay > 0) await sleep(delay);
        continue;
      }
      throw new Error(`公开页面读取失败：${url}（${error.message}）`);
    }
  }
  throw new Error(`公开页面请求失败：${url}`);
}
