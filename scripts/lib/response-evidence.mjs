import fs from 'node:fs';
import path from 'node:path';

const QUERY_FIELDS = [
  'version', 'gameType', 'time', 'groupingMode', 'operator', 'advancedMode',
  'filters', 'exclusions', 'page', 'pageSize', 'minimumCount', 'sortBy', 'lineupKey',
];
const CAPTURE_FIELDS = [
  'id', 'epoch', 'requestedAt', 'at', 'status', 'statusText', 'contentType',
  'text', 'state', 'stage', 'parseError', 'error',
];
const SENSITIVE_QUERY_FIELDS = new Set([
  'auth', 'authorization', 'cookie', 'cookies', 'did', 'headers', 'nonce',
  'secret', 'signature', 'token', 'access_token', 'accesstoken',
  'timestamp', 'deviceid', 'device_id',
]);

function sanitizeQueryValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeQueryValue);
  if (value === null || typeof value !== 'object') return value;
  const safe = Object.create(null);
  for (const [key, nestedValue] of Object.entries(value)) {
    if (!SENSITIVE_QUERY_FIELDS.has(key.toLowerCase())) safe[key] = sanitizeQueryValue(nestedValue);
  }
  return safe;
}

export function createResponseEvidenceWriter(filePath, metadata = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  function writeRecord(record, flags) {
    const fd = fs.openSync(filePath, flags);
    try {
      fs.writeFileSync(fd, `${JSON.stringify(record)}\n`, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  const session = {
    type: 'session',
    startedAt: typeof metadata.startedAt === 'string' ? metadata.startedAt : new Date().toISOString(),
    desiredGameType: typeof metadata.desiredGameType === 'string' ? metadata.desiredGameType : '2',
    gap: Number.isFinite(metadata.gap) ? metadata.gap : 30000,
  };
  if (typeof metadata.sessionId === 'string' || typeof metadata.sessionId === 'number') {
    session.sessionId = metadata.sessionId;
  }
  writeRecord(session, 'wx');

  return function writeResponseEvidence(capture) {
    const record = { type: 'response' };
    for (const field of CAPTURE_FIELDS) {
      const value = capture[field];
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) record[field] = value;
    }
    if (!record.at) record.at = new Date().toISOString();
    if (typeof capture.url === 'string') {
      try {
        const url = new URL(capture.url);
        record.url = `${url.origin}${url.pathname}`;
      } catch {
        record.url = capture.url.split(/[?#]/, 1)[0];
      }
    }

    if (typeof capture.body === 'string') {
      let query;
      try { query = JSON.parse(capture.body); } catch { /* 原始请求体不写入诊断文件。 */ }
      if (query && typeof query === 'object' && !Array.isArray(query)) {
        record.query = {};
        for (const field of QUERY_FIELDS) {
          if (Object.hasOwn(query, field)) record.query[field] = sanitizeQueryValue(query[field]);
        }
      }
    }

    let json = capture.json;
    if (typeof capture.text === 'string') {
      try { json = JSON.parse(capture.text); } catch { json = null; }
    }
    for (const field of ['code', 'success', 'message']) {
      const value = field === 'message' ? json?.message ?? json?.msg : json?.[field];
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) record[field] = value;
    }

    // 追加模式沿用已有文件，文件丢失或被替换为目录时立即抛错。
    writeRecord(record, fs.constants.O_WRONLY | fs.constants.O_APPEND);
  };
}

export async function drainPendingResponses(readPending, {
  timeoutMs = 10000, intervalMs = 250, wait, now = Date.now,
} = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs < 0 || !Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new RangeError('响应收尾等待时间必须有效，轮询间隔必须大于零');
  }
  const startedAt = now();
  const timeout = Symbol('response-drain-timeout');
  let deadlineTimer;
  let pollTimer;
  const deadline = new Promise((resolve) => {
    deadlineTimer = setTimeout(() => resolve(timeout), timeoutMs);
  });
  const pause = wait || ((ms) => new Promise((resolve) => { pollTimer = setTimeout(resolve, ms); }));
  let state = 'timeout';
  let pending = null;
  try {
    while (now() - startedAt < timeoutMs) {
      pending = null;
      const count = await Promise.race([readPending(), deadline]);
      if (count === timeout) break;
      if (count !== null && (!Number.isInteger(count) || count < 0)) {
        throw new Error('无法读取有效的待完成响应数量');
      }
      pending = count;
      if (pending === 0) {
        state = 'drained';
        break;
      }
      const remaining = timeoutMs - (now() - startedAt);
      if (remaining <= 0) break;
      if (await Promise.race([pause(Math.min(intervalMs, remaining)), deadline]) === timeout) break;
    }
    return { state, pending, waitedMs: Math.max(0, now() - startedAt) };
  } finally {
    clearTimeout(deadlineTimer);
    clearTimeout(pollTimer);
  }
}

// 通过 toString 注入浏览器，函数内部只能引用浏览器全局和局部变量。
export function installStatsResponseCapture() {
  window.__wxqCap = [];
  window.__wxqPending = [];
  window.__wxqEpoch = 0;
  let nextId = 0;
  const originalFetch = window.fetch;
  const record = (capture) => window.__wxqRecordResponse(JSON.stringify(capture));

  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : String(input?.url || input || '');
    if (!url.includes('/wzwxq/lineups/search')) return originalFetch.apply(this, arguments);

    const requestedAt = new Date().toISOString();
    const capture = {
      id: ++nextId, epoch: window.__wxqEpoch, requestedAt, at: requestedAt,
      url, body: String(init?.body || ''), state: 'pending',
    };
    window.__wxqPending.push(capture);
    record(capture);

    const recordFailure = (state, error) => {
      Object.assign(capture, { state, at: new Date().toISOString(), error: String(error) });
      record(capture);
    };
    let promise;
    try {
      promise = originalFetch.apply(this, arguments);
    } catch (error) {
      recordFailure('network-error', error);
      throw error;
    }
    promise.then((response) => {
      Object.assign(capture, {
        status: response.status, statusText: response.statusText,
        contentType: response.headers.get('content-type') || '',
      });
      record({ ...capture, at: new Date().toISOString(), state: 'headers-received' });

      let bodyPromise;
      try {
        bodyPromise = response.clone().text();
      } catch (error) {
        recordFailure('body-read-error', error);
        return;
      }
      Promise.resolve(bodyPromise).then((text) => {
        let json = null;
        let parseError;
        try { json = JSON.parse(text); } catch (error) { parseError = String(error); }
        Object.assign(capture, { at: new Date().toISOString(), text, json, state: 'complete' });
        if (parseError) capture.parseError = parseError;
        window.__wxqCap.push(capture);
        record(capture);
      }, (error) => recordFailure('body-read-error', error));
    }, (error) => recordFailure('network-error', error));
    return promise;
  };
}
