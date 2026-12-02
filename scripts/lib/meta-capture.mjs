import { assertNoAntiBotResponse, isAntiBotMessage } from './antibot.mjs';

export function validateMetaPage({ bodyText, cards, statuses = [] } = {}, source, { requireCards = false } = {}) {
  for (const response of statuses) {
    if (!['Document', 'XHR', 'Fetch'].includes(response.type)) continue;
    if (response.error) throw new Error(`${source} 页面请求失败（${response.error}），停止后续抓取`);
    assertNoAntiBotResponse({ status: response.status, text: response.text || '', source: `${source} ${response.url || ''}` });
  }
  if (isAntiBotMessage(bodyText || '')) {
    throw new Error(`风控拒绝（${source}）：停止后续页面抓取`);
  }
  if (typeof bodyText !== 'string' || bodyText.trim().length === 0) {
    throw new Error(`${source} 页面内容为空，拒绝继续抓取`);
  }
  if (requireCards && (!Array.isArray(cards) || cards.length === 0)) {
    throw new Error(`${source} 返回空结果，拒绝继续并生成不完整数据`);
  }
}

export function validateLordPage(bodyText, statuses = []) {
  validateMetaPage({ bodyText, statuses }, 'datawxq 棋手榜');
  if (!/场次/.test(bodyText) || bodyText.length < 200) {
    throw new Error('datawxq 棋手榜结构无效，停止抓取');
  }
  return bodyText;
}

export async function captureSequentially(items, capture) {
  const results = [];
  for (const item of items) {
    const page = await capture(item);
    validateMetaPage(page, item.source, { requireCards: item.requireCards });
    results.push(page);
  }
  return results;
}
