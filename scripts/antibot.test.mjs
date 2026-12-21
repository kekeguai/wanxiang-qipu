import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { assertCaptureBatchComplete, assertNoAntiBotResponse, findRejectedCapture, isAntiBotMessage } from './lib/antibot.mjs';
import { captureSequentially, validateLordPage, validateMetaPage } from './lib/meta-capture.mjs';
import { createResponseEvidenceWriter, drainPendingResponses, installStatsResponseCapture } from './lib/response-evidence.mjs';

let pass = 0;
let fail = 0;
async function check(name, fn) {
  try {
    await fn();
    pass++;
    console.log(`PASS ${name}`);
  } catch (error) {
    fail++;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

for (const [name, text] of [
  ['HTTP 403', ''], ['HTTP 429', ''], ['42000', 'request code 42000'],
  ['challenge text', '系统异常，请联系站长协助处理'], ['rate limit', 'Too many requests'],
]) {
  await check(`识别 ${name}`, () => {
    if (name === 'HTTP 403') assert.throws(() => assertNoAntiBotResponse({ status: 403 }), /风控拒绝/);
    else if (name === 'HTTP 429') assert.throws(() => assertNoAntiBotResponse({ status: 429 }), /风控拒绝/);
    else assert.equal(isAntiBotMessage(text), true);
  });
}
await check('普通 HTTP 404 不误判为风控', () => assert.doesNotThrow(() => assertNoAntiBotResponse({ status: 404, text: 'not found' })));
await check('普通 HTML 图片正文不误判为风控', () => assert.equal(isAntiBotMessage('<html>not found</html>'), false));
await check('fetch_stats 等待中的 capture 禁止分页继续', () => assert.throws(
  () => assertCaptureBatchComplete({ caps: [], pending: [{ state: 'pending' }] }), /尚未完成/));
await check('fetch_stats 网络失败禁止写快照', () => assert.throws(
  () => assertCaptureBatchComplete({ caps: [], pending: [{ state: 'network-error', error: 'failed' }] }), /网络失败/));
await check('fetch_stats 正文读取失败禁止写快照', () => assert.throws(
  () => assertCaptureBatchComplete({ caps: [], pending: [{ state: 'body-read-error', status: 200, error: 'failed' }] }), /读取失败/));
await check('fetch_stats 完整 capture 批次可以继续', () => assert.deepEqual(
  assertCaptureBatchComplete({ caps: [{ status: 200 }], pending: [{ state: 'complete' }] }), [{ status: 200 }]));
await check('fetch_stats 首次成功响应接受', () => assert.equal(findRejectedCapture([{ status: 200, json: { success: true } }]), null));
for (const code of [42000, '42000']) {
  await check(`fetch_stats 识别 ${typeof code} 业务错误码 42000`, () => assert.match(findRejectedCapture([
    { status: 200, json: { success: false, code } },
  ]).message, /风控拒绝/));
}
for (const text of ['错误码：42000', '状态码 42000', 'request code = "42000"']) {
  await check(`识别明确错误码文本 ${text}`, () => assert.equal(isAntiBotMessage(text), true));
}
await check('普通数字和 ID 含 42000 不误判为风控', () => {
  assert.equal(isAntiBotMessage('42000'), false);
  assert.equal(findRejectedCapture([{
    status: 200,
    json: { success: true, code: 0, data: { count: 42000, total: 142000, average: 0.420001, id: 'record-42000-1' } },
  }]), null);
});
await check('其他业务错误码含 42000 不误判为风控', () => {
  for (const code of [142000, 420001, 42000.5, '42000suffix']) {
    assert.equal(isAntiBotMessage(JSON.stringify({ code })), false);
  }
});
await check('fetch_stats 后续页风控拒绝被识别', () => assert.match(findRejectedCapture([
  { status: 200, json: { success: true } },
  { status: 200, text: '42000 请求参数异常', json: { success: false } },
]).message, /风控拒绝/));
await check('fetch_stats 普通业务失败停止而非误分类风控', () => {
  const error = findRejectedCapture([{ status: 200, text: '{"success":false}', json: { success: false } }]);
  assert.match(error.message, /返回失败/);
  assert.doesNotMatch(error.message, /风控拒绝/);
});
await check('meta 页面拒绝时后续页面不导航且不消费', async () => {
  let navigations = 0;
  await assert.rejects(captureSequentially([
    { source: 'first' }, { source: 'second' },
  ], async ({ source }) => {
    navigations++;
    return { bodyText: source === 'first' ? '系统异常，请联系站长' : 'valid', cards: [{ title: 'lineup' }] };
  }), /风控拒绝/);
  assert.equal(navigations, 1);
});
await check('meta 空结果不继续导航且不写结果', async () => {
  let navigations = 0;
  await assert.rejects(captureSequentially([{ source: 'empty', requireCards: true }, { source: 'later' }], async () => {
    navigations++;
    return { bodyText: 'valid page', cards: [] };
  }), /空结果/);
  assert.equal(navigations, 1);
});
await check('meta 棋手榜结构检查接受有效榜单', () => {
  const bodyText = `全服排行榜\n${'棋手榜场次\n'.repeat(40)}`;
  assert.equal(validateLordPage(bodyText), bodyText);
});
await check('meta 棋手榜结构检查拒绝空/不完整正文和 HTTP 风控状态', () => {
  assert.throws(() => validateLordPage('无关页面'), /结构无效/);
  assert.throws(() => validateLordPage('系统异常'), /风控拒绝/);
  assert.throws(() => validateLordPage(`\n${'场次\n'.repeat(50)}`, [{ status: 403, type: 'Document', url: 'ranking endpoint' }]), /风控拒绝/);
});
await check('meta 有效阵容页通过', () => validateMetaPage({ bodyText: '阵容列表', cards: [{ title: 'fixture' }] }, 'fixture', { requireCards: true }));

async function withEvidenceFile(fn) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'wxq-response-evidence-'));
  const filePath = path.join(directory, 'nested', 'responses.jsonl');
  try {
    await fn(filePath);
  } finally {
    assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith('wxq-response-evidence-'));
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

const evidenceRows = (filePath) => fs.readFileSync(filePath, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

await check('响应证据逐条保存完整 JSON/HTML 原文与 session 元数据', () => withEvidenceFile((filePath) => {
  const metadata = { sessionId: 'fixture-session', startedAt: '2026-12-21T12:00:00.000Z', desiredGameType: '2', gap: 30000 };
  const writeEvidence = createResponseEvidenceWriter(filePath, metadata);
  const jsonText = JSON.stringify({ success: false, code: 42000, message: '完整消息'.repeat(500), data: '正文\n'.repeat(3000) });
  const htmlText = '<html>\n' + '完整 HTML 正文'.repeat(3000) + '\n</html>';
  writeEvidence({ id: 1, state: 'complete', status: 200, text: jsonText });
  writeEvidence({ id: 2, state: 'complete', status: 429, contentType: 'text/html', text: htmlText });
  const rows = evidenceRows(filePath);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { type: 'session', ...metadata });
  assert.equal(rows[1].text, jsonText);
  assert.equal(rows[1].code, 42000);
  assert.equal(rows[1].success, false);
  assert.equal(rows[1].message, '完整消息'.repeat(500));
  assert.equal(rows[2].text, htmlText);
  assert.equal(rows[2].status, 429);
}));

await check('响应证据默认 session 标明 30 秒节奏且拒绝任意元数据', () => withEvidenceFile((filePath) => {
  createResponseEvidenceWriter(filePath, { headers: { cookie: 'metadata-secret' } });
  const [session] = evidenceRows(filePath);
  assert.equal(session.type, 'session');
  assert.equal(session.desiredGameType, '2');
  assert.equal(session.gap, 30000);
  assert.ok(Number.isFinite(Date.parse(session.startedAt)));
  assert.equal(fs.readFileSync(filePath, 'utf8').includes('metadata-secret'), false);
}));

await check('响应证据移除 URL 查询与请求签名且只保存公开查询参数', () => withEvidenceFile((filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  const query = {
    version: 'v261217', gameType: '2', time: 7, groupingMode: 'rosterSimilarity',
    operator: 'AND', advancedMode: false, filters: [], exclusions: [], page: 1,
    pageSize: 20, minimumCount: 10, sortBy: 'count', lineupKey: '2|1|2',
  };
  writeEvidence({
    id: 1, state: 'complete', status: 200,
    url: 'https://fixture-user@datawxq.com/wzwxq/lineups/search?signature=url-secret#hash-secret',
    body: JSON.stringify({ ...query, signature: 'body-secret', headers: { cookie: 'body-cookie' } }),
    headers: { cookie: 'headers-secret' }, cookies: ['cookies-secret'], extra: 'extra-secret',
    text: '{"success":true,"code":0}',
  });
  const raw = fs.readFileSync(filePath, 'utf8');
  const response = evidenceRows(filePath)[1];
  assert.equal(response.url, 'https://datawxq.com/wzwxq/lineups/search');
  assert.deepEqual(response.query, query);
  for (const secret of ['url-secret', 'hash-secret', 'body-secret', 'body-cookie', 'headers-secret', 'cookies-secret', 'extra-secret', 'fixture-user']) {
    assert.equal(raw.includes(secret), false, secret);
  }
  assert.equal(Object.hasOwn(response, 'body'), false);
  assert.equal(Object.hasOwn(response, 'json'), false);
}));

await check('响应证据支持无正文的请求/headers/失败记录', () => withEvidenceFile((filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  const states = ['pending', 'headers-received', 'body-read-error', 'network-error'];
  for (const state of states) writeEvidence({ id: 1, epoch: 3, requestedAt: 'fixture-time', state, status: 200, error: 'fixture-error' });
  const rows = evidenceRows(filePath).slice(1);
  assert.deepEqual(rows.map((row) => row.state), states);
  for (const row of rows) {
    assert.equal(row.epoch, 3);
    assert.equal(row.status, 200);
    assert.equal(row.error, 'fixture-error');
    assert.equal(Object.hasOwn(row, 'text'), false);
  }
}));

await check('响应证据递归清理筛选中的敏感键并保留公开筛选结构', () => withEvidenceFile((filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  writeEvidence({
    state: 'pending',
    body: JSON.stringify({
      filters: [{ type: 'hero', ids: ['1', '2'], signature: 'nested-secret', details: { operator: 'AND', Cookie: 'nested-cookie' } }],
      exclusions: [{ type: 'camp', ids: ['3'], token: 'nested-token', values: [{ value: '4', headers: { value: 'nested-header' } }] }],
    }),
  });
  const response = evidenceRows(filePath)[1];
  assert.deepEqual(response.query, {
    filters: [{ type: 'hero', ids: ['1', '2'], details: { operator: 'AND' } }],
    exclusions: [{ type: 'camp', ids: ['3'], values: [{ value: '4' }] }],
  });
  assert.equal(fs.readFileSync(filePath, 'utf8').includes('nested-'), false);
}));

await check('响应证据独占创建且禁止覆盖已有文件', () => withEvidenceFile((filePath) => {
  createResponseEvidenceWriter(filePath);
  const before = fs.readFileSync(filePath, 'utf8');
  assert.throws(() => createResponseEvidenceWriter(filePath), /EEXIST/);
  assert.equal(fs.readFileSync(filePath, 'utf8'), before);
}));

await check('响应证据写入失败同步抛出且不重建丢失文件', () => withEvidenceFile((filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  fs.rmSync(filePath);
  assert.throws(() => writeEvidence({ state: 'complete', text: 'response' }), /ENOENT/);
  assert.equal(fs.existsSync(filePath), false);
  fs.mkdirSync(filePath);
  assert.throws(() => writeEvidence({ state: 'network-error', error: 'failed' }));
}));

await check('响应证据 flush 失败同步抛出', () => withEvidenceFile((filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  const originalFsync = fs.fsyncSync;
  try {
    fs.fsyncSync = () => { throw new Error('fixture flush failure'); };
    assert.throws(() => writeEvidence({ state: 'complete', text: 'response' }), /fixture flush failure/);
  } finally {
    fs.fsyncSync = originalFsync;
  }
}));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; });
  return { promise, resolve, reject };
}

function capturePage(fetch, onRecord = () => {}) {
  const records = [];
  const window = { fetch, __wxqRecordResponse: (payload) => {
    const capture = JSON.parse(payload);
    records.push(capture);
    onRecord(capture);
  } };
  vm.runInNewContext('(' + installStatsResponseCapture.toString() + ')()', { window });
  return { window, records };
}

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));
const responseWithBody = (bodyPromise, status = 200) => ({
  status, statusText: status === 200 ? 'OK' : 'Too Many Requests',
  headers: { get: () => 'application/json' },
  clone: () => ({ text: () => bodyPromise }),
});

await check('浏览器响应钩子自包含且先记录 headers 后记录完整正文', async () => {
  const response = deferred();
  const body = deferred();
  const receiver = {};
  const init = { body: '{"gameType":"2"}' };
  let originalCall;
  const page = capturePage(function (...args) { originalCall = { receiver: this, args }; return response.promise; });
  const returned = page.window.fetch.call(receiver, 'https://datawxq.com/wzwxq/lineups/search', init);
  assert.equal(returned, response.promise);
  assert.equal(originalCall.receiver, receiver);
  assert.equal(originalCall.args[1], init);
  assert.deepEqual(page.records.map((row) => row.state), ['pending']);
  response.resolve(responseWithBody(body.promise));
  await flushPromises();
  assert.deepEqual(page.records.map((row) => row.state), ['pending', 'headers-received']);
  assert.equal(page.window.__wxqPending[0].state, 'pending');
  assert.equal(page.records[1].status, 200);
  assert.equal(page.window.__wxqCap.length, 0);
  const text = '{"success":true,"code":0,"data":{"count":42000}}';
  body.resolve(text);
  await flushPromises();
  assert.deepEqual(page.records.map((row) => row.state), ['pending', 'headers-received', 'complete']);
  assert.equal(page.records[2].text, text);
  assert.equal(page.records[2].json.data.count, 42000);
  assert.equal(page.window.__wxqPending[0].state, 'complete');
  assert.equal(page.window.__wxqCap.length, 1);
});

await check('浏览器响应钩子正文异步读取失败仍保留 HTTP 状态', async () => {
  const body = deferred();
  const page = capturePage(() => Promise.resolve(responseWithBody(body.promise, 429)));
  await page.window.fetch('/wzwxq/lineups/search');
  body.reject(new Error('body stream failed'));
  await flushPromises();
  assert.deepEqual(page.records.map((row) => row.state), ['pending', 'headers-received', 'body-read-error']);
  assert.equal(page.records[2].status, 429);
  assert.match(page.records[2].error, /body stream failed/);
  assert.equal(page.window.__wxqPending[0].state, 'body-read-error');
  assert.equal(page.window.__wxqCap.length, 0);
});

await check('浏览器响应钩子 clone 同步失败仍保留 HTTP 状态', async () => {
  const response = responseWithBody(Promise.resolve(''));
  response.clone = () => { throw new Error('clone failed'); };
  const page = capturePage(() => Promise.resolve(response));
  await page.window.fetch('/wzwxq/lineups/search');
  await flushPromises();
  assert.equal(page.records.at(-1).state, 'body-read-error');
  assert.equal(page.records.at(-1).status, 200);
  assert.match(page.records.at(-1).error, /clone failed/);
});

await check('浏览器响应钩子网络失败记录原始失败且保留 fetch rejection', async () => {
  const network = deferred();
  const page = capturePage(() => network.promise);
  const returned = page.window.fetch('/wzwxq/lineups/search');
  network.reject(new Error('network failed'));
  await assert.rejects(returned, /network failed/);
  await flushPromises();
  assert.deepEqual(page.records.map((row) => row.state), ['pending', 'network-error']);
  assert.match(page.records[1].error, /network failed/);
});

await check('浏览器响应钩子跨 epoch 迟到响应仍记录且请求 ID 递增', async () => {
  const firstBody = deferred();
  let request = 0;
  const page = capturePage(() => Promise.resolve(responseWithBody(++request === 1 ? firstBody.promise : Promise.resolve('{"success":true}'))));
  await page.window.fetch('/wzwxq/lineups/search');
  page.window.__wxqEpoch = 1;
  await page.window.fetch('/wzwxq/lineups/search');
  await flushPromises();
  firstBody.resolve('{"success":true,"code":0}');
  await flushPromises();
  const complete = page.records.filter((row) => row.state === 'complete');
  assert.deepEqual(complete.map((row) => [row.id, row.epoch]), [[2, 1], [1, 0]]);
  assert.equal(page.window.__wxqPending.length, 2);
  assert.equal(page.window.__wxqCap.length, 2);
});

await check('浏览器响应钩子保留非 JSON 原文与解析错误', async () => {
  const text = '<html>接口提示正文</html>';
  const page = capturePage(() => Promise.resolve(responseWithBody(Promise.resolve(text))));
  await page.window.fetch('/wzwxq/lineups/search');
  await flushPromises();
  const complete = page.records.at(-1);
  assert.equal(complete.state, 'complete');
  assert.equal(complete.text, text);
  assert.equal(complete.json, null);
  assert.match(complete.parseError, /SyntaxError/);
});

await check('浏览器响应钩子仅跟踪统计接口', async () => {
  const promise = Promise.resolve(responseWithBody(Promise.resolve('unrelated')));
  const page = capturePage(() => promise);
  assert.equal(page.window.fetch('/unrelated'), promise);
  await flushPromises();
  assert.equal(page.records.length, 0);
  assert.equal(page.window.__wxqPending.length, 0);
});

await check('响应收尾等待所有 epoch 的 pending 完成', async () => {
  const requests = [{ epoch: 0, state: 'pending' }, { epoch: 1, state: 'pending' }];
  let clock = 0;
  const delays = [];
  const result = await drainPendingResponses(async () => requests.filter((capture) => capture.state === 'pending').length, {
    timeoutMs: 1000, intervalMs: 250, now: () => clock,
    wait: async (ms) => {
      delays.push(ms);
      clock += ms;
      requests[delays.length - 1].state = 'complete';
    },
  });
  assert.deepEqual(result, { state: 'drained', pending: 0, waitedMs: 500 });
  assert.deepEqual(delays, [250, 250]);
});

await check('响应收尾无 pending 时立即返回且不等待', async () => {
  const result = await drainPendingResponses(async () => 0, {
    now: () => 20,
    wait: async () => { assert.fail('无需等待'); },
  });
  assert.deepEqual(result, { state: 'drained', pending: 0, waitedMs: 0 });
});

await check('响应收尾超时保留 pending 数量且等待不越过截止时间', async () => {
  let clock = 0;
  const delays = [];
  const result = await drainPendingResponses(async () => 2, {
    timeoutMs: 600, intervalMs: 250, now: () => clock,
    wait: async (ms) => { delays.push(ms); clock += ms; },
  });
  assert.deepEqual(result, { state: 'timeout', pending: 2, waitedMs: 600 });
  assert.deepEqual(delays, [250, 250, 100]);
});

await check('响应收尾读取不到数量时保留 null 并超时', async () => {
  let clock = 0;
  const result = await drainPendingResponses(async () => null, {
    timeoutMs: 250, now: () => clock, wait: async (ms) => { clock += ms; },
  });
  assert.deepEqual(result, { state: 'timeout', pending: null, waitedMs: 250 });
});

await check('响应收尾读取失败直接抛出以停止调用方', async () => {
  let waits = 0;
  await assert.rejects(drainPendingResponses(async () => { throw new Error('CDP read failed'); }, {
    wait: async () => { waits++; },
  }), /CDP read failed/);
  assert.equal(waits, 0);
});

await check('响应收尾读取永不返回仍受截止时间约束', async () => {
  const result = await drainPendingResponses(() => new Promise(() => {}), { timeoutMs: 10 });
  assert.equal(result.state, 'timeout');
  assert.equal(result.pending, null);
  assert.ok(result.waitedMs >= 0);
});

await check('响应收尾期间拒绝正文先落盘并保留终止错误', () => withEvidenceFile(async (filePath) => {
  const writeEvidence = createResponseEvidenceWriter(filePath);
  const body = deferred();
  let rejection;
  const page = capturePage(() => Promise.resolve(responseWithBody(body.promise)), (capture) => {
    writeEvidence(capture);
    if (capture.state === 'complete') rejection = findRejectedCapture([capture]);
  });
  await page.window.fetch('/wzwxq/lineups/search');
  const text = '{"success":false,"code":42000,"message":"请求参数异常，完整正文"}';
  let clock = 0;
  await assert.rejects(drainPendingResponses(async () => {
    if (rejection) throw rejection;
    return page.window.__wxqPending.filter((capture) => capture.state === 'pending').length;
  }, {
    timeoutMs: 1000, now: () => clock,
    wait: async (ms) => { clock += ms; body.resolve(text); await flushPromises(); },
  }), /风控拒绝/);
  const complete = evidenceRows(filePath).at(-1);
  assert.equal(complete.state, 'complete');
  assert.equal(complete.text, text);
  assert.equal(complete.status, 200);
  assert.equal(complete.code, 42000);
}));

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exitCode = 1;
