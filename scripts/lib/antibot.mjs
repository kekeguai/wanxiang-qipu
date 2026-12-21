const ANTI_BOT_PATTERNS = [
  /请求参数异常/,
  /系统异常/,
  /请联系站长/,
  /风控/,
  /访问过于频繁/,
  /(?:\bcode\b|错误码|状态码)["']?\s*[:：=]?\s*["']?42000\b(?!\.)/i,
  /rate.?limit/i,
  /too many requests/i,
];

export class AntiBotError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'AntiBotError';
    this.status = details.status ?? null;
  }
}

export function isAntiBotMessage(text) {
  return typeof text === 'string' && ANTI_BOT_PATTERNS.some((pattern) => pattern.test(text));
}

export function assertNoAntiBotResponse({ status = 200, text = '', source = 'response' } = {}) {
  if ([403, 429, 42000].includes(Number(status)) || isAntiBotMessage(text)) {
    throw new AntiBotError(`风控拒绝（${source}，HTTP ${status}）：停止后续请求`, { status: Number(status) });
  }
}

export function assertNonEmptyResult(value, source) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${source} 返回空结果，拒绝继续并生成不完整数据`);
  }
  return value;
}

export function assertCaptureBatchComplete({ caps = [], pending = [] } = {}) {
  if (!Array.isArray(caps) || !Array.isArray(pending)) throw new Error('统计接口 capture 结构无效');
  const networkError = pending.find((request) => request.state === 'network-error');
  if (networkError) throw new Error(`datawxq 请求网络失败，停止抓取，不写快照：${networkError.error || ''}`);
  const bodyError = pending.find((request) => request.state === 'body-read-error');
  if (bodyError) throw new Error(`datawxq 响应正文读取失败，停止抓取，不写快照：${bodyError.error || ''}`);
  if (pending.some((request) => request.state === 'pending')) {
    throw new Error('datawxq 请求尚未完成，停止抓取，不写快照');
  }
  return caps;
}

export function findRejectedCapture(captures) {
  for (const capture of captures) {
    const status = Number(capture?.status || 0);
    const text = typeof capture?.text === 'string' ? capture.text : JSON.stringify(capture?.json ?? '');
    try {
      assertNoAntiBotResponse({ status, text, source: 'datawxq API' });
    } catch (error) {
      if (error instanceof AntiBotError) return error;
      throw error;
    }
    if (!capture?.json || capture.json.success !== true) {
      return new Error(`统计接口返回失败（HTTP ${status || 'unknown'}）`);
    }
  }
  return null;
}
