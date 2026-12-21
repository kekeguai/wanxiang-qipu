// 抓 datawxq.com 的阵容统计数据（按 rosterKey 对齐 data/comps.json）。
// 用法：node scripts/fetch_stats.mjs [--out <json>] [--max-pages 40]
//
// 签名由浏览器自己算：本脚本不开新请求，只挂钩页面的 window.fetch 收集
// /wzwxq/lineups/search 的响应，再靠滚动触发列表分页，直到拿全。
// 不要在 Node 里重放抓到的 t/did/nonce/signature —— nonce 一次性，重放必失败。
//
// 只读：不写 data/ 下任何文件。输出默认落 snapshots/probe-stats/search-stats.json（已 gitignore）。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { assertCaptureBatchComplete, findRejectedCapture } from './lib/antibot.mjs';
import { createResponseEvidenceWriter, drainPendingResponses, installStatsResponseCapture } from './lib/response-evidence.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

const USAGE = 'usage: node scripts/fetch_stats.mjs [--out <json>] [--max-pages 500] [--game-type 2] [--gap 30000] [--settle 1000] [--first-wait 15000] [--diagnose]';
const opts = {
  out: (() => {
    const ts = new Date().toISOString().replace(/[:.]/g, '').slice(0, 15);
    return path.join(ROOT, 'snapshots', 'probe-stats', `stats-${ts}.json`);
  })(),
  maxPages: 500,
  diagnose: false,
  gameType: '2',
  gap: 30000,       // 每次页面操作之间的等待（ms）
  settle: 1000,     // 等待请求落定的轮询间隔（ms）
  firstWait: 15000  // 页面首屏加载等待（ms）
};
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) {
        console.error(USAGE);
        process.exit(2);
      }
      opts.out = v;
    } else if (a === '--max-pages') {
      const v = argv[++i];
      if (!v || v.startsWith('--')) {
        console.error(USAGE);
        process.exit(2);
      }
      opts.maxPages = v;
    } else if (a === '--diagnose') {
      opts.diagnose = true;
    } else if (a === '--game-type') {
      const v = argv[++i];
      if (!v || v.startsWith('--') || !/^\d+$/.test(v)) {
        console.error(USAGE);
        process.exit(2);
      }
      opts.gameType = v;
    } else if (a === '--gap' || a === '--settle' || a === '--first-wait') {
      const v = argv[++i];
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        console.error(`${a} 需要非负毫秒数`);
        process.exit(2);
      }
      if (a === '--gap') opts.gap = n;
      else if (a === '--settle') opts.settle = n;
      else opts.firstWait = n;
    } else if (a === '-h' || a === '--help') {
      console.log(USAGE);
      process.exit(0);
    } else {
      console.error(`unknown argument: ${a}\n${USAGE}`);
      process.exit(2);
    }
  }
}
const MAX_PAGES = Number(opts.maxPages);
if (!Number.isInteger(MAX_PAGES) || MAX_PAGES < 1) {
  console.error('--max-pages 必须是正整数');
  process.exit(2);
}
if (!['2', '170'].includes(opts.gameType)) {
  console.error('--game-type 只接受 2（万象大赛）或 170（巅峰赛）');
  process.exit(2);
}

const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
if (!chrome) {
  console.error('找不到 Chrome，可用 CHROME_PATH 指定');
  process.exit(1);
}

const rosterKey = (heroList) => [heroList.length, ...heroList.map((h) => String(h.id)).sort()].join('|');

const compsPath = path.join(ROOT, 'data', 'comps.json');
const comps = JSON.parse(fs.readFileSync(compsPath, 'utf8'));
const wanted = new Map(); // rosterKey -> 记录数
for (const r of comps.records) {
  if (r.isPreset) continue; // beginner 预置阵容不属于对局统计口径
  const k = rosterKey(r.heroList);
  wanted.set(k, (wanted.get(k) || 0) + 1);
}
const evidenceRoot = path.join(ROOT, 'snapshots', 'probe-stats');
fs.mkdirSync(evidenceRoot, { recursive: true });
const evidenceDir = fs.mkdtempSync(path.join(evidenceRoot, 'capture-'));
const evidencePath = path.join(evidenceDir, 'responses.jsonl');
const saveResponseEvidence = createResponseEvidenceWriter(evidencePath, {
  startedAt: new Date().toISOString(), desiredGameType: opts.gameType, gap: opts.gap,
});
console.log('response evidence:', path.relative(ROOT, evidencePath));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const port = 9000 + Math.floor(Math.random() * 900);
const userDataDir = path.join(process.env.TEMP || process.env.TMPDIR || '/tmp', `wx-stats-${port}`);
const proc = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--lang=zh-CN',
  `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`,
  '--window-size=1600,2400', 'about:blank',
], { stdio: 'ignore' });

// 收尾只走这一处：正常结束、任意报错、Ctrl-C 都要把 Chrome 收掉。
// Windows 上 Chrome 会派生渲染进程，只杀父进程会留下子进程，所以按进程树收。
let chromeKilled = false;
const killChrome = () => {
  if (chromeKilled) return;
  chromeKilled = true;
  try { proc.kill(); } catch { /* 已经退出 */ }
  try {
    if (process.platform === 'win32' && proc.pid) spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch { /* taskkill 不可用或进程已消失 */ }
};
proc.on('error', (e) => {
  console.error(`spawn 失败：${e.message}`);
  killChrome();
  process.exit(1);
});
process.on('exit', killChrome);
process.on('SIGINT', () => { killChrome(); process.exit(1); });
process.on('SIGTERM', () => { killChrome(); process.exit(1); });
process.on('uncaughtException', (e) => { console.error(e); killChrome(); process.exit(1); });
process.on('unhandledRejection', (e) => { console.error(e); killChrome(); process.exit(1); });

let targets = null;
for (let i = 0; i < 120 && !targets; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  } catch {
    await sleep(250);
  }
}
if (!targets) {
  killChrome();
  console.error('Chrome 没起来');
  process.exit(1);
}

const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let msgId = 0;
const pending = new Map();
const reqUrls = new Map(); // requestId -> url，供 Network.loadingFailed 还原失败地址
const netFails = []; // 网络级失败（代理/断网/DNS），与选择器失败分开报
let currentUiAction = 'initial navigation';
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    const request = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) request.reject(new Error('CDP ' + request.method + ': ' + m.error.message));
    else request.resolve(m);
  } else if (m.method === 'Runtime.bindingCalled' && m.params.name === '__wxqRecordResponse') {
    try {
      const capture = JSON.parse(m.params.payload);
      saveResponseEvidence({ ...capture, stage: currentUiAction });
      if (['network-error', 'body-read-error'].includes(capture.state)) {
        const error = new Error('页面请求未完整读取：' + (capture.error || capture.state));
        writeRejectedEvidence([capture], error);
        console.error(error.message);
        ws.close();
        killChrome();
        process.exit(1);
      }
      if (capture.state === 'complete') {
        console.log('[response]', JSON.stringify({
          id: capture.id, stage: currentUiAction, status: capture.status,
          code: capture.json?.code ?? null, success: capture.json?.success ?? null,
        }));
        const error = findRejectedCapture([capture]);
        if (error) {
          writeRejectedEvidence([capture], error);
          console.error(error.message);
          ws.close();
          killChrome();
          process.exit(1);
        }
      }
    } catch (error) {
      console.error('响应取证失败，停止后续操作：' + error.message);
      ws.close();
      killChrome();
      process.exit(1);
    }
  } else if (m.method === 'Network.requestWillBeSent') {
    reqUrls.set(m.params.requestId, m.params.request?.url || '');
  } else if (m.method === 'Network.loadingFailed') {
    netFails.push({ url: reqUrls.get(m.params.requestId) || '', errorText: m.params.errorText || '', type: m.params.type || '' });
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const i = ++msgId;
    pending.set(i, { resolve, reject, method });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expr) => {
  const response = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (response.result?.exceptionDetails) throw new Error('页面脚本执行失败：' + response.result.exceptionDetails.text);
  return response.result?.result?.value;
};
const queryOf = (capture) => {
  try { return JSON.parse(capture?.body || ''); } catch { return null; }
};
const writeRejectedEvidence = (captures, error) => {
  try {
    const debugPath = path.join(ROOT, 'snapshots', 'probe-stats', 'rejected-' + new Date().toISOString().replace(/[:.]/g, '') + '.json');
    fs.mkdirSync(path.dirname(debugPath), { recursive: true });
    fs.writeFileSync(debugPath, JSON.stringify({
      at: new Date().toISOString(),
      evidencePath: path.relative(ROOT, evidencePath),
      errorName: error?.name,
      errorMessage: String(error?.message || ''),
      responses: captures.map((capture) => ({
        id: capture.id ?? null,
        state: capture.state ?? null,
        status: capture.status,
        code: capture.json?.code,
        message: String(capture.json?.message || capture.json?.msg || '').slice(0, 400),
      })),
    }, null, 2) + '\n');
    console.error('已把拒绝响应元数据写入 ' + path.relative(ROOT, debugPath));
  } catch (writeError) {
    console.error('写拒绝响应诊断失败：' + writeError.message);
  }
};
const checkVisibleRisk = async () => {
  const pageText = await ev('document.body?.innerText || \"\"');
  const riskPattern = /请求参数异常|系统异常|请联系站长|风控|访问过于频繁|访问被拒绝|人机验证|验证码|captcha|rate.?limit|too many requests/i;
  const riskMatch = String(pageText || '').match(riskPattern);
  if (!riskMatch) return;
  const error = new Error('Access-control text is visible on the page, stopped');
  const start = Math.max(0, riskMatch.index - 60);
  const excerpt = String(pageText).slice(start, riskMatch.index + riskMatch[0].length + 140).replace(/\s+/g, ' ');
  writeRejectedEvidence([{ state: 'dom-evidence', body: '', status: null, json: { message: excerpt } }], error);
  // 页面正文可能先于克隆响应读完，退出前只等待已发起请求的取证。
  const drain = await drainPendingResponses(() => ev(`
    Array.isArray(window.__wxqPending)
      ? window.__wxqPending.filter((capture) => capture.state === 'pending').length
      : null
  `));
  saveResponseEvidence({
    state: 'dom-evidence-drain', stage: currentUiAction, status: null,
    text: JSON.stringify(drain),
  });
  throw error;
};
const waitForEpoch = async (epoch, label) => {
  let state;
  for (let attempt = 0; attempt < 30; attempt++) {
    state = JSON.parse(await ev('JSON.stringify({ caps: window.__wxqCap || [], pending: window.__wxqPending || [] })') || '{\"caps\":[],\"pending\":[]}');
    const captures = (state.caps || []).filter((capture) => capture.epoch === epoch);
    const pending = (state.pending || []).filter((capture) => capture.epoch === epoch);
    if (!pending.some((capture) => capture.state === 'pending')) {
      assertCaptureBatchComplete({ caps: captures, pending });
      return captures;
    }
    if (attempt === 0 || attempt % 5 === 0) console.log(`[${label}] waiting for ${pending.filter((capture) => capture.state === 'pending').length} request(s)`);
    await sleep(opts.settle);
  }
  const captures = (state?.caps || []).filter((capture) => capture.epoch === epoch);
  const pending = (state?.pending || []).filter((capture) => capture.epoch === epoch);
  assertCaptureBatchComplete({ caps: captures, pending });
  return captures;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Network.enable');
await send('Runtime.addBinding', { name: '__wxqRecordResponse' });
let previousUiActionAt = Date.now();
const pacedUiAction = async (label, action) => {
  const remaining = previousUiActionAt + opts.gap - Date.now();
  if (remaining > 0) await sleep(remaining);
  console.log('[UI]', label);
  currentUiAction = label;
  previousUiActionAt = Date.now();
  await action();
  await sleep(opts.gap);
  await checkVisibleRisk();
};
const pointFor = async (selector, label) => {
  const point = await ev(`(() => {
    const element = (${selector});
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    const visible = rect.width > 0 && rect.height > 0 && x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight;
    const hitTarget = !!hit && (hit === element || element.contains(hit));
    return { x, y, visible, hitTarget };
  })()`);
  if (!point?.visible || !point.hitTarget) {
    const error = new Error(`UI element is not clickable: ${label}`);
    writeRejectedEvidence([{ state: 'ui-error', body: '', status: null, json: { message: error.message } }], error);
    throw error;
  }
  return point;
};
const clickPoint = async (point) => {
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
};
const pacedClick = async (label, selector) => pacedUiAction(label, async () => {
  const point = await pointFor(selector, label);
  await clickPoint(point);
});

// 挂钩 fetch：页面自己发请求、自己签名，我们只收响应体。
const captureSource = `(${installStatsResponseCapture.toString()})();`;
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: captureSource,
});
await ev(captureSource);
if (!await ev(`typeof window.__wxqRecordResponse === 'function' && Array.isArray(window.__wxqCap) && Array.isArray(window.__wxqPending)`)) {
  throw new Error('响应取证钩子未就绪，停止导航');
}

await send('Page.navigate', { url: 'https://www.datawxq.com/lineups' });
previousUiActionAt = Date.now();
await sleep(opts.firstWait);

// 先判断网络可达性：代理/断网/DNS 失败时页面里也不会有 .el-select，
// 不能误报成「页面结构变了」。
const netFail = netFails.find(
  (f) =>
    f.errorText.startsWith('net::ERR_') &&
    f.errorText !== 'net::ERR_ABORTED' &&
    f.type === 'Document' &&
    /datawxq\.com|datatft\.com/.test(f.url),
);
if (netFail) {
  ws.close();
  killChrome();
  console.error(`网络不可达，检查代理/CHROME_PATH 包装器（${netFail.errorText}${netFail.url ? ` ${netFail.url}` : ''}）`);
  process.exit(1);
}
await checkVisibleRisk();
const initialResponses = await waitForEpoch(0, 'initial page');
const initialRejection = findRejectedCapture(initialResponses);
if (initialRejection) {
  writeRejectedEvidence(initialResponses, initialRejection);
  ws.close();
  killChrome();
  throw initialRejection;
}

// 隔离导航首屏请求：只采纳在此 epoch 发起、并由请求体证实 minimumCount=10 的请求。
// Promise 回调可能晚于筛选切换才完成，因此每条 capture 都携带发起时 epoch。
const captureEpoch = await ev(`(() => {
  window.__wxqEpoch = (window.__wxqEpoch || 0) + 1;
  window.__wxqCap = [];
  window.__wxqPending = [];
  return window.__wxqEpoch;
})()`);

const gameTypeName = opts.gameType === '2' ? '万象大赛' : '巅峰赛';
const gameTypeButton = `[...document.querySelectorAll('button')].find((button) => button.innerText.trim() === ${JSON.stringify(gameTypeName)})`;
if (await ev(`${gameTypeButton}?.getAttribute('aria-pressed')`) !== 'true') {
  await pacedClick(`select ${gameTypeName}`, gameTypeButton);
}
const modeResponses = await waitForEpoch(captureEpoch, 'mode selection');
const modeRejection = findRejectedCapture(modeResponses);
if (modeRejection) {
  writeRejectedEvidence(modeResponses, modeRejection);
  ws.close();
  killChrome();
  throw modeRejection;
}
if (await ev(`${gameTypeButton}?.getAttribute('aria-pressed')`) !== 'true') {
  ws.close();
  killChrome();
  console.error(`没能选择 ${gameTypeName}，拒绝继续抓取`);
  process.exit(1);
}
if (opts.diagnose) {
  const captures = [...initialResponses, ...modeResponses];
  const capture = captures.reverse().find((item) => String(queryOf(item)?.gameType) === opts.gameType);
  const query = queryOf(capture);
  if (!capture || Number(query?.time) !== 7) throw new Error('没有取得所选比赛模式、近 7 天的完整响应');
  console.log('[diagnose]', JSON.stringify({
    status: capture.status, code: capture.json?.code ?? null, success: capture.json?.success ?? null,
    message: capture.json?.message ?? capture.json?.msg ?? null,
    query: {
      version: query.version, gameType: query.gameType, time: query.time,
      groupingMode: query.groupingMode, minimumCount: query.minimumCount, page: query.page,
    },
    statisticsScope: capture.json?.data?.statisticsScope ?? null,
    total: capture.json?.data?.total ?? null, sampleCount: capture.json?.data?.sampleCount ?? null,
    evidencePath: path.relative(ROOT, evidencePath),
  }));
  ws.close();
  killChrome();
  process.exit(0);
}

// 页面把 minimumCount 固定在「最小 50 场」，会漏掉场次少的阵容。
// 通过真实鼠标事件点选「最小 10 场」，签名由页面自己生成。
const minSelect = `[...document.querySelectorAll('.el-select')].find((element) => /最小/.test(element.innerText))`;
await pacedClick('open minimum count filter', minSelect);
const minOption = `[...document.querySelectorAll('.el-select-dropdown__item')].find((element) => /最小\\s*10\\s*场/.test(element.innerText))`;
await pacedClick('choose minimum 10 games', minOption);
await sleep(opts.settle);
const selectedLabel = await ev(`(() => {
  const sel = [...document.querySelectorAll('.el-select')].find((x) => /最小/.test(x.innerText));
  return sel?.innerText || '';
})()`);
console.log('game type:', gameTypeName, 'minimumCount filter: selected:', selectedLabel);
if (!/最小\s*10\s*场/.test(String(selectedLabel))) {
  ws.close();
  killChrome();
  console.error('没能把最小场次降到 10，页面结构可能变了');
  process.exit(1);
}

const collect = async () =>
  JSON.parse(await ev('JSON.stringify({ caps: window.__wxqCap || [], pending: window.__wxqPending || [] })') || '{"caps":[],"pending":[]}');
const isSelectedCapture = (capture) => {
  const query = queryOf(capture);
  return capture?.epoch === captureEpoch && String(query?.gameType) === opts.gameType &&
    Number(query?.time) === 7 && Number(query?.minimumCount) === 10;
};
const capsFrom = (collected) => {
  const caps = (collected.caps || []).filter(isSelectedCapture);
  const pending = (collected.pending || []).filter((capture) => capture?.epoch === captureEpoch);
  assertCaptureBatchComplete({ caps, pending });
  return caps;
};

// 页面切换筛选后会重新发请求；慢网络下请求可能尚未落定。
// 轮询等待当前 epoch 的请求，最多 30s，绝不让筛选前 capture 混入此批。
const collectSettled = async (label) => {
  let collected = null;
  for (let w = 0; w < 30; w++) {
    collected = await collect();
    const waiting = (collected.pending || []).filter((r) => r.epoch === captureEpoch && r.state === 'pending').length;
    if (!waiting) break;
    if (w === 0 || w % 5 === 0) console.log(`  [${label}] 还有 ${waiting} 个请求未落定，继续等…`);
    await sleep(opts.settle);
  }
  return collected;
};

let caps = [];
for (let wait = 0; wait < 30 && !caps.length; wait++) {
  caps = capsFrom(await collectSettled('筛选查询'));
  if (!caps.length) {
    if (wait === 0 || wait % 5 === 0) console.log('等待 minimumCount=10 的新搜索请求…');
    await sleep(opts.settle);
  }
}
if (!caps.length) {
  ws.close();
  killChrome();
  console.error('选择最小10场后未发出 minimumCount=10 的搜索请求；拒绝生成快照');
  process.exit(1);
}

const reject = (captures) => {
  const error = findRejectedCapture(captures);
  if (!error) return;
  // 仅写忽略目录中的状态、查询和错误消息元数据，不复制阵容响应正文。
  writeRejectedEvidence(captures, error);
  ws.close();
  killChrome();
  throw error;
};

reject(caps);

// 记下页面实际使用的查询参数（minimumCount 等），写进输出便于复核
const actualQuery = queryOf(caps[0]);
if (!actualQuery || String(actualQuery.gameType) !== opts.gameType || Number(actualQuery.time) !== 7 || Number(actualQuery.minimumCount) !== 10 || Number(actualQuery.page) !== 1) {
  ws.close();
  killChrome();
  console.error(`筛选后的首个请求 body 必须明确是 gameType=${opts.gameType}、time=7、minimumCount=10、page=1；拒绝使用默认参数`);
  process.exit(1);
}
const querySignature = (query) => JSON.stringify(Object.fromEntries(Object.entries(query || {}).filter(([k]) => k !== 'page')));
const expectedQuerySignature = querySignature(actualQuery);
const expectedData = caps[0].json?.data;
const validateCaptures = (captures) => {
  for (const capture of captures) {
    const q = queryOf(capture);
    const d = capture.json?.data;
    const scopeChanged = d?.statisticsScope !== 'allPlayers' || d?.groupingMode !== 'rosterSimilarity' ||
      Number(d?.sampleCount) !== Number(expectedData?.sampleCount);
    if (!isSelectedCapture(capture) || !q || querySignature(q) !== expectedQuerySignature || !d ||
        Number(d.page) !== Number(q.page) || !Array.isArray(d.lineups) ||
        !Number.isInteger(Number(d.total)) || Number(d.total) < 0 || scopeChanged) {
      throw new Error('筛选分页查询不一致或响应结构无效：' + JSON.stringify({ body: capture.body, page: d?.page, total: d?.total }));
    }
  }
};

// 只合并当前筛选 epoch 的响应；每页请求参数和响应页码必须一一对应。
const pageCaptures = new Map();
const merged = new Map();
let meta = {};
const mergeCaptures = (captures) => {
  validateCaptures(captures);
  for (const capture of captures) {
    const query = queryOf(capture);
    const data = capture.json.data;
    const page = Number(query.page);
    if (!Number.isInteger(page) || page < 1) throw new Error('分页号无效：' + query.page);
    if (!meta.total) meta = { groupingMode: data.groupingMode, statisticsScope: data.statisticsScope, sampleCount: data.sampleCount, total: Number(data.total) };
    else if (Number(data.total) !== meta.total) throw new Error('分页 total 改变：' + data.total + ' != ' + meta.total);
    pageCaptures.set(page, capture);
    for (const lineup of data.lineups) {
      if (!lineup || typeof lineup.rosterKey !== 'string' || !lineup.rosterKey) throw new Error('搜索结果阵容缺 rosterKey');
      merged.set(lineup.rosterKey, lineup);
    }
  }
};
mergeCaptures(caps);
if (meta.statisticsScope !== 'allPlayers' || meta.groupingMode !== 'rosterSimilarity') {
  ws.close();
  killChrome();
  console.error('统计响应必须明确是 allPlayers / rosterSimilarity；拒绝混入其他统计口径');
  process.exit(1);
}
const pageSize = Number(actualQuery.pageSize);
if (!Number.isInteger(pageSize) || pageSize < 1) throw new Error('页面请求缺少有效 pageSize');
const expectedPages = () => Math.ceil(Number(meta.total || 0) / pageSize);
const missingPages = () => Array.from({ length: expectedPages() }, (_, i) => i + 1).filter((page) => !pageCaptures.has(page));
let stableRounds = 0;
let complete = !missingPages().length && merged.size === meta.total;
for (let i = 1; i < MAX_PAGES && !complete; i++) {
  const loadMore = `[...document.querySelectorAll('button')].find((button) => /加载更多|继续下滑/.test(button.innerText) && !button.disabled)`;
  const hasLoadMore = await ev(`(() => { const button = (${loadMore}); if (!button) return false; button.scrollIntoView({ block: 'center' }); return true; })()`);
  if (hasLoadMore) {
    await pacedClick(`click load more ${i + 1}`, loadMore);
  } else {
    await pacedUiAction(`scroll lineups ${i + 1}`, async () => {
      const wheelPoint = await ev('({ x: innerWidth / 2, y: innerHeight * 0.75 })');
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: wheelPoint.x, y: wheelPoint.y, deltaX: 0, deltaY: 2200 });
    });
  }
  const before = pageCaptures.size;
  caps = capsFrom(await collectSettled('page ' + (i + 1)));
  reject(caps);
  mergeCaptures(caps);
  if (pageCaptures.size === before) stableRounds++; else stableRounds = 0;
  complete = missingPages().length === 0 && merged.size === meta.total;
  console.log('round ' + (i + 1) + ': pages=' + pageCaptures.size + '/' + expectedPages() + ' lineups=' + merged.size + '/' + meta.total + ' matched=' + [...merged.keys()].filter((key) => wanted.has(key)).length + '/' + wanted.size);
  if (stableRounds >= 4) break;
}
if (!complete) throw new Error('统计分页不完整：lineups=' + merged.size + '/' + meta.total + ' pages=' + pageCaptures.size + '/' + expectedPages() + ' 缺页=' + missingPages().join(',') + ' maxPages=' + MAX_PAGES);
const matched = [...merged.keys()].filter((key) => wanted.has(key));
const missingKeys = [...wanted.keys()].filter((key) => !merged.has(key));
const coveredRecords = matched.reduce((n, key) => n + wanted.get(key), 0);
// 只包含 API 在 minimumCount=10 口径下实际返回的完整结果；未返回的 key 不伪造统计值。
const payload = {
  source: 'datawxq.com',
  endpoint: 'https://api.datatft.com/wzwxq/lineups/search',
  fetchedAt: new Date().toISOString(),
  query: actualQuery,
  queryNote: `页面由真实鼠标事件选择${gameTypeName}和最小10场；只合并 gameType=${opts.gameType}、近7天、allPlayers 的筛选批次。`,
  ...meta,
  coverage: {
    compsRecords: comps.records.length,
    compsRosterKeys: wanted.size,
    lineupsFetched: merged.size,
    rosterKeysMatched: matched.length,
    compsRecordsCovered: coveredRecords,
    missingCompsKeys: missingKeys.length,
  },
  lineups: [...merged.values()],
};
fs.mkdirSync(path.dirname(opts.out), { recursive: true });
fs.writeFileSync(opts.out, JSON.stringify(payload, null, 1) + '\n', 'utf8');
ws.close();
killChrome();
console.log('out:', path.relative(ROOT, opts.out) || opts.out);
console.log('minimumCount:', actualQuery.minimumCount, 'version:', actualQuery.version);
console.log('lineups:', merged.size + '/' + meta.total, 'rosterKeys matched:', matched.length + '/' + wanted.size, 'records covered:', coveredRecords + '/' + comps.records.filter((r) => !r.isPreset).length);
console.log('bytes:', fs.statSync(opts.out).size);
