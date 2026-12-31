// 真实浏览器交互测试（v5）：开局禁用→方案、我的棋手、对局模式翻页/键盘/持久化、路线页各区块、棋手、查牌、抽屉、多种宽度无横向溢出、无脚本错误。
// node scripts/verify-ui.mjs          自带静态服务器测 site/dist
// node scripts/verify-ui.mjs <base>   测已部署的站点，例如 https://wanxiang.52-198-144-26.sslip.io/
// GPU=1 时开启 WebGL，检查玻璃画布真的在画、群像图慢时答案文字不等它；CHROME=<路径> 指定浏览器
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream, existsSync, openSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolveInside } from './lib/path-containment.mjs';
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/dist');
// 「我有的棋手」名单必须覆盖官方卡池全部棋手，数量跟着 cards.json 走，不写死 19 或 21。
const cardsData = JSON.parse(readFileSync(path.join(DIST, 'data/cards.json'), 'utf8'));
const cardsLords = cardsData.lords.map((x) => x.name);
const cardsSorted = [...cardsLords].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
const { FACTS } = await import(pathToFileURL(path.join(DIST, 'data/facts.js')).href);
const { ROUTES } = await import(pathToFileURL(path.join(DIST, 'data/plan.js')).href);
const { SITE, SEO, pageSchema, routeSeo, playSeo } = await import(pathToFileURL(path.join(DIST, 'data/seo.js')).href);
const { PUBLIC_SOURCES } = await import(pathToFileURL(path.join(DIST, 'data/public-sources.js')).href);
const { LIVE_STATS } = await import(pathToFileURL(path.join(DIST, 'data/datawxq-snapshot.js')).href);
const { routeCombinations, bestRouteCombination, publicLineupActions, publicLineupStats } = await import(pathToFileURL(path.join(DIST, 'data/public-matches.js')).href);
// 阵容榜的样本数/更新日期断言要和站点渲染同源，否则就是对着自己断言，永远绿（issue #21）。
const compsData = JSON.parse(readFileSync(path.join(DIST, 'data/comps.json'), 'utf8'));
const compsMeta = compsData.meta;
const compsRecords = compsData.records;
const importableRecords = [...(compsData.currentSeason?.records || []), ...compsRecords];
const retiredHeroes = Object.keys(compsMeta.retiredHeroes || {});
const publicLineupRows = PUBLIC_SOURCES.whatsYour.lineups.map((row) => ({
  ...row,
  lords: [...new Set(PUBLIC_SOURCES.whatsYour.combinations
    .filter((combination) => combination.lineup === row.name && combination.faction.split('/').every((faction) => row.faction.split('/').map((part) => part.trim()).includes(faction.trim())))
    .map((combination) => combination.lord))],
}));
const liveLineupModes = ['peak', 'grandPrix'];
const liveCommanderModes = ['commanders', 'grandPrixCommanders'];
const legacyStatsDate = (() => {
  const hit = String(FACTS.source || '').match(/(?:^|\D)(\d{8})(?=\s*读取)/);
  return hit ? `${hit[1].slice(0, 4)}-${hit[1].slice(4, 6)}-${hit[1].slice(6, 8)}` : '';
})();
const s2StatsDate = String(compsData.currentSeason?.meta?.statsFetchedAt || '').slice(0, 10);
// 抽屉里按名称排，比对的期望值也按同一次排序取，免得被 cards.json 里的原始顺序干扰
const noRoute = cardsSorted.filter((n) => !(FACTS.lords[n]?.routes || []).length);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
let server = null;
let BASE = process.argv[2];
if (!BASE) {
  server = createServer((req, res) => {
    let rel; try { rel = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); res.end(); return; }
    const rel0 = rel.endsWith('/') ? rel + 'index.html' : rel;
    const isFile = (p) => p && existsSync(p) && statSync(p).isFile();
    let file = resolveInside(DIST, rel0);
    let status = 200;
    // 和 vercel.json 的 rewrite 一致：先找文件，再找 <path>/index.html，都没有就 404.html
    if (!isFile(file) && !path.extname(rel0)) file = resolveInside(DIST, path.join(rel0, 'index.html'));
    if (!isFile(file)) { file = path.join(DIST, '404.html'); status = 404; }
    res.writeHead(status, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  BASE = `http://127.0.0.1:${server.address().port}/`;
}
const CHROME = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
const port = 9800 + Math.floor(Math.random() * 100);
const GPU = process.env.GPU === '1';
// Chrome 的 stderr 落到临时文件：起不来时能看到它自己说了什么，而不是只剩一个 TypeError。
const chromeLog = path.join(tmpdir(), 'wx-ui-chrome-' + port + '.log');
const chromeLogFd = openSync(chromeLog, 'w');
let chromeSpawnError = null;
const proc = spawn(CHROME, ['--headless=new', ...(GPU ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu']), ...(process.env.CI ? ['--no-sandbox'] : []), `--remote-debugging-port=${port}`, '--user-data-dir=' + path.join(tmpdir(), 'wx-ui-' + port), 'about:blank'], { stdio: ['ignore', 'ignore', chromeLogFd] });
// spawn 失败（ENOENT 等）时 child 会发 error 事件；不监听会让整个进程崩掉，这里记下来交给等待循环统一报错。
proc.on('error', (err) => { chromeSpawnError = err; });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chromeLogTail = () => {
  try {
    const text = readFileSync(chromeLog, 'utf8').trim();
    return text ? `Chrome 日志尾部（${chromeLog}）：\n${text.split('\n').slice(-20).join('\n')}` : `Chrome 日志为空（${chromeLog}）`;
  } catch {
    return `Chrome 日志不可读（${chromeLog}）`;
  }
};
// 等 CDP 起来：fetch 带 1s 超时；返回值不是数组、或数组里没有 page 目标都继续重试。
// 预算按时间算（默认 30s），不按次数：50 次 × 200ms 约 10s，CI 装完中文字体后 Chrome 冷启动会超，假红。
const WAIT_MS = Number(process.env.CDP_WAIT_MS) || 30000;
const waitStart = Date.now();
let info;
while (!info && Date.now() - waitStart < WAIT_MS) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 1000);
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: ac.signal })).json();
    if (Array.isArray(list) && list.some((t) => t && t.type === 'page')) info = list;
  } catch { /* 连不上 / 超时 / 非 JSON：继续重试 */ } finally { clearTimeout(timer); }
  if (!info) await sleep(200);
}
if (!info) {
  // 失败不留孤儿进程：否则每抖一次就在 CI/本地攒一个 --headless 的 Chrome。
  try { proc.kill(); } catch { /* 已经退出 */ }
  throw new Error(
    `Chrome 未就绪：${CHROME} 在 ${Math.round((Date.now() - waitStart) / 1000)}s 内未暴露 CDP（port ${port}）` +
    `\n进程退出码：${proc.exitCode === null ? '仍在运行（未退出）' : proc.exitCode}` +
    (chromeSpawnError ? `\nspawn 失败：${chromeSpawnError.message}` : '') +
    `\n${chromeLogTail()}`,
  );
}
const ws = new WebSocket(info.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = []; const bad = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) bad.push(m.params.response.status + ' ' + m.params.response.url);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result.result?.value; };
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
const size = (w, h) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 });
await size(390, 844);
const still = GPU ? '' : '?still';
// History 路由：p 以 / 开头，?still 并进查询串
const pageReady = (pathname) => {
  const archivesReady = `!document.querySelector('[data-archive-lineup], [data-archive-pending]')`;
  if (pathname === '/') return `!!document.querySelector('#ans h2') && document.querySelectorAll('.ban').length === 6 && ${archivesReady}`;
  if (pathname.startsWith('/r/')) return `!!document.querySelector('.rhero h1') && !!document.querySelector('#route-s2-context') && ${archivesReady}`;
  if (pathname.startsWith('/play/')) return `!!document.querySelector('.pstage h1')`;
  if (pathname === '/routes') return `!!document.querySelector('.rgrid .rt') && ${archivesReady}`;
  if (pathname === '/lords') return `!!document.querySelector('.lc')`;
  if (pathname === '/cards') return `!!document.querySelector('#cgrid .cd')`;
  if (pathname === '/comps') return `!!document.querySelector('#historical-comps .cp') && !!document.querySelector('#s2-comps .cp')`;
  if (pathname === '/rules') return `!!document.querySelector('.rule') && ${archivesReady}`;
  return `!!document.querySelector('#view a[href="/"]') && /(没有|找不到)这个页面/.test(document.querySelector('#view h1, #view h2')?.textContent)`;
};
const waitForPage = async (pathname, alias = pathname) => {
  const ready = `${JSON.stringify([pathname, alias])}.includes(location.pathname) && (${pageReady(pathname)})`;
  for (let attempt = 0; attempt < 150; attempt++) {
    if (await ev(ready)) return;
    await sleep(200);
  }
  const state = await ev(`JSON.stringify({ href: location.href, pathname: location.pathname, ready: ${ready}, view: document.querySelector('#view')?.textContent.trim().slice(0, 80) })`);
  throw new Error(`页面 ${pathname} 在 30 秒内没有完成渲染，当前状态 ${state}`);
};
const go = async (p, wait = 1600) => {
  const u = new URL(p, BASE);
  if (!GPU) u.searchParams.set('still', '');
  await send('Page.navigate', { url: u.href });
  await sleep(wait);
  const pathname = u.pathname.replace(/\/index\.html$/, '') || '/';
  await waitForPage(pathname, u.pathname);
};
// 旧哈希链接（#/...）也要能打开
const goHash = async (h, wait = 1600) => {
  const u = new URL(BASE + still + '#' + h);
  const expectedPath = h.startsWith('/route/') ? `/r/${h.slice('/route/'.length)}` : u.pathname;
  await send('Page.navigate', { url: u.href });
  await sleep(wait);
  await waitForPage(expectedPath);
};
const noOverflow = async () => ev(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`);
async function clickVisible(selector) {
  const point = await ev(`(() => {
    const rect = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect();
    return rect && { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  if (!point) throw new Error(`找不到要点击的控件 ${selector}`);
  await send('Input.dispatchMouseEvent', { ...point, type: 'mousePressed', button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { ...point, type: 'mouseReleased', button: 'left', clickCount: 1 });
}
const results = []; const check = (name, ok, detail = '') => results.push([ok ? 'PASS' : 'FAIL', name, detail]);
const txt = (sel) => ev(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim()`);

// ---- 阵容百分比格式（issue #20）----
// cpPct 直接从 site/dist/app.js 取源码求值：断言的实现就是渲染用的那份，不是抄一份副本。
const cpPctLine = readFileSync(path.join(DIST, 'app.js'), 'utf8').split('\n').find((l) => l.startsWith('const cpPct = '));
const cpPct = cpPctLine ? new Function(`${cpPctLine}\nreturn cpPct;`)() : (v) => `未从 app.js 提取到 cpPct（${v}）`;
check('阵容：百分比 0 写 0%', cpPct(0) === '0%', cpPct(0));
check('阵容：百分比 0.099 四舍五入到 10%', cpPct(0.099) === '10%', cpPct(0.099));
check('阵容：百分比 0.1 写 10%', cpPct(0.1) === '10%', cpPct(0.1));
check('阵容：百分比 0.999 四舍五入到 100%', cpPct(0.999) === '100%', cpPct(0.999));
check('阵容：百分比 1 写 100%', cpPct(1) === '100%', cpPct(1));
check('阵容：百分比不足 1% 保留一位小数', cpPct(0.004) === '0.4%', cpPct(0.004));

// 比对公开阵容榜实际展现字段，不给每条组合补造场次数。
const publicLineupExpected = publicLineupRows.slice(0, 10);
const noSourceLabels = () => ev(`!['whatsyour.fun', '万象棋知识库', 'datawxq'].some(label => document.body.innerText.toLowerCase().includes(label))`);
async function checkLineupActions(label, selector, expected) {
  const actual = await ev(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), (row) => {
    const actions = row.querySelector('.lineup-actions');
    const copy = actions?.querySelector('[data-copy]');
    const guide = actions?.querySelector('a');
    return {
      code: copy?.dataset.copy || null,
      retired: copy?.hasAttribute('data-retired') || false,
      missingCode: [...(actions?.querySelectorAll('button[disabled]') || [])].some((button) => button.textContent.trim() === '暂未匹配阵容码' && button.title.includes('英雄名单完全一致')),
      guideUrl: guide?.getAttribute('href') || null,
      routeId: guide?.dataset.r || null,
      guideText: guide?.textContent.trim(),
      external: guide?.target === '_blank' && guide.rel.split(' ').includes('noreferrer'),
      missingGuide: [...(actions?.querySelectorAll('button[disabled]') || [])].some((button) => button.textContent.trim() === '暂无打法'),
    };
  })`);
  check(`${label}：阵容码状态与打法入口匹配当前条目`, actual?.length === expected.length && actual.every((row, i) => {
    const want = publicLineupActions(expected[i], { records: importableRecords, routes: ROUTES, retiredHeroes });
    return row.code === want.code && (want.code ? row.retired === want.retired && !row.missingCode : row.missingCode) &&
      row.guideUrl === want.guideUrl && row.routeId === (want.route?.id || null) &&
      (want.guideUrl ? row.guideText === '怎么打' && (!!want.route || row.external) : row.missingGuide);
  }));
  check(`${label}：复制码来自英雄完整一致的真实记录，缺码条目禁用复制`, actual?.length === expected.length && actual.every((row, i) => {
    if (!row.code) return row.missingCode;
    const lineup = expected[i];
    const roster = new Set(lineup.heroes);
    return importableRecords.some((record) => String(record.code) === row.code &&
      new Set(record.heroes).size === roster.size && record.heroes.every((hero) => roster.has(hero)) &&
      (!lineup.lords.length || !record.lords?.length || lineup.lords.some((lord) => record.lords.includes(lord))));
  }));
  const uncodeableIndex = expected.findIndex((lineup) => !publicLineupActions(lineup, { records: importableRecords, routes: ROUTES, retiredHeroes }).code);
  if (uncodeableIndex >= 0) check(`${label}：无可信码条目不会把短键或 URL 填进复制按钮`, actual[uncodeableIndex].code === null && actual[uncodeableIndex].missingCode);
}
async function checkLineupStats(label, selector, expected) {
  const actual = await ev(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), (row) =>
    Array.from(row.querySelectorAll('.lineup-history-row'), (snapshot) => ({
      key: snapshot.dataset.lineupStats,
      date: snapshot.dataset.statsDate,
      label: snapshot.querySelector('.lineup-history-label')?.textContent.trim() || '',
      games: snapshot.querySelector('[data-stat=games]')?.textContent.trim(),
      average: snapshot.querySelector('[data-stat=average]')?.textContent.trim(),
      win: snapshot.querySelector('[data-stat=win]')?.textContent.trim() || null,
      top3: snapshot.querySelector('[data-stat=top3]')?.textContent.trim() || null,
    })))`);
  const snapshots = expected.map((lineup) => {
    const stats = publicLineupStats(lineup, { historyRecords: compsRecords, s2Records: compsData.currentSeason?.records || [] });
    const heroes = new Set(lineup.heroes);
    for (const mode of liveLineupModes) {
      const matches = LIVE_STATS[mode].filter((row) => {
        const roster = new Set(row.heroes);
        return heroes.size > 0 && roster.size === heroes.size && [...heroes].every((hero) => roster.has(hero)) &&
          (!lineup.lords?.length || !row.commanders?.length || row.commanders.some(({ name }) => lineup.lords.includes(name)));
      });
      if (matches.length === 1) {
        const { count, avg, first, top3 } = matches[0];
        stats[mode] = { games: count, average: avg, win: first, top3 };
      }
    }
    return stats;
  });
  const metadata = { history: compsMeta, s2: compsData.currentSeason?.meta, peak: LIVE_STATS.meta.peak, grandPrix: LIVE_STATS.meta.grandPrix };
  const labels = { history: '历史阵容组', s2: 'S2 阵容组', peak: metadata.peak.mode + '实测阵容组', grandPrix: metadata.grandPrix.mode + '实测阵容组' };
  check(`${label}：仅附加精确匹配的独立快照、日期与对局指标`, actual?.length === expected.length && actual.every((rows, i) => {
    const keys = [...liveLineupModes, 's2', 'history'].filter((key) => snapshots[i][key]);
    return rows.length === keys.length && rows.every((row, j) => {
      const key = keys[j];
      const stats = snapshots[i][key];
      const meta = metadata[key];
      const date = meta?.snapshotDate || String(meta?.statsFetchedAt || '').slice(0, 10);
      return row.key === key && row.date === date && row.label.includes(date) && row.label.includes(labels[key]) &&
        (meta?.statsScope !== 'allPlayers' || row.label.includes('全服')) &&
        (!meta?.version || row.label.includes(meta.version)) &&
        (meta?.windowDays ? row.label.includes(`近 ${meta.windowDays} 天`) : !/近 \d+ 天/.test(row.label)) &&
        row.games === stats.games.toLocaleString() && row.average === stats.average.toFixed(2) &&
        row.win === (stats.win == null ? null : cpPct(stats.win)) && row.top3 === (stats.top3 == null ? null : cpPct(stats.top3));
    });
  }));
  const bothIndex = snapshots.findIndex((snapshot) => snapshot.history && snapshot.s2);
  if (bothIndex >= 0) check(`${label}：同一卡片的 S2 与旧历史快照同时保留各自日期`, actual?.[bothIndex]?.filter((row) => row.key === 's2' || row.key === 'history').length === 2 &&
    actual[bothIndex].find((row) => row.key === 'history')?.date === String(compsMeta.statsFetchedAt).slice(0, 10) &&
    actual[bothIndex].find((row) => row.key === 's2')?.date === s2StatsDate);
  const duplicateIndex = expected.findIndex((lineup, index) => {
    if (!snapshots[index].history) return false;
    const heroes = new Set(lineup.heroes);
    const records = compsRecords.filter((record) => record.st && heroes.size > 0 &&
      new Set(record.heroes).size === heroes.size && record.heroes.every((hero) => heroes.has(hero)) &&
      (!lineup.lords?.length || !record.lords?.length || lineup.lords.some((lord) => record.lords.includes(lord))));
    return records.length > 1 && records.every((record) => record.rosterKey === records[0].rosterKey && record.st.n === records[0].st.n) && records[0].st.n > 0;
  });
  if (duplicateIndex >= 0) {
    const heroes = new Set(expected[duplicateIndex].heroes);
    const record = compsRecords.find((item) => item.st && new Set(item.heroes).size === heroes.size && item.heroes.every((hero) => heroes.has(hero)) &&
      (!expected[duplicateIndex].lords?.length || !item.lords?.length || expected[duplicateIndex].lords.some((lord) => item.lords.includes(lord))));
    const rows = actual[duplicateIndex]?.filter((row) => row.key === 'history') || [];
    check(`${label}：同一阵容多个码只展示一次原始场次`, rows.length === 1 && rows[0].games === record.st.n.toLocaleString(), JSON.stringify({ originalGames: record.st.n, shown: rows[0]?.games }));
  }
}
async function clickAndCheckPublicCopy(label, selector, expected) {
  const index = expected.findIndex((lineup) => publicLineupActions(lineup, { records: importableRecords, routes: ROUTES, retiredHeroes }).code);
  if (index < 0) {
    check(`${label}：无匹配阵容码时没有可用复制按钮`, await ev(`
      [...document.querySelectorAll(${JSON.stringify(selector)})].every((row) => !row.querySelector('.lineup-actions [data-copy]:not(:disabled)'))`));
    return;
  }
  const button = await ev(`document.querySelectorAll(${JSON.stringify(selector)})[${index}]?.querySelector('.lineup-actions [data-copy]')?.dataset.copy`);
  const copied = await ev(`(async () => {
    window.__copied = null;
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => { window.__copied = value; } } }); } catch {}
    const button = document.querySelectorAll(${JSON.stringify(selector)})[${index}]?.querySelector('.lineup-actions [data-copy]');
    button?.click();
    await new Promise((resolve) => setTimeout(resolve, 250));
    return { value: window.__copied, text: button?.textContent.trim(), toast: document.querySelector('#toast')?.textContent };
  })()`);
  const want = publicLineupActions(expected[index], { records: importableRecords, routes: ROUTES, retiredHeroes }).code;
  check(`${label}：点击复制写入已核验阵容码并提示完成`, button === want && copied?.value === want && copied.text === '已复制' && copied.toast?.includes('阵容码已复制'), JSON.stringify({ want, copied }));
}
async function clickAndCheckLocalGuide(label, selector, expected) {
  const index = expected.findIndex((lineup) => publicLineupActions(lineup, { records: importableRecords, routes: ROUTES, retiredHeroes }).route);
  if (index < 0) return check(`${label}：当前没有本地路线可点开`, true);
  const route = publicLineupActions(expected[index], { records: importableRecords, routes: ROUTES, retiredHeroes }).route;
  await ev(`document.querySelectorAll(${JSON.stringify(selector)})[${index}]?.querySelector('.lineup-actions [data-r]')?.click()`);
  await sleep(600);
  const pathNow = await ev('location.pathname');
  check(`${label}：点击「怎么打」打开匹配的本地路线`, pathNow === `/r/${route.id}` && await ev(`!!document.querySelector('.rhero')`), pathNow);
  await go('/comps', 700);
}
async function checkPublicLineupRanking(page, expected) {
  check(`${page}：公开阵容榜字段、顺序与快照日期`, await ev(`(() => {
    const expected = ${JSON.stringify(expected)};
    const section = document.querySelector('#public-popular');
    if (section?.querySelector('h2')?.textContent !== '公开阵容榜' || !section.querySelector('.hdr p').textContent.includes(${JSON.stringify(PUBLIC_SOURCES.meta.whatsYour.snapshotDate)})) return false;
    const rows = [...section.querySelectorAll('.public-lineup')];
    return rows.length === expected.length && rows.every((row, i) => {
      const want = expected[i];
      const values = [...row.querySelectorAll(':scope > .rs2stats span')].map((node) => node.textContent.trim());
      return row.dataset.lineup === want.name && JSON.stringify(values) === JSON.stringify([
        '份额 ' + want.sharePct.toFixed(1) + '%', '登顶 ' + want.firstPct.toFixed(1) + '%', '前三 ' + want.top3Pct.toFixed(1) + '%',
      ]);
    });
  })()`));
}
async function checkWikiLineupRanking(page, expected) {
  const { capturedAt, collectedLineupCount, lineupCount } = PUBLIC_SOURCES.meta.wxqWiki;
  const actual = await ev(`(() => {
    const section = document.querySelector('#wiki-lineups');
    return {
      title: section?.querySelector('h2')?.textContent.trim(),
      header: section?.querySelector('.hdr p')?.textContent.trim() || '',
      rows: [...(section?.querySelectorAll('.wiki-lineup') || [])].map((row) => ({
        key: row.dataset.wikiKey,
        stats: [...row.querySelectorAll(':scope > .rs2stats span')].map((node) => node.textContent.trim()),
      })),
    };
  })()`);
  check(`${page}：社区阵容榜显示采集日期、使用量和评价`, actual?.title === '社区阵容榜' &&
    actual.header.includes(`公开列表采集于 ${capturedAt.slice(0, 10)}`) && actual.header.includes(`已收录 ${collectedLineupCount} / ${lineupCount} 套`) &&
    actual.rows.length === expected.length && actual.rows.every(({ key, stats }, i) => {
      const row = expected[i];
      const uses = row.uses >= 10000 ? `${(row.uses / 10000).toFixed(row.uses >= 1e6 ? 0 : 1)} 万` : row.uses.toLocaleString();
      return key === row.key && JSON.stringify(stats) === JSON.stringify([
        `社区使用 约 ${uses} 次`, `玩家评分 ${row.score?.toFixed(1) ?? '待评分'}`, `赞 ${row.likes?.toLocaleString() ?? '—'}`,
      ]);
    }));
}
async function checkMoreLineups(page) {
  for (const [board, section, total] of [
    ['public', 'public-popular', PUBLIC_SOURCES.whatsYour.lineups.length],
    ['wiki', 'wiki-lineups', PUBLIC_SOURCES.wxqWiki.lineups.length],
  ]) {
    const actual = await ev(`(() => {
      const link = document.querySelector(${JSON.stringify(`#${section} .hdr a[data-board-more="${board}"]`)});
      return link && { href: link.getAttribute('href'), text: link.textContent.trim() };
    })()`);
    check(`${page}：${board === 'public' ? '公开榜' : '社区榜'}可直达完整列表`,
      actual?.href === `/comps#${section}` && actual.text.includes('查看全部') && actual.text.includes(String(total)), JSON.stringify(actual));
  }
}
async function checkLineupBoardLanding(label, sectionId, cardClass, total) {
  const started = await ev(`(() => {
    const section = document.getElementById(${JSON.stringify(sectionId)});
    section?.querySelector('a[data-board-more]')?.click();
    return location.pathname === '/comps';
  })()`);
  if (started) await waitForPage('/comps');
  let headingVisible = false;
  for (let attempt = 0; started && attempt < 30 && !headingVisible; attempt++) {
    headingVisible = await ev(`(() => {
      const rect = document.getElementById(${JSON.stringify(sectionId)})?.querySelector('h2')?.getBoundingClientRect();
      return !!rect && rect.bottom < innerHeight && rect.bottom > 0;
    })()`);
    if (!headingVisible) await sleep(100);
  }
  const landing = await ev(`(() => {
    const section = document.getElementById(${JSON.stringify(sectionId)});
    return {
      hash: location.hash,
      cards: section?.querySelectorAll(${JSON.stringify(`.${cardClass}:not([hidden])`)}).length,
      headingVisible: (() => { const rect = section?.querySelector('h2')?.getBoundingClientRect(); return !!rect && rect.bottom < innerHeight && rect.bottom > 0; })(),
      shown: section && !section.hidden,
    };
  })()`);
  check(label, started && landing?.hash === '#' + sectionId && landing.cards === total && landing.headingVisible && landing.shown, JSON.stringify(landing));
}
async function checkPublicSources(page) {
  await checkPublicLineupRanking(page, publicLineupExpected);
  await checkLineupActions(`${page}公开榜`, '#public-popular .public-lineup', publicLineupExpected);
  await checkLineupStats(`${page}公开榜`, '#public-popular .public-lineup', publicLineupExpected);
  if (page === '开局') {
    await checkWikiLineupRanking(page, PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10));
    await checkLineupActions('开局社区榜', '#wiki-lineups .wiki-lineup', PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10));
    await checkLineupStats('开局社区榜', '#wiki-lineups .wiki-lineup', PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10));
    await clickAndCheckPublicCopy('开局公开榜', '#public-popular .public-lineup', publicLineupExpected);
    await clickAndCheckPublicCopy('开局社区榜', '#wiki-lineups .wiki-lineup', PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10));
  }
  check(`${page}：界面保留数据日期并清理来源品牌`, await noSourceLabels());
}

// ---- 开局 ----
const observeAnswerChildren = () => ev(`(() => {
  const answer = document.querySelector('#ans');
  const children = [...answer.children];
  let changes = 0;
  const observer = new MutationObserver((records) => { changes += records.length; });
  observer.observe(answer, { childList: true });
  window.__answerChildChanges = () => {
    changes += observer.takeRecords().length;
    observer.disconnect();
    return { changes, sameChildren: answer.children.length === children.length &&
      children.every((child, i) => answer.children[i] === child) };
  };
})()`);
const delayedCompsUrl = new URL('/data/comps.json', BASE).href;
const heldCompsRequests = new Set();
const delayCompsRequest = (event) => {
  const message = JSON.parse(event.data);
  if (message.method !== 'Fetch.requestPaused' || message.params.request.url !== delayedCompsUrl) return;
  heldCompsRequests.add(message.params.requestId);
};
ws.addEventListener('message', delayCompsRequest);
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Fetch.enable', { patterns: [{ urlPattern: delayedCompsUrl }] });
try {
  const delayUrl = new URL('/?delay-history=1', BASE);
  if (!GPU) delayUrl.searchParams.set('still', '');
  await send('Page.navigate', { url: delayUrl.href });
  // 请求保持挂起，直到完成一次禁用切换。验证交互顺序，不比较被测机器的启动耗时。
  const delayedBan = '大河流域';
  const expectedAnswer = ROUTES.find((route) => route.id === FACTS.bans[delayedBan][0].id)?.name;
  let selection = null;
  for (let attempt = 0; attempt < 50 && !selection; attempt++) {
    if (heldCompsRequests.size) selection = await ev(`(() => {
      if (!new URLSearchParams(location.search).has('delay-history')) return null;
      const radio = document.querySelector('.ban[data-ban=${JSON.stringify(delayedBan)}] input');
      const pending = document.querySelector('[data-archive-lineup]')?.textContent.includes('正在匹配阵容码');
      if (!radio || !pending) return null;
      const previous = document.querySelector('#ans h2')?.textContent;
      radio.click();
      return {
        previous,
        answer: document.querySelector('#ans h2')?.textContent,
        checked: radio.checked,
        ban: new URLSearchParams(location.search).get('ban'),
        pending: !!document.querySelector('[data-archive-lineup]')?.textContent.includes('正在匹配阵容码'),
      };
    })()`);
    if (!selection) await sleep(100);
  }
  check('开局：历史档案挂起时仍可切换禁用并更新推荐', !!selection && selection.checked && selection.ban === delayedBan &&
    selection.answer === expectedAnswer && selection.previous !== selection.answer && selection.pending,
  JSON.stringify({ requests: heldCompsRequests.size, selection }));
} finally {
  for (const requestId of heldCompsRequests) await send('Fetch.continueRequest', { requestId });
  await send('Fetch.disable');
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  ws.removeEventListener('message', delayCompsRequest);
}
await waitForPage('/');
await ev(`localStorage.clear()`); await go('/');
check('开局：5 个禁用 + 还没看到', await ev(`document.querySelectorAll('.ban').length`) === 6);
check('开局：默认「还没看到」并直接给方案', await ev(`document.querySelector('[data-ban="未知"]').classList.contains('on')`) && (await txt('#ans h2')) === '大河开团射');
const nextBan = await ev(`(() => {
  const radios = [...document.querySelectorAll('.bans input[name="ban"]')];
  const selected = radios.findIndex((radio) => radio.checked);
  if (radios.length !== 6 || selected < 0 || !radios.every((radio) => radio.type === 'radio' && radio.labels.length)) return null;
  radios[selected].focus();
  return radios[(selected - 1 + radios.length) % radios.length].value;
})()`);
await sleep(650);
const keyboardRoute = ROUTES.find((route) => route.id === FACTS.bans[nextBan]?.[0]?.id);
const keyboardLord = keyboardRoute?.lords[0];
const keyboardArt = FACTS.lords[keyboardLord]?.img;
const keyboardVisual = await ev(`(() => {
  const stage = document.querySelector('#stage');
  const still = stage?.querySelector('img.still');
  if (still) return { kind: 'still', src: still.src };
  const canvas = stage?.querySelector('canvas#gl');
  const gl = canvas?.getContext('webgl2');
  if (!gl) return { kind: 'missing', src: null };
  const nativeTexImage2D = gl.texImage2D.bind(gl);
  const uploads = [];
  try {
    gl.texImage2D = (...args) => {
      const source = args.at(-1);
      if (source instanceof HTMLCanvasElement && source !== canvas && gl.getParameter(gl.ACTIVE_TEXTURE) === gl.TEXTURE1) {
        try { uploads.push(source.toDataURL()); } catch { uploads.push(''); }
      }
      return nativeTexImage2D(...args);
    };
  } catch { return { kind: 'unhooked', src: null }; }
  if (gl.texImage2D === nativeTexImage2D) return { kind: 'unhooked', src: null };
  window.__keyboardArtUploads = uploads;
  return { kind: 'canvas', count: uploads.length };
})()`);
if (nextBan) {
  const arrow = { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 };
  await send('Input.dispatchKeyEvent', { ...arrow, type: 'keyDown' });
  await send('Input.dispatchKeyEvent', { ...arrow, type: 'keyUp' });
}
await sleep(650);
check('开局：方向键切换禁用后更新推荐并保留可见焦点', !!keyboardRoute && await ev(`(() => {
  const checked = [...document.querySelectorAll('.bans input[name="ban"]:checked')];
  const radio = checked[0];
  const label = radio?.closest('.ban');
  const rect = label?.getBoundingClientRect();
  return checked.length === 1 && radio === document.activeElement && radio.matches(':focus-visible') &&
    radio.value === ${JSON.stringify(nextBan)} && rect.top >= document.querySelector('#bar').getBoundingClientRect().bottom &&
    rect.bottom <= innerHeight &&
    label.classList.contains('on') && document.querySelectorAll('.ban.on').length === 1 &&
    new URLSearchParams(location.search).get('ban') === radio.value &&
    document.querySelector('#ans h2')?.textContent === ${JSON.stringify(keyboardRoute.name)} &&
    document.querySelector('#ans .for b')?.textContent === ${JSON.stringify(keyboardLord)};
})()`), nextBan);
if (keyboardVisual.kind === 'still') check('开局：方向键切换禁用后静态插画同步到推荐棋手', !!keyboardArt && await ev(`
  document.querySelector('#stage img.still')?.src === new URL(${JSON.stringify(keyboardArt)}, location.origin).href`), keyboardLord);
else if (keyboardVisual.kind === 'canvas') {
  const firstArt = await ev(`(() => {
    const uploads = window.__keyboardArtUploads || [];
    if (uploads.length <= ${keyboardVisual.count}) return false;
    window.__keyboardArtFirst = uploads.at(-1);
    return Boolean(window.__keyboardArtFirst);
  })()`);
  check('开局：方向键切换禁用后棋手插画有 Canvas 图层上传', firstArt, JSON.stringify({ countBefore: keyboardVisual.count }));
  const nextCanvasBan = await ev(`(() => {
    const radios = [...document.querySelectorAll('.bans input[name="ban"]')];
    const selected = radios.findIndex((radio) => radio.checked);
    return radios[(selected + 1) % radios.length]?.value || null;
  })()`);
  if (nextCanvasBan) {
    const arrowRight = { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 };
    await send('Input.dispatchKeyEvent', { ...arrowRight, type: 'keyDown' });
    await send('Input.dispatchKeyEvent', { ...arrowRight, type: 'keyUp' });
    let changedArt = false;
    for (let attempt = 0; attempt < 30 && !changedArt; attempt++) {
      changedArt = await ev(`(() => {
        const uploads = window.__keyboardArtUploads || [];
        if (!uploads.length) return false;
        const latest = uploads.at(-1);
        return Boolean(latest && latest !== window.__keyboardArtFirst);
      })()`);
      if (!changedArt) await sleep(100);
    }
    check('开局：方向键切换到不同路线时 Canvas 插画同步变化', !!nextCanvasBan && changedArt, nextCanvasBan);
  }
} else check('开局：静态或 Canvas 插画层可用', keyboardVisual.kind === 'unhooked', keyboardVisual.kind);
await go('/', 500);
await observeAnswerChildren();
await clickVisible('[data-ban="未知"]'); await sleep(650);
const repeatedAnswerView = await ev(`(() => {
  const selected = document.querySelector('.bans input[name="ban"]:checked');
  const button = document.querySelector('#ans .acts .btn.go');
  return {
    ...window.__answerChildChanges(),
    selected: selected?.value,
    startTop: button?.getBoundingClientRect().top ?? -1,
    startBottom: button?.getBoundingClientRect().bottom ?? Infinity,
    barBottom: document.querySelector('#bar').getBoundingClientRect().bottom,
    height: innerHeight,
  };
})()`);
check('开局：鼠标重复点击已选禁用时滚到开始按钮且保留现有推荐', repeatedAnswerView?.selected === '未知' &&
  repeatedAnswerView.changes === 0 && repeatedAnswerView.sameChildren && repeatedAnswerView.startTop >= repeatedAnswerView.barBottom &&
  repeatedAnswerView.startBottom <= repeatedAnswerView.height, JSON.stringify(repeatedAnswerView));
await go('/', 500);
await observeAnswerChildren();
await clickVisible('[data-ban="三分之地"]'); await sleep(500);
const changedAnswer = await ev('window.__answerChildChanges()');
check('开局：鼠标换选禁用只更新一次推荐', changedAnswer?.changes === 1 && !changedAnswer.sameChildren, JSON.stringify(changedAnswer));
check('开局：禁三分 → 香香 · 大河开团射', (await txt('#ans .for b')) === '香香' && (await txt('#ans h2')) === '大河开团射', await txt('#ans h2'));
const answerView = await ev(`(() => { const answer = document.querySelector('#ans'); const title = answer.querySelector('h2'); const button = answer.querySelector('.acts .btn.go'); return { top: title.getBoundingClientRect().top, barBottom: document.querySelector('#bar').getBoundingClientRect().bottom, startBottom: button.getBoundingClientRect().bottom, height: innerHeight, text: answer.querySelector('.share').textContent }; })()`);
check('开局：手机选禁用后滚到推荐，首屏能看到开始按钮', answerView.top >= answerView.barBottom - 1 && answerView.top < answerView.height && answerView.startBottom <= answerView.height, JSON.stringify(answerView));
check('开局：解释默认首推的攻略顺序和棋手适配理由', answerView.text.includes('按本局禁用对应的攻略顺序推荐') && answerView.text.includes('低阶英雄越多，弩炮越强') && answerView.text.includes('组合成绩供参考'));
await size(1440, 900);
await ev('window.scrollTo(0, 0)');
await clickVisible('.ban:not(.none):nth-of-type(1)'); await sleep(500);
const desktopAnswerView = await ev('(() => { const button = document.querySelector("#ans .acts .btn.go"); return { top: button.getBoundingClientRect().top, bottom: button.getBoundingClientRect().bottom, barBottom: document.querySelector("#bar").getBoundingClientRect().bottom, height: innerHeight, scrollY }; })()');
check('开局：电脑端轻微滚动后能看到开始对局', desktopAnswerView.scrollY > 0 && desktopAnswerView.scrollY < 500 && desktopAnswerView.top >= desktopAnswerView.barBottom && desktopAnswerView.bottom <= desktopAnswerView.height, JSON.stringify(desktopAnswerView));
await size(1180, 760);
await ev('window.scrollTo(0, 0)');
await clickVisible('.ban:not(.none):nth-of-type(2)'); await sleep(500);
const shortDesktopAnswerView = await ev('(() => { const button = document.querySelector("#ans .acts .btn.go"); return { top: button.getBoundingClientRect().top, bottom: button.getBoundingClientRect().bottom, barBottom: document.querySelector("#bar").getBoundingClientRect().bottom, height: innerHeight, scrollY }; })()');
check('开局：较矮电脑视口轻微滚动后能看到开始对局', shortDesktopAnswerView.scrollY > 0 && shortDesktopAnswerView.scrollY < 500 && shortDesktopAnswerView.top >= shortDesktopAnswerView.barBottom && shortDesktopAnswerView.bottom <= shortDesktopAnswerView.height, JSON.stringify(shortDesktopAnswerView));
await size(390, 844);
await ev('window.scrollTo(0, 0)');
await ev('[...document.querySelectorAll(".ban")].find((button) => button.dataset.ban === "三分之地").click()'); await sleep(500);
const openingRoute = ROUTES.find((route) => route.id === 'kaituan');
const openingLord = await txt('#ans .for b');
const openingKaituanStats = bestRouteCombination(openingRoute, openingLord, PUBLIC_SOURCES);
check('开局：当前名次来自已匹配的棋手 × 阵容组合或明确待匹配', openingKaituanStats ? (await txt('#ans .src')).includes(PUBLIC_SOURCES.meta.whatsYour.snapshotDate) && (await txt('#ans .rnum')) === openingKaituanStats.avg.toFixed(2) : (await ev(`document.querySelector('#ans').textContent.includes('公开榜单暂无匹配')`)));
check('开局：未补造场次且标明巅峰赛窗口', !/\d[\d,]* 局/.test(await ev(`document.querySelector('#ans').textContent`)) && (await txt('#ans .share')).includes(PUBLIC_SOURCES.meta.whatsYour.startDate));
check('开局：地址记住禁用（可分享）', decodeURIComponent(await ev('location.search')) === '?ban=三分之地');
await ev(`document.querySelector('[data-ban="大河流域"]').click()`); await sleep(500);
check('开局：禁大河仍遵循手工禁用路线规则', (await txt('#ans h2')).length > 0 && !!(await txt('#ans .for b')));
const selectedRouteName = await txt('#ans h2');
const selectedRoute = ROUTES.find((route) => route.name === selectedRouteName);
const selectedStats = selectedRoute && bestRouteCombination(selectedRoute, await txt('#ans .for b'), PUBLIC_SOURCES);
check('开局：无精确匹配时明确显示待匹配或展示当前组合', selectedStats
  ? (await txt('#ans .rnum')) === selectedStats.avg.toFixed(2)
  : !!selectedRoute && await ev(`!!document.querySelector('#ans .public-missing') && !document.querySelector('#ans .rnum')`));
await ev(`document.querySelector('[data-ban="河洛"]').click()`); await sleep(500);
check('开局：备选 3 条', await ev(`document.querySelectorAll('#ans .alt').length`) === 3);
check('开局：开始对局带上棋手', (await ev(`document.querySelector('#ans .btn.go').getAttribute('href')`)).includes('/play/kaituan?lord='));
check('开局：十套路线不再按旧版统计分档', await ev(`document.querySelectorAll('.rgrid .rt').length === 10 && document.querySelectorAll('.tgroup').length === 0`));
await checkPublicSources('开局');
await checkMoreLineups('开局');
await checkLineupBoardLanding('开局：点击公开榜入口定位完整榜单', 'public-popular', 'public-lineup', PUBLIC_SOURCES.whatsYour.lineups.length);
await go('/');
await checkLineupBoardLanding('开局：点击社区榜入口定位完整榜单', 'wiki-lineups', 'wiki-lineup', PUBLIC_SOURCES.wxqWiki.lineups.length);
await go('/');
for (const mode of liveLineupModes.filter((key) => LIVE_STATS[key]?.length)) {
  const meta = LIVE_STATS.meta[mode];
  const expected = LIVE_STATS[mode].slice(0, 6).map(({ key, gear }) => ({
    key,
    mode,
    gear: (gear || []).map(({ hero, items }) => ({ hero, items })),
  }));
  const actual = await ev(`(() => {
    const section = document.querySelector('#live-popular');
    const button = section?.querySelector('[data-popular-mode="${mode}"]');
    if (!button) return null;
    button.click();
    return {
      pressed: [...section.querySelectorAll('[data-popular-mode][aria-pressed="true"]')].map((el) => el.dataset.popularMode),
      label: button.textContent,
      summary: section.querySelector('#home-live-summary')?.textContent || '',
      href: section.querySelector('[data-popular-all]')?.getAttribute('href'),
      cards: [...section.querySelectorAll('#home-live-cards .live-cp:not([hidden])')].map((card) => ({
        key: card.dataset.rosterKey,
        mode: card.dataset.liveMode,
        gear: [...card.querySelectorAll('.cp-gear-row')].map((unit) => ({
          hero: unit.querySelector('.cp-gear-hero')?.textContent.trim(),
          items: [...unit.querySelectorAll('.sm-item')].map((item) => item.textContent.trim()),
        })),
      })),
    };
  })()`);
  check(`开局：切到${meta.mode}后展示该快照的热门阵容与推荐装备`, actual?.pressed.length === 1 && actual.pressed[0] === mode &&
    actual.label.includes(meta.mode) && actual.label.includes(meta.snapshotDate) && actual.summary.includes(meta.snapshotDate) &&
    actual.summary.includes(`近 ${meta.windowDays} 天`) && actual.href === `/comps?mode=${mode}#comp-search` &&
    JSON.stringify(actual.cards) === JSON.stringify(expected));
}
if (LIVE_STATS.grandPrix?.length) {
  await go('/comps', 500);
  await ev(`document.querySelector('[data-nav="home"]').click()`);
  await waitForPage('/');
  const fromHome = await ev(`(() => {
    document.querySelector('[data-popular-mode="grandPrix"]')?.click();
    document.querySelector('[data-popular-all]')?.click();
    return location.pathname === '/comps';
  })()`);
  const matchesGrandPrix = () => ev(`(() => {
    const cards = [...document.querySelectorAll('#live-comps .live-cp:not([hidden])')];
    return new URLSearchParams(location.search).get('mode') === 'grandPrix' && location.hash === '#comp-search' &&
      !!document.querySelector('#comp-search') &&
      document.querySelector('#live-mode-tabs [aria-pressed="true"]')?.dataset.liveMode === 'grandPrix' &&
      cards.length === ${LIVE_STATS.grandPrix.length} && cards.every((card) => card.dataset.liveMode === 'grandPrix') &&
      cards[0]?.dataset.rosterKey === ${JSON.stringify(LIVE_STATS.grandPrix[0].key)};
  })()`);
  if (fromHome) await waitForPage('/comps');
  check('开局：万象大赛全榜入口保留赛制并显示首条对应阵容', fromHome && await matchesGrandPrix());
  if (fromHome) {
    await ev('history.back()');
    await waitForPage('/');
    await ev('history.back()');
    await waitForPage('/comps');
    check('阵容：从万象大赛全榜后退两次，默认阵容页恢复巅峰赛', await ev(`(() => {
      const cards = [...document.querySelectorAll('#live-comps .live-cp:not([hidden])')];
      return !new URLSearchParams(location.search).has('mode') && !location.hash &&
        document.querySelector('#live-mode-tabs [aria-pressed="true"]')?.dataset.liveMode === 'peak' &&
        cards.length === ${LIVE_STATS.peak.length} && cards.every((card) => card.dataset.liveMode === 'peak');
    })()`));
    await go('/comps?mode=grandPrix#comp-search', 500);
    check('阵容：直接打开带赛制的链接时保留万象大赛筛选', await matchesGrandPrix());
  }
  await go('/?ban=河洛', 500);
}
await ev(`document.querySelector('[data-popular-mode="peak"]')?.click()`);
check('开局：手机无横向溢出', await noOverflow());
// 我的棋手
await ev(`document.querySelector('[data-owned]').click()`); await sleep(300);
check(`我的棋手：抽屉 ${cardsLords.length} 个（= 官方卡池全量）`, await ev(`document.querySelectorAll('[data-own]').length`) === cardsLords.length);
const picked = await ev(`[...document.querySelectorAll('[data-own]')].map(b => b.dataset.own)`);
check('我的棋手：名单与 cards.json 的 lords 完全一致', JSON.stringify(picked) === JSON.stringify(cardsSorted), picked.join(' '));
const naText = await ev(`[...document.querySelectorAll('[data-own][disabled]')].map(b => b.dataset.own + (b.textContent.includes('暂无法推荐') ? '' : '!'))`);
check(`我的棋手：无路线的 ${noRoute.length} 个置灰并标注暂无法推荐`, JSON.stringify(naText) === JSON.stringify(noRoute), naText.join(' '));
await ev(`['嬴律','明先生'].forEach(n => document.querySelector('[data-own="'+n+'"]').click())`);
await ev(`document.querySelector('#sheet [data-close].btn').click()`); await sleep(600);
check('我的棋手：禁河洛时跳过孙小宾', (await txt('#ans .for b')) !== '孙小宾' && ['嬴律', '明先生'].includes(await txt('#ans .for b')), await txt('#ans .for b'));
check('我的棋手：说明首推优先使用已拥有的适配棋手', (await txt('#ans .share')).includes('优先使用你拥有的适配棋手'));
await ev(`localStorage.setItem('wx.owned', JSON.stringify(['玉环']))`);
await go('/?ban=' + encodeURIComponent('三分之地'), 300);
check('我的棋手：可从预设候选之外找到能用的玉环路线', await ev(`(() => {
  const start = document.querySelector('#ans a.btn.go');
  return document.querySelector('#ans .for b')?.textContent === '玉环' && new URL(start.href).pathname === '/play/yuhuan' && !document.querySelector('#ans .alt');
})()`));
await go('/?ban=' + encodeURIComponent('河洛'), 300);
check('我的棋手：禁用导致无匹配时提示修改棋手，避免直接开局', await ev(`document.querySelector('#ans h2')?.textContent === '没有适配路线' &&
  !!document.querySelector('#ans [data-owned]') && !document.querySelector('#ans a[href^="/play/"]')`));
await ev(`localStorage.removeItem('wx.owned')`);

// ---- 路线 ----
await goHash('/route/kaituan');
check('旧链接 #/route/ 跳到 /r/', (await ev(`location.pathname`)) === '/r/kaituan', await ev(`location.pathname`));
await go('/r/lvbu');
const routeLvbu = ROUTES.find((route) => route.id === 'lvbu');
const routeLvbuStats = bestRouteCombination(routeLvbu, routeLvbu.lords[0], PUBLIC_SOURCES);
check('路线：当前数值按公开匹配或明确待匹配', routeLvbuStats
  ? (await txt('.rhero .rnum')) === routeLvbuStats.avg.toFixed(2)
  : await ev(`!!document.querySelector('.rhero .public-missing') && !document.querySelector('.rhero .rnum')`));
check('路线：历史统计收进折叠存档', (await ev(`document.querySelector('#route-history').textContent`)).includes(legacyStatsDate) && !(await ev(`document.querySelector('#route-history').open`)));
check('路线：成型样本明确标记历史', (await ev(`document.querySelector('.facts').textContent`)).includes('历史成型样本'));
check('路线：打之前看 4 项', await ev(`document.querySelectorAll('.facts .fact').length`) === 4);
check('路线：体检 5 项', await ev(`document.querySelectorAll('.check .ck').length`) === 5);
check('路线：强在哪 3 步', await ev(`document.querySelectorAll('.logic .lnode').length`) === 3);
check('路线：棋盘 28 格、7 人、1 个主核', await ev(`document.querySelectorAll('.formation .board .cell').length === 28 && document.querySelectorAll('.formation .board .tok').length === 7 && document.querySelectorAll('.formation .board .tok.core').length === 1`));
check('路线：7 个阶段', await ev(`document.querySelectorAll('#plan .st').length`) === 7);
check('路线：拍卖有出价上限', await ev(`document.querySelectorAll('#plan .st.auc .cap').length`) >= 6);
check('路线：卡图已加载', await ev(`(async () => { document.querySelector('#plan').scrollIntoView(); const i = [...document.querySelectorAll('#plan .cd img')].slice(0, 6); await Promise.race([Promise.all(i.map(x => x.decode().catch(() => {}))), new Promise(r => setTimeout(r, 4000))]); return i.every(x => x.naturalWidth > 100); })()`));
check('路线：转型链接', await ev(`!!document.querySelector('.pv a[href="/r/mulan"]')`));
check('路线：手机无横向溢出', await noOverflow());
check('路线：历史 S2 样本不冒充当前路线表现', await ev(`document.querySelector('#route-s2-context .rs2note')?.textContent.includes('不代表完整路线表现')`));
const peakSnapshotLabel = `巅峰赛${LIVE_STATS.meta.version ? ` ${LIVE_STATS.meta.version}` : ''} · ${LIVE_STATS.meta.peak.snapshotDate} 快照`;
const grandPrixSnapshotLabel = `万象大赛 · ${LIVE_STATS.meta.grandPrix.snapshotDate} 快照`;
check('路线：巅峰赛与万象大赛实测对照各自标明快照日期', await ev(`(() => {
  const section = document.querySelector('#route-live-context');
  const header = section?.querySelector('.hdr p')?.textContent || '';
  return header.includes(${JSON.stringify(peakSnapshotLabel)}) &&
    header.includes(${JSON.stringify(grandPrixSnapshotLabel)});
})()`));
check('路线：公开组合与实测终局组分别说明统计对象和排序', await ev(`(() => {
  const live = document.querySelector('#route-live-context .rs2note')?.textContent || '';
  const combo = document.querySelector('#route-public-context .hdr p')?.textContent || '';
  return live.includes('主核') && live.includes('重合 5 张不同英雄') && live.includes('适配棋手') &&
    live.includes('按场次从多到少') && live.includes('最多展示 3 套') && live.includes('按终局阵容组计算') &&
    combo.includes('棋手 × 阵容');
})()`));
function expectedLiveRouteRows(route, mode) {
  const board = new Set(route.board.map(({ h }) => h));
  return LIVE_STATS[mode].filter(({ heroes, commanders }) =>
    heroes.includes(route.carry) && [...new Set(heroes)].filter((hero) => board.has(hero)).length >= 5 &&
    commanders?.some(({ name }) => route.lords.includes(name)),
  ).sort((a, b) => b.count - a.count);
}
function liveMetricValues(row, firstLabel) {
  return [`${row.count.toLocaleString()} 局`, `平均名次 ${row.avg.toFixed(2)}`, `${firstLabel} ${cpPct(row.first)}`, `前三 ${cpPct(row.top3)}`];
}
async function checkRouteLiveContext(route, selectedLord = route.lords[0]) {
  const actual = await ev(`(() => {
    const section = document.querySelector('#route-live-context');
    if (!section) return null;
    const stats = (row) => [...row.querySelectorAll('.rs2stats span')].map((node) => node.textContent.trim());
    return {
      route: section.dataset.route,
      lineup: [...section.querySelectorAll('.live-route-row[data-live-mode][data-roster-key]')].map((row) => ({
        mode: row.dataset.liveMode, key: row.dataset.rosterKey, stats: stats(row),
        label: row.querySelector('.rs2name .chip')?.textContent.trim() || '',
      })),
      missing: [...section.querySelectorAll('[data-route-no-lineup]')].map((row) => ({
        mode: row.dataset.routeNoLineup, label: row.textContent.trim(),
      })),
      commanders: [...section.querySelectorAll('[data-route-commander]')].map((row) => ({
        mode: row.dataset.routeCommander, stats: stats(row),
        label: row.querySelector('.rs2name')?.textContent.trim() || '',
      })),
    };
  })()`);
  const groups = liveLineupModes.map((mode) => ({ mode, rows: expectedLiveRouteRows(route, mode).slice(0, 3) }));
  const expected = groups.flatMap(({ mode, rows }) => rows.map((row) => ({ mode, row })));
  const missing = groups.filter(({ rows }) => !rows.length).map(({ mode }) => mode);
  check(`路线实测 ${route.id} 的终局阵容按赛制和场次展示，缺失时有说明`, actual?.route === route.id &&
    actual.lineup.length === expected.length && actual.lineup.every(({ mode, key, label, stats }, i) => {
      const { mode: expectedMode, row } = expected[i];
      const meta = LIVE_STATS.meta[expectedMode];
      return mode === expectedMode && key === row.key && label.includes(meta.mode) && label.includes(meta.snapshotDate) &&
        label.includes(`${meta.windowDays}天`) && JSON.stringify(stats) === JSON.stringify(liveMetricValues(row, '吃鸡'));
    }) && actual.missing.length === missing.length && actual.missing.every(({ mode, label }, i) => {
      const meta = LIVE_STATS.meta[mode];
      return mode === missing[i] && label.includes(meta.mode) && label.includes('暂未匹配到终局阵容组') &&
        label.includes('路线的使用率和成绩需另行统计') &&
        (meta.minimumCount == null || label.includes(`收录门槛为每套至少 ${meta.minimumCount} 场`));
    }), JSON.stringify({ expected: expected.map(({ mode, row }) => [mode, row.key]), missing, actual: actual?.lineup }));
  const commanders = liveCommanderModes.flatMap((mode) => {
    const row = LIVE_STATS[mode]?.find(({ name }) => name === selectedLord);
    return row ? [{ mode, row }] : [];
  });
  check(`路线实测 ${route.id} 显示当前棋手 ${selectedLord} 的全对局数据`, actual?.commanders.length === commanders.length &&
    actual.commanders.every(({ mode, label, stats }, i) => {
      const { mode: expectedMode, row } = commanders[i];
      const meta = LIVE_STATS.meta[expectedMode];
      return mode === expectedMode && label.includes(row.name) && label.includes(meta.mode + '全对局') &&
        label.includes(meta.snapshotDate) && label.includes(`近 ${meta.windowDays} 天`) && label.includes('含未成型对局') &&
        JSON.stringify(stats) === JSON.stringify(liveMetricValues(row, '登顶'));
    }));
}
async function checkRouteS2Context(route) {
  const records = compsData.currentSeason.records;
  const expected = records.filter((x) => x.heroes.includes(route.carry)).sort((a, b) => b.st.n - a.st.n || a.rosterKey.localeCompare(b.rosterKey, 'en'));
  const expectedVariants = records.flatMap((base) => base.heroes.includes(route.carry) ? [] : base.vars.filter((variant) => variant.add.includes(route.carry)).map((variant) => ({ base, variant })))
    .sort((a, b) => b.variant.n - a.variant.n || a.base.rosterKey.localeCompare(b.base.rosterKey, 'en') || a.variant.m - b.variant.m).slice(0, 3)
    .map(({ base, variant }) => ({ baseKey: base.rosterKey, code: base.code, add: variant.add.join('|'), rem: variant.rem.join('|'), count: variant.n, rate: cpPct(variant.ar), avg: variant.m.toFixed(2) }));
  check('路线 S2：' + route.id + ' 代表阵容与主核一致', await ev(`(() => {
    const expected = ${JSON.stringify(expected.map((x) => ({ key: x.rosterKey, code: x.code, count: x.st.n, rate: cpPct(x.st.a), avg: x.st.m.toFixed(2) })))};
    const expectedVariants = ${JSON.stringify(expectedVariants)};
    const section = document.querySelector('#route-s2-context');
    if (!section || !section.querySelector('h2')?.textContent.includes('历史 S2 阵容样本') || !section.querySelector('.hdr p')?.textContent.includes(${JSON.stringify(s2StatsDate)})) return false;
    const rows = [...section.querySelectorAll('.rs2row')];
    const variants = [...section.querySelectorAll('.rs2variant')];
    const baseOK = expected.length ? rows.length === expected.length && rows.every((row, i) => {
      const want = expected[i];
      return row.dataset.rosterKey === want.key && row.querySelector('.rs2stats').textContent.includes(want.count.toLocaleString()) && row.querySelector('.rs2stats').textContent.includes(want.rate) && row.querySelector('.rs2stats').textContent.includes(want.avg) && row.querySelector('a')?.getAttribute('href') === '/comps#cp-s2-' + want.code;
    }) : rows.length === 0 && section.textContent.includes('没有一套直接包含');
    const variantOK = expectedVariants.length ? variants.length === expectedVariants.length && variants.every((row, i) => {
      const want = expectedVariants[i];
      return row.dataset.baseRosterKey === want.baseKey && row.dataset.variantAdd === want.add && row.dataset.variantRem === want.rem && row.querySelector('.rs2stats').textContent.includes(want.count.toLocaleString()) && row.querySelector('.rs2stats').textContent.includes(want.rate) && row.querySelector('.rs2stats').textContent.includes(want.avg) && row.querySelector('a')?.getAttribute('href') === '/comps#cp-s2-' + want.code;
    }) : variants.length === 0;
    return baseOK && variantOK && section.querySelector('.rs2note').textContent.includes('不代表完整路线表现');
  })()`));
}
for (const route of ROUTES) {
  await go('/r/' + route.id, 500);
  await checkRouteLiveContext(route);
  await checkRouteS2Context(route);
}
await go('/r/lvbu', 500);
await ev(`document.querySelector('#plan .cd').click()`); await sleep(400);
check('卡牌抽屉', await ev(`document.querySelector('#sheet').open && document.querySelector('#panel h2').textContent.length > 0`));
await ev(`document.querySelector('#sheet').close()`); await sleep(100);
await ev(`document.querySelector('.lordpill').click()`); await sleep(400);
check('棋手抽屉', await ev(`document.querySelector('#sheet').open && document.querySelector('#panel h2').textContent === '孙小宾' && document.querySelectorAll('#panel .skill').length >= 3`));
await ev(`document.querySelector('#sheet').close()`);
await go('/r/kaituan');
for (const width of [820, 920]) {
  await size(width, 760);
  const layout = await ev(`(() => {
    window.scrollTo(0, 0);
    const hero = document.querySelector('.rhero');
    const heading = hero.querySelector('h1');
    const range = document.createRange();
    range.selectNodeContents(heading);
    const top = Math.max(hero.getBoundingClientRect().top, document.querySelector('#bar').getBoundingClientRect().bottom);
    const bottom = Math.min(hero.getBoundingClientRect().bottom, innerHeight);
    return { top, bottom, viewportWidth: innerWidth, lines: [...range.getClientRects()].map(({ left, right, top, bottom }) => ({ left, right, top, bottom })) };
  })()`);
  check(`路线：${width} × 760 首屏完整显示路线标题`, !!layout?.lines.length && layout.lines.every((line) =>
    line.left >= 0 && line.right <= layout.viewportWidth && line.top >= layout.top && line.bottom <= layout.bottom), JSON.stringify(layout));
}
await size(390, 844);
check('路线：只在有兼容阵容码时显示导入块', await ev(`!!document.querySelector('.code [data-code]')`) === !!FACTS.routes.kaituan.code);
const kaituanRoute = ROUTES.find((route) => route.id === 'kaituan');
const [selectedRouteLord, alternateRouteLord] = kaituanRoute.lords;
check('路线：标出开始对局使用的棋手，保留详细资料入口', await ev(`(() => {
  const active = document.querySelector('.lordpill.current');
  const other = [...document.querySelectorAll('.lordpill:not(.current)')];
  const start = document.querySelector('.rhero .acts .btn.go');
  return active?.querySelector('b')?.textContent === ${JSON.stringify(selectedRouteLord)} &&
    active.querySelector('small')?.textContent.includes('当前使用') &&
    new URL(start.href).searchParams.get('lord') === ${JSON.stringify(selectedRouteLord)} &&
    other.length === ${kaituanRoute.lords.length - 1} && other.every((button) => button.getAttribute('aria-label')?.includes('查看棋手资料'));
})()`));
const alternateLords = kaituanRoute.lords.filter((lord) => lord !== selectedRouteLord);
for (const [width, height] of [[390, 844], [1440, 900]]) {
  await size(width, height);
  check(`路线：${width} 像素宽度下各备选棋手可直接开始`, await ev(`(() => {
    const expected = ${JSON.stringify(alternateLords)};
    const links = [...document.querySelectorAll('.rhero a[data-play-lord]')];
    return links.length === expected.length && links.every((link, i) => {
      const url = new URL(link.href);
      link.scrollIntoView({ block: 'center' });
      const rect = link.getBoundingClientRect();
      return link.dataset.playLord === expected[i] && url.pathname === '/play/kaituan' &&
        url.searchParams.get('lord') === expected[i] && url.searchParams.get('s') === '0' && link.textContent.includes('开局') &&
        link.getAttribute('aria-label')?.includes(expected[i]) &&
        rect.width > 0 && rect.height > 0 && rect.left >= 0 && rect.right <= innerWidth;
    });
  })()`));
}
if (alternateRouteLord) {
  const ownershipBefore = await ev(`localStorage.getItem('wx.owned')`);
  await ev(`localStorage.setItem('wx.play.kaituan', '6')`);
  await ev(`document.querySelector(${JSON.stringify(`.rhero [data-play-lord="${alternateRouteLord}"]`)})?.click()`);
  await sleep(600);
  check('路线：点击备选棋手从第一步开局且不改收藏', await ev(`location.pathname === '/play/kaituan' &&
    new URLSearchParams(location.search).get('lord') === ${JSON.stringify(alternateRouteLord)} &&
    document.querySelector('.pbar .ti small')?.textContent === ${JSON.stringify(`${alternateRouteLord} · 第 1 / 7 步`)} &&
    localStorage.getItem('wx.owned') === ${JSON.stringify(ownershipBefore)}`));
  await ev(`localStorage.removeItem('wx.play.kaituan')`);
  await ev(`localStorage.setItem('wx.owned', ${JSON.stringify(JSON.stringify([alternateRouteLord]))})`);
  await go('/r/kaituan', 500);
  check('路线：优先使用已拥有的适配棋手', (await txt('.lordpill.current b')) === alternateRouteLord);
  await checkRouteLiveContext(kaituanRoute, alternateRouteLord);
  await ev(`localStorage.removeItem('wx.owned')`);
}

// ---- 对局模式 ----
await size(1180, 820);
await go('/play/lvbu?lord=孙小宾');
check('对局：开局阶段', (await txt('.pstage h1')) === '开局' && await ev(`document.querySelectorAll('.pstage .cd').length`) >= 4);
check('对局：隐藏全站导航', await ev(`getComputedStyle(document.querySelector('#bar')).display === 'none'`));
check('对局：7 个阶段点', await ev(`document.querySelectorAll('.dots button').length`) === 7);
await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))`); await sleep(500);
check('对局：键盘 → 到第一次拍卖', (await txt('.pstage h1')) === '第一次拍卖' && await ev(`document.querySelectorAll('.bid .cd .cap').length`) >= 2);
check('对局：键盘翻页后聚焦当前阶段标题', await ev(`document.activeElement === document.querySelector('.pstage h1')`));
await ev(`document.querySelector('.pnav .btn.go').click()`); await sleep(500);
check('对局：下一步按钮 → 前期', (await txt('.pstage h1')) === '前期');
check('对局：棋盘标出已买/未买', await ev(`document.querySelectorAll('.prail .tok.ghost').length > 0 && document.querySelectorAll('.prail .tok:not(.ghost)').length > 0`));
await go('/play/lvbu');
check('对局：记住进度', (await txt('.pstage h1')) === '前期');
await ev(`document.querySelector('[data-step="6"]').click()`); await sleep(500);
check('对局：跳到决赛，最后一步显示「打完了」', (await txt('.pstage h1')) === '决赛' && (await txt('.pnav .btn.go')).includes('打完了'));
await ev(`document.querySelector('[data-pivot]').click()`); await sleep(400);
check('对局：撞车了 → 转型抽屉', await ev(`document.querySelector('#sheet').open && document.querySelectorAll('#panel .pv').length >= 2`));
await ev(`document.querySelector('#sheet').close()`);
check('对局：iPad 横屏无横向溢出', await noOverflow());
await go('/r/lvbu', 300);
await ev(`document.querySelector('.rhero [data-play-resume]').click()`);
await waitForPage('/play/lvbu');
check('对局：继续上次从保存的决赛继续', (await txt('.pstage h1')) === '决赛');
await ev(`document.querySelector('.pbar .back').click()`);
await waitForPage('/r/lvbu');
await ev(`document.querySelector('.rhero .acts a.btn.go').click()`);
await waitForPage('/play/lvbu');
check('对局：保存过进度后用开始对局仍从开局开始', (await txt('.pstage h1')) === '开局');
await ev(`document.querySelector('[data-pivot]').focus()`);
for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
check('对局：聚焦撞车按钮按空格会打开抽屉', await ev(`document.querySelector('#sheet').open && document.querySelector('.pstage h1')?.textContent === '开局'`));
await ev(`document.querySelector('#sheet').close()`);
for (const invalidStep of ['1.5', 'abc', '7']) {
  await go('/play/lvbu?lord=' + encodeURIComponent('无效棋手') + '&s=' + invalidStep, 250);
  check('对局：无效进度和棋手安全回到开局 ' + invalidStep, (await txt('.pstage h1')) === '开局' && (await txt('.pbar .ti small')).includes(routeLvbu.lords[0]));
}
await size(390, 844); await go('/play/mulan?s=4');
check('对局：手机无横向溢出', await noOverflow());

// ---- 棋手 / 查牌 / 规则 ----
await go('/lords');
const publicMatchedLords = new Set(ROUTES.flatMap((route) => routeCombinations(route, PUBLIC_SOURCES).map((row) => row.lord)));
check('棋手：官方卡池全量名单按名称显示公开组合', JSON.stringify(await ev(`[...document.querySelectorAll('.lc')].map(b => b.dataset.lord)`)) === JSON.stringify(cardsSorted));
const commanderFeeds = [
  { key: 'commanders', meta: LIVE_STATS.meta.commanders, rows: LIVE_STATS.commanders || [] },
  ...(LIVE_STATS.meta.grandPrixCommanders && Array.isArray(LIVE_STATS.grandPrixCommanders)
    ? [{ key: 'grandPrixCommanders', meta: LIVE_STATS.meta.grandPrixCommanders, rows: LIVE_STATS.grandPrixCommanders }]
    : []),
];
const commanderCardExpectations = Object.fromEntries(commanderFeeds.map(({ key, meta, rows }) => [key, {
  mode: meta.mode,
  date: meta.snapshotDate,
  window: meta.windowDays,
  rows: rows.map((row) => ({ name: row.name, avg: row.avg.toFixed(2), top3: cpPct(row.top3), first: cpPct(row.first), count: row.count })),
}]));
check('棋手：各模式棋手卡显示对应全对局场次、名次与快照口径', await ev(`(() => {
  const want = ${JSON.stringify(commanderCardExpectations)};
  const headers = [...document.querySelectorAll('#view section > p.src')];
  return Object.entries(want).every(([key, feed]) => {
    const windowLabel = '近 ' + feed.window + ' 天';
    const scope = feed.mode + ' · ' + feed.date + ' 快照 · ' + windowLabel;
    if (!headers.some((el) => el.textContent.includes(scope))) return false;
    const cards = [...document.querySelectorAll('.lc-overall[data-commander-stats="' + key + '"]')];
    return cards.length === feed.rows.length && feed.rows.every((row) => {
      const card = cards.find((el) => el.dataset.liveLord === row.name);
      const tag = card?.querySelector('.lc-tag')?.textContent || '';
      const stats = [...(card?.querySelectorAll('.stats span') || [])].map((el) => el.textContent.trim());
      return card?.closest('.lc')?.dataset.lord === row.name && tag.includes(feed.mode) && tag.includes(feed.date) && tag.includes(windowLabel) &&
        ['平均第' + row.avg + '名', '前三' + row.top3, '登顶' + row.first, row.count.toLocaleString() + ' 局'].every((metric) => stats.includes(metric));
    });
  });
})()`));
check('棋手：无匹配组合的卡片明确说明', await ev(`[...document.querySelectorAll('.lc')].filter(b => !${JSON.stringify([...publicMatchedLords])}.includes(b.dataset.lord)).every(b => b.textContent.includes('没有匹配到完整路线组合'))`));
check('棋手：官方立绘已加载', await ev(`(async () => { const i = document.querySelector('.lc img'); await Promise.race([i.decode().catch(() => {}), new Promise(r => setTimeout(r, 4000))]); return i.naturalWidth > 200; })()`));
const gpCommanderCounts = new Map((LIVE_STATS.grandPrixCommanders || []).map(({ name, count }) => [name, count]));
const sharedCommander = LIVE_STATS.commanders.find(({ name, count }) => gpCommanderCounts.has(name) && gpCommanderCounts.get(name) !== count);
const drawerCommanderNames = sharedCommander ? [sharedCommander.name] : [...new Set(commanderFeeds.map(({ rows }) => rows[0]?.name))];
for (const name of drawerCommanderNames) {
  await ev(`document.querySelector(${JSON.stringify('.lc[data-lord=' + JSON.stringify(name) + ']')})?.click()`); await sleep(350);
  check(`棋手抽屉：${name} 各模式显示对应全对局指标和快照口径`, await ev(`(() => {
    const want = ${JSON.stringify(commanderCardExpectations)};
    const name = ${JSON.stringify(name)};
    if (!document.querySelector('#sheet').open || document.querySelector('#panel h2')?.textContent !== name) return false;
    return Object.entries(want).every(([key, feed]) => {
      const el = document.querySelector('#panel [data-commander-stats="' + key + '"]');
      const row = feed.rows.find((item) => item.name === name);
      if (!row) return !el;
      const label = el?.querySelector('h3')?.textContent || '';
      const scope = el?.querySelector('.src')?.textContent || '';
      const stats = [...(el?.querySelectorAll('.stats span') || [])].map((item) => item.textContent.trim());
      return label === feed.mode + '全对局表现' && scope.includes(feed.date) && scope.includes('近 ' + feed.window + ' 天') &&
        el.querySelector('.rnum')?.textContent === row.avg &&
        ['场次' + row.count.toLocaleString(), '前三' + row.top3, '登顶' + row.first].every((metric) => stats.includes(metric));
    });
  })()`) && await noSourceLabels());
  await ev(`document.querySelector('#sheet').close()`);
}
await go('/cards');
check('查牌：英雄数量与现役卡池一致', await ev(`document.querySelectorAll('#cgrid .cd').length`) === cardsData.heroes.length);
const factions = [...new Set(cardsData.heroes.map((h) => h.faction).filter(Boolean))];
check('查牌：当前所有英雄阵营可筛选', JSON.stringify((await ev(`[...document.querySelectorAll('[data-cfac]')].map(b => b.dataset.cfac).filter(f => f !== '全部')`)).sort()) === JSON.stringify(factions.sort()));
if (factions.includes('建木')) {
  await ev(`document.querySelector('[data-cfac="建木"]').click()`);
  check('查牌：建木筛选只显示该阵营', await ev(`document.querySelectorAll('#cgrid .cd.f-建木').length`) === cardsData.heroes.filter((h) => h.faction === '建木').length);
  await ev(`document.querySelector('[data-cfac="全部"]').click()`);
}
await ev(`(() => { const i = document.querySelector('#cq'); i.value = '复生'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(200);
const n1 = await ev(`document.querySelectorAll('#cgrid .cd').length`);
check('查牌：搜「复生」', n1 > 0 && n1 < cardsData.heroes.length, String(n1));
await ev(`document.querySelector('[data-ctab="effects"]').click()`); await sleep(200);
check('查牌：效果牌', await ev(`document.querySelectorAll('#cgrid .ci').length`) > 0);
// 清掉搜索和分页状态，回到英雄列表，点第一张开属性表
await go('/cards');
await ev(`(() => { const i = document.querySelector('#cq'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(200);
await ev(`document.querySelector('[data-ctab="heroes"]').click()`); await sleep(300);
await ev(`document.querySelector('#cgrid .cd').click()`); await sleep(400);
check('查牌：属性表 10 项', await ev(`document.querySelectorAll('#panel .stt div').length`) === 10);
const stt = (await txt('#panel .stt')) || '';
check('查牌：暴击率 / 暴击效果转成百分比', /暴击率\d+%/.test(stt) && /暴击效果\d+%/.test(stt), stt);
await ev(`document.querySelector('#sheet').close()`);
const sharedName = '贤者的庇护';
if (cardsData.talents.some((x) => x.name === sharedName) && cardsData.equipment.some((x) => x.name === sharedName)) {
  for (const tab of ['talents', 'equipment']) {
    await ev(`document.querySelector('[data-ctab="${tab}"]').click()`);
    await ev(`document.querySelector('#cgrid [data-card="${sharedName}"]').click()`);
    const expected = cardsData[tab].find((x) => x.name === sharedName).text;
    check(`查牌：同名的天赋和装备按 ${tab} 打开详情`, (await txt('#panel p')) === expected);
    await ev(`document.querySelector('#sheet').close()`);
  }
}
await go('/rules');
check('规则页', await ev(`document.querySelectorAll('.rule').length`) >= 6);
await checkPublicSources('规则页');
await ev(`document.querySelector('[data-note]').click()`); await sleep(300);
check('数据说明抽屉', await ev(`document.querySelector('#panel').textContent.includes('平均名次')`));

// ---- 阵容 ----
await go('/comps');
const compSearchMatch = (record, query, lord = '') => (!query || [record.name, ...(record.heroes || []), ...(record.lords || [])].join(' ').toLowerCase().includes(query.toLowerCase())) && (!lord || (record.lords || []).includes(lord));
const publicLineupRecords = PUBLIC_SOURCES.whatsYour.lineups;
const wikiLineupRecords = PUBLIC_SOURCES.wxqWiki.lineups;
const s2SearchRecords = compsData.currentSeason?.records || [];
const compRankGroups = (() => {
  const groups = new Map();
  for (const r of compsRecords) { if (!r.st || !r.rosterKey) continue; if (!groups.has(r.rosterKey)) groups.set(r.rosterKey, []); groups.get(r.rosterKey).push(r); }
  return [...groups.values()].sort((a, b) => a[0].st.m - b[0].st.m || b[0].st.n - a[0].st.n).slice(0, 10);
})();
const compTopTenMatchCount = (query, lord = '') => compRankGroups.filter(group => group.some(r => compSearchMatch(r, query, lord))).length;
const visibleCompCounts = () => ev("(() => ({ s2: [...document.querySelectorAll('#s2-comps .cp')].filter(x => !x.hidden).length, history: [...document.querySelectorAll('#historical-comps .cp')].filter(x => !x.hidden).length, rank: [...document.querySelectorAll('#historical-comps [data-comp-topten]')].filter(x => !x.hidden).length }))()");
const firstCompBatch = 32;
check('阵容：有搜索和棋手筛选控件', await ev("!!document.querySelector('#comp-search') && !!document.querySelector('#comp-lord') && !!document.querySelector('[data-comp-clear]') && document.querySelector('#comp-search-status')?.getAttribute('aria-live') === 'polite'"));
const publicLords = [...new Set(PUBLIC_SOURCES.whatsYour.combinations.map((combination) => combination.lord))];
const lordOptions = await ev(`[...document.querySelectorAll('#comp-lord option')].map((option) => option.value)`);
check('阵容：棋手筛选包含公开榜关联的全部棋手', publicLords.every((name) => lordOptions.includes(name)));
const visiblePublicCounts = () => ev("(() => ({ current: [...document.querySelectorAll('#public-popular .public-lineup')].filter(x => !x.hidden).length, wiki: [...document.querySelectorAll('#wiki-lineups .wiki-lineup')].filter(x => !x.hidden).length }))()");
check('阵容：公开榜和知识库全量可见', JSON.stringify(await visiblePublicCounts()) === JSON.stringify({ current: publicLineupRecords.length, wiki: wikiLineupRecords.length }));
const lineupBoardActions = await ev(`(() => Object.fromEntries([ ...document.querySelectorAll('#public-popular .hdr a[data-board-more], #wiki-lineups .hdr a[data-board-more]') ]
  .map((link) => [link.dataset.boardMore, { href: link.getAttribute('href'), text: link.textContent.trim() }])))()`);
check('阵容：完整公开榜和社区榜提供返回筛选入口', lineupBoardActions?.public.href === '#comp-search' &&
  lineupBoardActions.public.text.includes('回到阵容筛选') && lineupBoardActions?.wiki.href === '#comp-search' &&
  lineupBoardActions.wiki.text.includes('回到阵容筛选'), JSON.stringify(lineupBoardActions));
check('阵容：最新实测阵容默认展示巅峰赛并可切换万象大赛与全部模式', await ev(`(() => {
  const vis = () => [...document.querySelectorAll('#live-comps [data-live-item]')].filter((el) => !el.hidden).length;
  const peakN = vis();
  document.querySelector('#live-mode-tabs [data-live-mode="grandPrix"]').click();
  const gpN = vis();
  document.querySelector('#live-mode-tabs [data-live-mode="all"]').click();
  const allN = vis();
  document.querySelector('#live-mode-tabs [data-live-mode="peak"]').click();
  return peakN === ${LIVE_STATS.peak.length} && gpN === ${LIVE_STATS.grandPrix.length} && allN === ${LIVE_STATS.peak.length + LIVE_STATS.grandPrix.length};
})()`));
check('阵容：巅峰赛与万象大赛阵容卡片各自标明快照日期', await ev(`(() => {
  const peak = document.querySelector('#live-comps [data-live-item][data-live-mode="peak"] .cphd .chip');
  const grandPrix = document.querySelector('#live-comps [data-live-item][data-live-mode="grandPrix"] .cphd .chip');
  const header = document.querySelector('#live-comps .hdr p')?.textContent || '';
  return peak?.textContent.includes(${JSON.stringify(LIVE_STATS.meta.peak.snapshotDate)}) &&
    grandPrix?.textContent.includes(${JSON.stringify(LIVE_STATS.meta.grandPrix.snapshotDate)}) &&
    header.includes(${JSON.stringify(peakSnapshotLabel)}) &&
    header.includes(${JSON.stringify(grandPrixSnapshotLabel)});
})()`));
const peakVariantRows = LIVE_STATS.peak.filter((row) => row.vars?.length > 0);
const grandPrixVariantRows = LIVE_STATS.grandPrix.filter((row) => row.vars?.length > 0);
const grandPrixVariantsByKey = new Map(grandPrixVariantRows.map((row) => [row.key, row]));
const sharedVariant = peakVariantRows.find((peak) => {
  const gp = grandPrixVariantsByKey.get(peak.key);
  return gp && gp.vars.length !== peak.vars.length;
});
const variantSamples = [
  ['peak', sharedVariant ?? peakVariantRows[0]],
  ['grandPrix', grandPrixVariantsByKey.get(sharedVariant?.key) ?? grandPrixVariantRows[0]],
];
for (const [mode, row] of variantSamples) {
  if (!row) continue;
  const variants = row.vars.map((v) => ({ add: v.add, rem: v.rem, count: v.n, rate: cpPct(v.ar) }));
  check(`阵容：${LIVE_STATS.meta[mode].mode}变阵按需显示该模式的条数与换人`, await ev(`(() => {
    const mode = ${JSON.stringify(mode)};
    const key = ${JSON.stringify(row.key)};
    const expected = ${JSON.stringify(variants)};
    document.querySelector('#live-mode-tabs [data-live-mode="' + mode + '"]')?.click();
    const card = document.querySelector('#live-comps [data-live-item][data-live-mode="' + mode + '"][data-roster-key="' + key + '"]');
    const d = card?.querySelector('details.cpv');
    if (!d || card.hidden || d.querySelector('li') || !('lazyVariants' in d.dataset) ||
      Number(d.querySelector('summary b')?.textContent) !== expected.length) return false;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
    const items = [...d.querySelectorAll('li')];
    return items.length === expected.length && !('lazyVariants' in d.dataset) && items.every((item, index) => {
      const { add, rem, count, rate } = expected[index];
      const changes = [...item.querySelectorAll('.sw b')].map((el) => el.textContent);
      const swaps = [...add.map((hero) => '+' + hero), ...rem.map((hero) => '−' + hero)];
      const stats = [...item.querySelectorAll('.stats span')].map((el) => el.textContent);
      return JSON.stringify(changes) === JSON.stringify(swaps) &&
        stats.includes('阵容组内占比' + rate) && stats.includes(count.toLocaleString() + ' 局');
    });
  })()`), `${row.key} / ${variants.length} 条变阵`);
}
const gearSample = liveLineupModes.map((mode) => ({
  mode,
  item: LIVE_STATS[mode].flatMap(({ gear }) => (gear || []).flatMap(({ items }) => items))[0],
})).find(({ item }) => item);
if (gearSample) {
  const clicked = await ev(`(() => {
    const mode = ${JSON.stringify(gearSample.mode)};
    document.querySelector('#live-mode-tabs [data-live-mode="' + mode + '"]')?.click();
    const button = document.querySelector('#live-comps .live-cp:not([hidden]) .cp-gear .sm-item');
    if (button?.dataset.card !== ${JSON.stringify(gearSample.item)} || button.dataset.cardKind !== 'equipment') return false;
    button.click();
    return true;
  })()`);
  await sleep(350);
  check('阵容：实测推荐装备可点击打开对应的查牌抽屉', clicked && await ev(`
    document.querySelector('#sheet').open && document.querySelector('#panel h2')?.textContent.trim() === ${JSON.stringify(gearSample.item)}`));
  await ev(`document.querySelector('#sheet').close()`);
} else {
  check('阵容：两种赛制均无推荐装备时不显示装备入口', await ev(`!document.querySelector('#live-comps .cp-gear .sm-item')`));
}
await ev(`document.querySelector('#live-mode-tabs [data-live-mode="peak"]')?.click()`);
await checkPublicLineupRanking('阵容页', publicLineupRows);
await checkWikiLineupRanking('阵容页', wikiLineupRecords);
await checkLineupActions('阵容页公开榜', '#public-popular .public-lineup', publicLineupRows);
await checkLineupActions('阵容页社区榜', '#wiki-lineups .wiki-lineup', wikiLineupRecords);
await checkLineupStats('阵容页公开榜', '#public-popular .public-lineup', publicLineupRows);
await checkLineupStats('阵容页社区榜', '#wiki-lineups .wiki-lineup', wikiLineupRecords);
await clickAndCheckLocalGuide('阵容页公开榜', '#public-popular .public-lineup', publicLineupRows);
await clickAndCheckLocalGuide('阵容页社区榜', '#wiki-lineups .wiki-lineup', wikiLineupRecords);
check('阵容页：数据说明打开后不显示来源品牌', await ev(`document.querySelector('[data-note]').click(); true`));
await sleep(250);
check('阵容页：数据说明保留指标解释且不显示来源品牌', (await ev(`document.querySelector('#panel').textContent.includes('平均名次')`)) && await noSourceLabels());
check('阵容页：数据说明明确组统计覆盖全部棋手并按快照分别展示', await ev(`(() => { const text = document.querySelector('#panel').textContent; return text.includes('阵容组成绩覆盖该组全部棋手') && text.includes('同一张卡片内每份快照只显示一次') && text.includes('不同日期的快照分别显示'); })()`));
check('阵容页：数据说明按棋手、巅峰赛与万象大赛分别标明快照和时间窗口', await ev(`(() => {
  const notes = [
    ['commanders', ${JSON.stringify(`${LIVE_STATS.meta.commanders.mode} · ${LIVE_STATS.meta.commanders.snapshotDate} 快照 · 近 ${LIVE_STATS.meta.commanders.windowDays} 天`)}],
    ['peak', ${JSON.stringify(`${peakSnapshotLabel} · 近 ${LIVE_STATS.meta.peak.windowDays} 天`)}],
    ['grandPrix', ${JSON.stringify(`${grandPrixSnapshotLabel} · 近 ${LIVE_STATS.meta.grandPrix.windowDays} 天`)}],
  ];
  const gpFilterVersion = ${JSON.stringify(LIVE_STATS.meta.grandPrix.filterVersion ?? null)};
  const gpNote = document.querySelector('#panel [data-live-note="grandPrix"]')?.textContent || '';
  return notes.every(([key, label]) => document.querySelector('#panel [data-live-note="' + key + '"]')?.textContent.includes(label)) &&
    (!gpFilterVersion || gpNote.includes('阵容筛选版本 ' + gpFilterVersion));
})()`));
const grandPrixCommanderMeta = LIVE_STATS.meta.grandPrixCommanders;
check('阵容页：数据说明包含万象大赛棋手全对局口径', !grandPrixCommanderMeta || await ev(`(() => {
  const text = document.querySelector('#panel [data-live-note="grandPrixCommanders"]')?.textContent || '';
  return text.includes(${JSON.stringify(grandPrixCommanderMeta.mode)}) && text.includes(${JSON.stringify(grandPrixCommanderMeta.snapshotDate)}) && text.includes('近 ' + ${grandPrixCommanderMeta.windowDays} + ' 天');
})()`));
const variantNoteExpectations = ['peak', 'grandPrix']
  .map((key) => ({ key, count: LIVE_STATS.meta[key].variantsTotal, lineups: LIVE_STATS.meta[key].variantsLineupCount }))
  .filter(({ count }) => count > 0);
check('阵容页：数据说明包含两种模式的变阵覆盖数量', await ev(`(() => {
  const want = ${JSON.stringify(variantNoteExpectations)};
  return want.every(({ key, count, lineups }) => {
    const text = document.querySelector('#panel [data-live-note="' + key + '"]')?.textContent || '';
    return text.includes('其中 ' + lineups + ' 套含 ' + count + ' 条变阵');
  });
})()`));
await ev(`document.querySelector('#sheet').close()`);
const publicTerm = publicLineupRecords.find((row) => row.name)?.name || '';
const publicExpected = publicLineupRecords.filter((row) => compSearchMatch(row, publicTerm)).length;
await ev(`(() => { const input = document.querySelector('#comp-search'); input.value = ${JSON.stringify(publicTerm)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
check('阵容：公开榜按阵容名搜索', (await visiblePublicCounts()).current === publicExpected && publicExpected > 0);
const wikiTerm = wikiLineupRecords.find((row) => row.name)?.name || '';
const wikiExpected = wikiLineupRecords.filter((row) => compSearchMatch(row, wikiTerm)).length;
await ev(`(() => { const input = document.querySelector('#comp-search'); input.value = ${JSON.stringify(wikiTerm)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
check('阵容：知识库按条目名搜索', (await visiblePublicCounts()).wiki === wikiExpected && wikiExpected > 0);
await ev("document.querySelector('[data-comp-clear]').click()");
check('阵容：公开来源清除筛选恢复全量', JSON.stringify(await visiblePublicCounts()) === JSON.stringify({ current: publicLineupRecords.length, wiki: wikiLineupRecords.length }));
const searchTerm = '吕布';
const searchExpected = { s2: s2SearchRecords.filter(r => compSearchMatch(r, searchTerm)).length, history: compsRecords.filter(r => compSearchMatch(r, searchTerm)).length, rank: compTopTenMatchCount(searchTerm) };
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = '吕布'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
const searchVisible = await visibleCompCounts();
const searchStatus = await txt('#comp-search-status');
check('阵容：全量索引按英雄搜索并分批显示 S2/历史结果', searchVisible.s2 === Math.min(searchExpected.s2, firstCompBatch) && searchVisible.history === Math.min(searchExpected.history, firstCompBatch) && searchVisible.rank === searchExpected.rank && searchVisible.s2 > 0 && searchVisible.history > 0 && searchStatus.includes(`历史前十 ${searchVisible.rank} /`), JSON.stringify({ searchExpected, searchVisible, searchStatus }));
const historicalOnlyTerm = compsRecords.slice(firstCompBatch).map((record) => record.name.trim()).find((term) => term &&
  !compsRecords.slice(0, firstCompBatch).some((record) => compSearchMatch(record, term)) &&
  compTopTenMatchCount(term) === 0 &&
  !publicLineupRows.some((record) => compSearchMatch(record, term)) &&
  !wikiLineupRecords.some((record) => compSearchMatch(record, term)) &&
  !s2SearchRecords.some((record) => compSearchMatch(record, term)));
if (historicalOnlyTerm) {
  await ev(`(() => { const input = document.querySelector('#comp-search'); input.value = ${JSON.stringify(historicalOnlyTerm)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const onlyHistorySections = await ev(`({ publicHidden: document.querySelector('#public-popular')?.hidden, wikiHidden: document.querySelector('#wiki-lineups')?.hidden, s2Hidden: document.querySelector('#s2-comps')?.hidden, rankHidden: document.querySelector('#historical-comps .cprank')?.hidden, historyHidden: document.querySelector('#historical-comps')?.hidden, matches: [...document.querySelectorAll('#historical-comps .cp')].filter((row) => !row.hidden).length, moreHidden: document.querySelector('#historical-comps [data-comp-more]')?.hidden })`);
  const historyExpected = compsRecords.filter((record) => compSearchMatch(record, historicalOnlyTerm)).length;
  check('阵容：历史搜索能找到首批之外的记录，并隐藏无结果的榜单', onlyHistorySections.publicHidden && onlyHistorySections.wikiHidden && onlyHistorySections.s2Hidden && onlyHistorySections.rankHidden && !onlyHistorySections.historyHidden && onlyHistorySections.matches === Math.min(historyExpected, firstCompBatch) && onlyHistorySections.moreHidden === (historyExpected <= firstCompBatch), JSON.stringify(onlyHistorySections));
}
const groupedLordTerm = '阿离';
const groupedLordExpected = compTopTenMatchCount(groupedLordTerm);
const representativeOnlyCount = compRankGroups.filter(group => compSearchMatch(group[0], groupedLordTerm)).length;
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = '阿离'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
const groupedLordVisible = await visibleCompCounts();
const groupedRankShowsLord = await ev("[...document.querySelectorAll('#historical-comps [data-comp-topten]:not([hidden])')].every(row => JSON.parse(row.dataset.compLords).includes('阿离') && row.querySelector('.cprl').textContent.includes('阿离'))");
check('阵容榜：搜索命中同阵容组的非代表棋手', groupedLordExpected > representativeOnlyCount && groupedLordVisible.rank === groupedLordExpected && groupedRankShowsLord, JSON.stringify({ groupedLordExpected, representativeOnlyCount, visible: groupedLordVisible.rank, groupedRankShowsLord }));
const nameTerm = '神巫';
const nameExpected = { s2: s2SearchRecords.filter(r => compSearchMatch(r, nameTerm)).length, history: compsRecords.filter(r => compSearchMatch(r, nameTerm)).length, rank: compTopTenMatchCount(nameTerm) };
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = '神巫'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
const nameVisible = await visibleCompCounts();
check('阵容：按阵容名搜索', nameVisible.s2 === Math.min(nameExpected.s2, firstCompBatch) && nameVisible.history === Math.min(nameExpected.history, firstCompBatch) && nameVisible.rank === nameExpected.rank && nameVisible.s2 > 0, JSON.stringify({ nameExpected, nameVisible }));
const publicLord = publicLineupRows.find((row) => row.lords.length)?.lords[0];
const publicLordExpected = publicLineupRows.filter((row) => compSearchMatch(row, '', publicLord)).length;
await ev(`(() => { const input = document.querySelector('#comp-search'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); const select = document.querySelector('#comp-lord'); select.value = ${JSON.stringify(publicLord)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
const publicLordVisible = await visiblePublicCounts();
check('阵容：按公开榜关联棋手筛选显示对应阵容', publicLordVisible.current === publicLordExpected && publicLordExpected > 0, JSON.stringify({ publicLord, publicLordExpected, publicLordVisible }));
const selectedLord = '姜导';
const lordOnlyExpected = { s2: s2SearchRecords.filter(r => compSearchMatch(r, '', selectedLord)).length, history: compsRecords.filter(r => compSearchMatch(r, '', selectedLord)).length, rank: compTopTenMatchCount('', selectedLord) };
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); const select = document.querySelector('#comp-lord'); select.value = '姜导'; select.dispatchEvent(new Event('change', { bubbles: true })); })()");
const lordOnlyVisible = await visibleCompCounts();
check('阵容：按棋手筛选结果分批显示', lordOnlyVisible.s2 === Math.min(lordOnlyExpected.s2, firstCompBatch) && lordOnlyVisible.history === Math.min(lordOnlyExpected.history, firstCompBatch) && lordOnlyVisible.rank === lordOnlyExpected.rank && (lordOnlyVisible.s2 + lordOnlyVisible.history) > 0, JSON.stringify({ lordOnlyExpected, lordOnlyVisible }));
const lordExpected = { s2: s2SearchRecords.filter(r => compSearchMatch(r, searchTerm, selectedLord)).length, history: compsRecords.filter(r => compSearchMatch(r, searchTerm, selectedLord)).length, rank: compTopTenMatchCount(searchTerm, selectedLord) };
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = '吕布'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
const lordVisible = await visibleCompCounts();
check('阵容：棋手筛选可与英雄搜索组合且结果分批显示', lordVisible.s2 === Math.min(lordExpected.s2, firstCompBatch) && lordVisible.history === Math.min(lordExpected.history, firstCompBatch) && lordVisible.rank === lordExpected.rank && (lordVisible.s2 + lordVisible.history) > 0, JSON.stringify({ lordExpected, lordVisible }));
await ev("document.querySelector('[data-comp-clear]').click()");
const clearVisible = await visibleCompCounts();
const clearStatus = await txt('#comp-search-status');
check('阵容：清除筛选恢复完整命中数并显示首批结果', clearVisible.s2 === Math.min(s2SearchRecords.length, firstCompBatch) && clearVisible.history === Math.min(compsRecords.length, firstCompBatch) && clearVisible.rank === compRankGroups.length && clearStatus.includes(`历史 ${compsRecords.length} / ${compsRecords.length} 套`) && !await ev("document.querySelector('#comp-search').value || document.querySelector('#comp-lord').value"));
if (compsRecords.length > firstCompBatch) {
  const appended = await ev(`(() => {
    const first = document.querySelector('#historical-comps .cp');
    const more = document.querySelector('#historical-comps [data-comp-more]');
    if (!first || !more || more.hidden) return null;
    more.click();
    return { kept: first === document.querySelector('#historical-comps .cp'), count: document.querySelectorAll('#historical-comps .cp').length };
  })()`);
  check('阵容：显示更多追加下一批并保留已有卡片', appended?.kept && appended.count === Math.min(compsRecords.length, firstCompBatch * 2), JSON.stringify(appended));
}
await ev("(() => { const input = document.querySelector('#comp-search'); input.value = '绝无此阵容'; input.dispatchEvent(new Event('input', { bubbles: true })); })()");
const noMatchVisible = await visibleCompCounts();
check('阵容：全部来源无匹配时显示提示并收起空榜单', noMatchVisible.s2 === 0 && noMatchVisible.history === 0 && noMatchVisible.rank === 0 && await ev("!document.querySelector('#comp-search-empty').hidden && ['#public-popular', '#wiki-lineups', '#s2-comps', '#historical-comps'].every((selector) => document.querySelector(selector).hidden)"));
await ev("document.querySelector('[data-comp-clear]').click()");
const restoredAfterEmpty = await visibleCompCounts();
check('阵容：无结果后清除可恢复列表和榜单区块', restoredAfterEmpty.s2 === Math.min(s2SearchRecords.length, firstCompBatch) && restoredAfterEmpty.history === Math.min(compsRecords.length, firstCompBatch) && restoredAfterEmpty.rank === compRankGroups.length && await ev("['#public-popular', '#wiki-lineups', '#s2-comps', '#historical-comps', '#historical-comps .cprank'].every((selector) => !document.querySelector(selector).hidden)"));
const grandPrixOnlyName = LIVE_STATS.grandPrix.find(({ name }) => name && !LIVE_STATS.peak.some((row) =>
  compSearchMatch({ ...row, lords: row.commanders.map(({ name }) => name) }, name)))?.name;
if (grandPrixOnlyName) {
  await ev(`document.querySelector('#live-mode-tabs [data-live-mode="peak"]').click()`);
  await ev(`(() => { const input = document.querySelector('#comp-search'); input.value = ${JSON.stringify(grandPrixOnlyName)}; input.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  const zeroPeak = await ev(`({ sectionHidden: document.querySelector('#live-comps').hidden, resultsHidden: document.querySelector('#live-comps-results').hidden, tabsVisible: [...document.querySelectorAll('#live-mode-tabs button')].every((button) => button.getClientRects().length > 0), empty: document.querySelector('#live-comps-empty')?.textContent.trim(), peakCount: document.querySelector('#live-mode-tabs [data-live-mode="peak"]')?.textContent })`);
  check('阵容：搜索无巅峰赛结果后仍保留赛制切换和空状态', !zeroPeak.sectionHidden && zeroPeak.resultsHidden && zeroPeak.tabsVisible && zeroPeak.empty?.includes('当前赛制没有') && zeroPeak.peakCount?.includes('0 套匹配'), JSON.stringify(zeroPeak));
  await ev(`document.querySelector('#live-mode-tabs [data-live-mode="grandPrix"]').click()`);
  check('阵容：同一搜索可切到有结果的万象大赛', await ev(`[...document.querySelectorAll('#live-comps [data-live-item]:not([hidden])')].some((row) => row.textContent.includes(${JSON.stringify(grandPrixOnlyName)})) && !document.querySelector('#live-comps-results').hidden`));
  await ev(`document.querySelector('[data-comp-clear]').click()`);
  await ev(`document.querySelector('#live-mode-tabs [data-live-mode="peak"]').click()`);
}
// 后续校验下架卡、变阵和复制，先展开两份档案的全部批次。
const archiveTotals = { s2: s2SearchRecords.length, history: compsRecords.length };
const loadedArchives = await ev(`(() => Object.fromEntries(Object.entries(${JSON.stringify(archiveTotals)}).map(([scope, total]) => {
  const grid = document.querySelector('[data-comp-grid="' + scope + '"]');
  const more = document.querySelector('[data-comp-more="' + scope + '"]');
  for (let n = ${firstCompBatch}; n < total && more && !more.hidden; n += ${firstCompBatch}) more.click();
  return [scope, { count: grid?.querySelectorAll('.cp').length ?? 0, done: !more || more.hidden }];
})))()`);
check('阵容：点显示更多后两份档案的卡片与数据一致', Object.entries(archiveTotals).every(([scope, total]) => loadedArchives?.[scope].count === total && loadedArchives[scope].done), JSON.stringify(loadedArchives));
check('阵容：含下架牌的记录保留档案标记', await ev(`document.querySelectorAll('#historical-comps .cp .archived').length`) === compsMeta.withRetiredHeroes);
if (compsMeta.withRetiredHeroes) {
  check('阵容：下架牌保留旧图标，旧阵容不链接到当前打法', await ev(`(() => {
    const archives = [...document.querySelectorAll('#historical-comps .cp .archived')].map((el) => el.closest('.cp'));
    return archives.every((el) => !el.querySelector('.cpgo') && el.querySelector('.chi[title="已下架的旧版英雄"] img') && el.querySelector('[data-copy]').textContent.includes('旧阵容码'));
  })()`));
}
// 阵容榜：按 rosterKey 去重后取平均名次最好的 10 组，排在 112 张卡之前。
check('阵容榜：10 行', await ev(`document.querySelectorAll('#historical-comps .cprank .cpr').length`) === 10);
check('阵容榜：在卡牌网格之前', await ev(`(() => { const k = document.querySelector('#historical-comps .cprank'); const g = document.querySelector('#historical-comps .cpgrid'); return !!k && !!g && !!(k.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING); })()`));
check('阵容榜：名次 1–10 且平均名次升序、两位小数', await ev(`(() => {
  const rank = [...document.querySelectorAll('#historical-comps .cprank .cpr .rank')].map(x => x.textContent.trim());
  const m = [...document.querySelectorAll('#historical-comps .cprank .cpr .rnum')].map(x => x.textContent.trim());
  return rank.join(',') === '1,2,3,4,5,6,7,8,9,10' && m.every(x => /^\\d\\.\\d\\d$/.test(x)) && m.every((x, i) => !i || +x >= +m[i - 1]);
})()`));
check('阵容榜：一行一套阵容，没有重复', await ev(`(() => {
  const n = [...document.querySelectorAll('#historical-comps .cprank .cpr .cprn b')].map(x => x.textContent.trim());
  return n.length === 10 && new Set(n).size === 10 && n.every(x => x && !/[\\r\\n]/.test(x));
})()`));
check('阵容榜：同阵容合并的行标出套数', await ev(`[...document.querySelectorAll('#historical-comps .cprank .cprn .src')].some(x => /^共 \\d+ 套同阵容$/.test(x.textContent.trim()))`));
check('阵容榜：场次带千分位', await ev(`[...document.querySelectorAll('#historical-comps .cprank .cprg')].some(x => /^[\\d,]+ 局$/.test(x.textContent.trim()) && x.textContent.includes(','))`));
const cpNote = (await txt('.cprank .cprh .src')) || '';
check('阵容榜：口径写全服，不写没抓到的「近 7 天」', cpNote.includes('全服（allPlayers）') && cpNote.includes('平均名次升序') && !cpNote.includes('近 7 天'), cpNote);
const cpSample = typeof compsMeta?.statsSampleCount === 'number' ? `${compsMeta.statsSampleCount.toLocaleString('en-US')} 局样本` : '';
const cpFetched = typeof compsMeta?.statsFetchedAt === 'string' ? compsMeta.statsFetchedAt.slice(0, 10) : '';
check('阵容榜：样本数和更新日期', !!cpSample && !!cpFetched && cpNote.includes(cpSample) && cpNote.includes(cpFetched), cpNote);
check('阵容榜：每行有吃鸡率、前三率、棋手、场次', await ev(`(() => {
  const rows = [...document.querySelectorAll('#historical-comps .cprank .cpr')];
  return rows.length === 10 && rows.every(x => {
    const s = x.querySelector('.cprst');
    return !!s && s.textContent.includes('吃鸡') && s.textContent.includes('前三') && /[\\d,]+ 局/.test(s.textContent) && !!x.querySelector('.cprl .cpl');
  });
})()`));
const firstByRoster = new Map();
for (const r of compsRecords) if (r.st && !firstByRoster.has(r.rosterKey)) firstByRoster.set(r.rosterKey, r);
const topHasRetired = [...firstByRoster.values()]
  .sort((a, b) => a.st.m - b.st.m || b.st.n - a.st.n).slice(0, 10)
  .map((r) => r.heroes.some((h) => Object.hasOwn(compsMeta.retiredHeroes || {}, h)));
check('阵容榜：下架牌不链接现役攻略，未匹配的行写明', await ev(`(() => {
  const retired = ${JSON.stringify(topHasRetired)};
  const rows = [...document.querySelectorAll('#historical-comps .cprank .cpr')];
  return rows.length === retired.length && rows.every((x, i) => {
    const link = x.querySelector('.cpra a[href^="/r/"]');
    const note = x.querySelector('.cpra .src')?.textContent;
    return retired[i] ? !link && note === '历史阵容 · 含下架牌' : !!link || note === '暂无对应打法';
  });
})()`));
check('阵容：有统计的显示登场率和平均名次', await ev(`(() => { const s = document.querySelector('#historical-comps .cp .stats'); return !!s && s.textContent.includes('登场率') && s.textContent.includes('平均名次'); })()`));
check('阵容：没有统计的写「暂无统计」且不出现 0', await ev(`(() => { const s = [...document.querySelectorAll('#historical-comps .cp .src')].find(x => x.textContent === '暂无统计'); if (!s) return false; const cp = s.closest('.cp'); return !cp.querySelector('.stats') && !/\\b0%/.test(cp.textContent); })()`));
check('阵容：英雄图标已加载', await ev(`(async () => { const i = document.querySelector('#historical-comps .cpgrid .chi img'); if (!i) return false; i.scrollIntoView({ block: 'center' }); await Promise.race([i.decode().catch(() => {}), new Promise(r => setTimeout(r, 4000))]); return i.naturalWidth > 0; })()`));
check('阵容：变阵详情按需渲染', await ev(`(() => { const ds = [...document.querySelectorAll('#historical-comps .cp details.cpv')]; return ds.length === ${compsRecords.filter((r) => Array.isArray(r.vars)).length} && ds.every(d => !d.querySelector('li') && 'lazyVariants' in d.dataset); })()`));
await ev(`(() => { const d = document.querySelector('#historical-comps .cp details.cpv'); d.open = true; })()`); await sleep(300);
check('阵容：展开变阵时显示换人和场次', await ev(`(() => { const d = document.querySelector('#historical-comps .cp details.cpv'); const li = d.querySelector('li'); return d.open && !!li && !('lazyVariants' in d.dataset) && (li.querySelector('.sw b.up') || li.querySelector('.sw b.dn')) && li.textContent.includes('局'); })()`));
await ev(`document.querySelector('#historical-comps .cp .chi[data-card]').click()`); await sleep(400);
check('阵容：点英雄开查牌抽屉', await ev(`document.querySelector('#sheet').open && !!document.querySelector('#panel h2')`));
await ev(`document.querySelector('#sheet').close()`);
check('阵容：底部有社区内容说明', await ev(`[...document.querySelectorAll('.small')].some(p => p.textContent.includes('玩家原创'))`));
check('阵容：每张卡都有复制阵容码按钮', await ev(`(() => { const cards = [...document.querySelectorAll('#historical-comps .cpgrid .cp')]; return cards.length > 0 && cards.every(c => c.querySelector('.cpft [data-copy]')); })()`));
const cpCopy = await ev(`(async () => {
  window.__copied = null;
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x) => { window.__copied = x; } } }); } catch {}
  const b = document.querySelector('#historical-comps .cpgrid .cp .cpft [data-copy]');
  const want = b.dataset.copy;
  b.click();
  await new Promise((r) => setTimeout(r, 250));
  return { want, got: window.__copied, text: b.textContent.trim(), archived: b.hasAttribute('data-retired'), toast: document.querySelector('#toast').textContent };
})()`);
check('阵容：点复制写入阵容码、按钮变「已复制」并提示', !!cpCopy && cpCopy.got === cpCopy.want && cpCopy.text === '已复制' && cpCopy.toast.includes(cpCopy.archived ? '可能无法导入' : '阵容码已复制'), JSON.stringify(cpCopy));
check('阵容：匹配到路线的卡有 data-r 链接，没匹配的不显示', await ev(`(() => {
  const cards = [...document.querySelectorAll('#historical-comps .cpgrid .cp')];
  const links = cards.map(c => c.querySelector('.cpft .cpgo[data-r]')).filter(Boolean);
  return links.length >= 1 && links.length < cards.length && links.every(a => a.dataset.r === a.getAttribute('href').slice(3) && /^\\/r\\//.test(a.getAttribute('href')));
})()`));
const s2 = compsData.currentSeason;
if (s2) {
  check('历史 S2：保留版本、时间窗和更新日期', (await txt('#s2-comps h2')) === '历史 S2 阵容统计' && (await txt('#s2-comps .hdr p')).includes(s2.meta.version) && (await txt('#s2-comps .hdr p')).includes(`近 ${s2.meta.windowDays} 天`) && (await txt('#s2-comps .hdr p')).includes(s2.meta.statsFetchedAt.slice(0, 10)));
  check('S2：当前数据只列完整核对过的阵容', await ev(`document.querySelectorAll('#s2-comps .cp').length`) === s2.records.length);
  const s2Coverage = await txt('#s2-comps .cpsum');
  const s2DiscoverySource = s2.meta.discoveryScope === 'allPlayers' ? '「全服玩家」来源'
    : s2.meta.discoveryScope === 'topPlayers' ? '「顶尖棋手」来源' : '已核对的候选来源';
  const s2ExcludedSummary = s2.meta.excludedCount > 0 ? `另有 ${s2.meta.excludedCount} 组详情核验未通过，已排除。` : '';
  check('S2：区分候选来源与全服统计，并显示官方核对范围', s2.meta.statsScope === 'allPlayers' && s2Coverage.includes(`从${s2DiscoverySource}按最低 ${s2.meta.discoveryMinimumCount} 场筛得 ${s2.meta.discoveryTotal} 组（${s2.meta.discoveryPageCount} 页），统计口径为全服`) && s2Coverage.includes(`本次抓取的腾讯官网阵容 ${s2.meta.officialFeedPages} 页、${s2.meta.officialFeedRecords} 套`) && s2Coverage.includes(`${s2.meta.officialMatchCount} 组英雄名单完全一致`) && s2Coverage.includes(`详情核验后收录 ${s2.meta.matchedCount} 套，其余候选不收录。${s2ExcludedSummary}共 ${s2.meta.variantsTotal} 条变阵`));
  check('S2：变阵折叠时只显示组内条数，不生成明细 DOM', await ev(`(() => {
    const overview = [...document.querySelectorAll('#s2-comps .cp > .stats')];
    const details = [...document.querySelectorAll('#s2-comps .cpv')];
    const total = details.reduce((n, d) => n + Number(d.querySelector('summary b')?.textContent || 0), 0);
    return overview.length === ${s2.records.length} && details.every(d => !d.querySelector('li') && 'lazyVariants' in d.dataset) && total === ${s2.meta.variantsTotal} && overview.every(el => el.textContent.includes('登场率') && !el.textContent.includes('阵容组内占比'));
  })()`));
  await ev(`(() => { const d = document.querySelector('#s2-comps .cpv'); d.open = true; })()`); await sleep(300);
  check('S2：打开变阵后才显示组内占比', await ev(`(() => { const d = document.querySelector('#s2-comps .cpv'); const stats = d.querySelector('.stats'); return d.open && !!stats && !('lazyVariants' in d.dataset) && stats.textContent.includes('阵容组内占比') && !stats.textContent.includes('登场率'); })()`));
  check('S2：卡片用自己的场次和变阵数，且不与历史 ID 冲突', await ev(`(() => {
    const want = ${JSON.stringify(s2.records.map((r) => ({ code: r.code, games: r.st.n, variants: r.vars.length })))};
    return want.every((r) => {
      const card = document.getElementById('cp-s2-' + r.code);
      return !!card?.closest('#s2-comps') && !card.querySelector('.archived') && card.querySelector('.stats').textContent.includes(r.games.toLocaleString() + ' 局') && Number(card.querySelector('.cpv summary b')?.textContent || 0) === r.variants;
    });
  })()`));
} else check('S2：没有采样文件时不显示空区块', !(await ev(`!!document.querySelector('#s2-comps')`)));
check('历史阵容保留自己的统计日期', (await txt('#historical-comps .hdr p')).includes(compsMeta.statsFetchedAt.slice(0, 10)));
const cpJump = await ev(`(() => { const a = document.querySelector('#historical-comps .cpgrid .cp .cpgo[data-r]'); if (!a) return null; const id = a.dataset.r; a.click(); return { id, path: location.pathname }; })()`);
await sleep(700);
check('阵容：点「去这里看打法」跳到对应路线页', !!cpJump && cpJump.path === '/r/' + cpJump.id && (await ev(`location.pathname`)) === '/r/' + cpJump.id && (await ev(`!!document.querySelector('.rhero')`)), JSON.stringify(cpJump));
if (compsRecords.length > firstCompBatch) {
  const cardId = 'cp-' + compsRecords[firstCompBatch].code;
  await go('/comps#' + cardId, 0);
  let anchor;
  for (let attempt = 0; attempt < 25; attempt++) {
    anchor = await ev(`(() => {
      const card = document.getElementById(${JSON.stringify(cardId)});
      const bounds = card?.getBoundingClientRect();
      return { visible: !!bounds && bounds.top < innerHeight && bounds.bottom > 0, count: document.querySelectorAll('#historical-comps .cp').length };
    })()`);
    if (anchor?.visible) break;
    await sleep(100);
  }
  check('阵容：深链接定位首批以外的历史卡片', anchor?.visible && anchor.count === firstCompBatch + 1, JSON.stringify(anchor));
}

// ---- SEO ----
async function checkPageSeo(label, pathname, key, route) {
  const [title, description] = key === 'route' ? routeSeo(route) : key === 'play' ? playSeo(route) : SEO[key];
  const canonical = pathname === null ? null : SITE + pathname;
  const schema = pageSchema(key, route);
  const fields = [
    ['title', null, title],
    ['meta[name="description"]', 'content', description],
    ['link[rel="canonical"]', 'href', canonical],
    ['meta[property="og:url"]', 'content', canonical],
    ['meta[property="og:title"]', 'content', title],
    ['meta[property="og:description"]', 'content', description],
    ['meta[name="twitter:title"]', 'content', title],
    ['meta[name="twitter:description"]', 'content', description],
    ['meta[name="robots"]', 'content', key === 'play' || key === 'miss' ? 'noindex, follow' : null],
    ['script#page-schema', 'json', schema ? JSON.stringify(schema) : null],
  ];
  const actual = await ev(`${JSON.stringify(fields.map(([selector, attr]) => [selector, attr]))}.map(([selector, attr]) =>
    Array.from(document.head.querySelectorAll(selector), (node) => {
      if (attr !== 'json') return attr ? node.getAttribute(attr) : node.textContent;
      if (node.type !== 'application/ld+json') return 'JSON-LD 类型错误';
      try { return JSON.stringify(JSON.parse(node.textContent)); } catch { return 'JSON-LD 内容错误'; }
    }))`);
  const mismatches = fields.flatMap(([selector, , value], i) => {
    const expected = value === null ? [] : [value];
    return JSON.stringify(actual?.[i]) === JSON.stringify(expected) ? [] : [`${selector}：${JSON.stringify(actual?.[i])}，应为 ${JSON.stringify(expected)}`];
  });
  check(label, !mismatches.length, mismatches.join(' | '));
}
async function checkReferenceText(label, selector, expected) {
  const actual = await ev(`(() => {
    const details = document.querySelector(${JSON.stringify(selector)});
    if (!details) return null;
    details.querySelector('summary')?.click();
    return { open: details.open, text: details.innerText };
  })()`);
  check(label, actual?.open && expected.every((text) => actual.text.includes(text)));
}
await go('/index.html?source=canonical-test');
await checkPageSeo('SEO：/index.html 别名渲染首页并保留规范链接和 WebSite JSON-LD', '/', 'home');
await go('/routes/index.html?source=canonical-test');
await checkPageSeo('SEO：路线总览别名与查询串使用栏目规范链接', '/routes', 'routes');
check('路线总览：使用新的公开来源范围', (await txt('.hdr p')).includes(PUBLIC_SOURCES.meta.whatsYour.startDate));
const routeTiles = await ev(`[...document.querySelectorAll('.rgrid .rt')].map((tile) => ({
  href: tile.getAttribute('href'),
  comboTitle: tile.querySelector('.rt-combo-title')?.textContent.trim(),
  liveTitle: tile.querySelector('.rt-live-title')?.textContent.trim(),
  combo: tile.querySelector('.lr .rl, .lr .src')?.textContent.trim(),
  avg: tile.querySelector('.lr .rnum')?.textContent.trim() || null,
  live: [...tile.querySelectorAll('[data-route-tile-mode]')].map((row) => [row.dataset.routeTileMode, row.textContent.trim()]),
  unmatched: tile.querySelector('.rt-live')?.textContent.includes('当前暂无匹配的终局阵容'),
}))`);
check('路线总览：十套路线保留同体系组合并显示各赛制场次最多的匹配终局组', routeTiles?.length === ROUTES.length &&
  routeTiles.every((tile, i) => {
    const route = ROUTES[i];
    const combo = bestRouteCombination(route, route.lords[0], PUBLIC_SOURCES);
    const expected = liveLineupModes.flatMap((mode) => {
      const top = expectedLiveRouteRows(route, mode)[0];
      const meta = LIVE_STATS.meta[mode];
      return top ? [[mode, `${meta.mode}终局组 · ${meta.snapshotDate} · 平均第 ${top.avg.toFixed(2)} 名 · ${top.count.toLocaleString()} 局`]] : [];
    });
    return tile.href === '/r/' + route.id && tile.comboTitle === '公开组合 · 棋手 × 阵容' &&
      tile.liveTitle === '终局阵容组 · 各赛制场次最多' && tile.combo === (combo ? `${combo.lord} · 同体系组合` : '公开组合待匹配') &&
      tile.avg === (combo?.avg.toFixed(2) ?? null) && tile.unmatched === !expected.length && JSON.stringify(tile.live) === JSON.stringify(expected);
  }));
for (const width of [761, 820]) {
  await size(width, 900);
  const titleLayout = await ev(`(() => {
    const tiles = [...document.querySelectorAll('.rgrid .rt')];
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth;
    return {
      count: tiles.length, overflow,
      labels: tiles.flatMap((tile) => ['.rt-combo-title','.rt-live-title'].map((selector) => {
        const label = tile.querySelector(selector);
        const parent = label?.parentElement;
        const rect = label?.getBoundingClientRect();
        const container = parent?.getBoundingClientRect();
        return !!label && !!parent && !!rect && !!container && rect.width > 0 &&
          rect.left >= container.left - 1 && rect.right <= container.right + 1 &&
          rect.right <= innerWidth + 1 && !parent.hidden;
      })),
    };
  })()`);
  check(`路线总览：${width}px 时两类统计标题不裁切`, titleLayout?.count === ROUTES.length && !titleLayout.overflow && titleLayout.labels.length === ROUTES.length * 2 && titleLayout.labels.every(Boolean), JSON.stringify(titleLayout));
}
await size(390, 844);
await checkWikiLineupRanking('路线总览', PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10));
await checkPublicSources('路线总览');
await checkMoreLineups('路线总览');
await checkLineupBoardLanding('路线总览：点击社区榜入口定位完整榜单', 'wiki-lineups', 'wiki-lineup', PUBLIC_SOURCES.wxqWiki.lineups.length);
await go('/lords');
await checkPageSeo('SEO：棋手页规范链接和元数据', '/lords', 'lords');
const referenceLord = cardsData.lords[0];
const referenceSkill = referenceLord.stages.flatMap((stage) => stage.cards).find((card) => card.name && card.text);
await checkReferenceText('棋手：脚本启动后仍可展开当前棋手与技能资料', '#lord-reference', [referenceLord.name, referenceSkill.name, referenceSkill.text]);
await go('/comps');
await checkPageSeo('SEO：阵容页规范链接和元数据', '/comps', 'comps');
await go('/cards');
await checkPageSeo('SEO：查牌页规范链接和元数据', '/cards', 'cards');
const referenceHero = cardsData.heroes.find(({ name }) => name === ROUTES[0].carry);
await checkReferenceText('查牌：脚本启动后仍可展开当前英雄和技能说明', '#card-reference', [referenceHero.name, referenceHero.text || referenceHero.skills[0].text]);

const seoRoute = ROUTES.find((route) => route.id === 'kaituan');
const guidePath = '/r/' + seoRoute.id;
const playPath = '/play/' + seoRoute.id;
await go(guidePath + '/index.html?source=canonical-test');
await checkPageSeo('SEO：攻略别名规范链接与面包屑 JSON-LD', guidePath, 'route', seoRoute);
const crumbs = await ev(`Array.from(document.querySelectorAll('#view nav[aria-label="面包屑"] :is(a, [aria-current="page"])'), (item) => item.textContent.trim())`);
check('SEO：路线攻略保留可见面包屑', JSON.stringify(crumbs) === JSON.stringify(['首页', '路线攻略', seoRoute.name]), JSON.stringify(crumbs));
await ev(`window.__seoDocument = true; document.querySelector('.rhero a.btn.go')?.click()`);
await waitForPage(playPath);
await checkPageSeo('SEO：开始对局后写入 noindex 并去除攻略 JSON-LD', playPath, 'play', seoRoute);
await ev(`document.querySelector('.pbar .back')?.click()`);
await waitForPage(guidePath);
await checkPageSeo('SEO：对局返回攻略后重建索引元数据', guidePath, 'route', seoRoute);
await ev('history.back()');
await waitForPage(playPath);
await checkPageSeo('SEO：浏览器后退还原对局索引状态', playPath, 'play', seoRoute);
await ev('history.forward()');
await waitForPage(guidePath);
await checkPageSeo('SEO：浏览器前进还原攻略索引状态', guidePath, 'route', seoRoute);

const missingPath = '/seo-regression-unknown-route';
const missingResponse = await fetch(new URL(missingPath, BASE), { redirect: 'manual', signal: AbortSignal.timeout(10000) });
check('SEO：未知路径返回 HTTP 404', missingResponse.status === 404, missingResponse.status);
await missingResponse.arrayBuffer();
await ev(`history.pushState(null, '', ${JSON.stringify(missingPath)}); dispatchEvent(new PopStateEvent('popstate'))`);
await waitForPage(missingPath);
await checkPageSeo('SEO：SPA 404 移除 canonical、og:url 和 JSON-LD 并写入 noindex', null, 'miss');
await ev(`document.querySelector('#view a[href="/"]')?.click()`);
await waitForPage('/');
await checkPageSeo('SEO：从 404 回首页恢复 canonical 和 WebSite JSON-LD', '/', 'home');
check('SEO：对局、攻略、未知路由和首页使用同一份文档切页', await ev('window.__seoDocument === true'));

// 使用 CDP 的 DOM 命令检查关闭 JavaScript 时网页仍提供真实正文和出站到对局的链接。
const staticGuideUrl = new URL(guidePath, BASE).href;
const disableScripts = await send('Emulation.setScriptExecutionDisabled', { value: true });
try {
  await send('Page.navigate', { url: staticGuideUrl });
  let headings = [];
  let playLink;
  for (let attempt = 0; attempt < 50; attempt++) {
    const { result: doc } = await send('DOM.getDocument', { depth: 0 });
    if (doc?.root?.documentURL === staticGuideUrl) {
      const root = { nodeId: doc.root.nodeId };
      const { result } = await send('DOM.querySelectorAll', { ...root, selector: '#view h1' });
      headings = result?.nodeIds ?? [];
      playLink = (await send('DOM.querySelector', { ...root, selector: `#view a[href="${playPath}"]` })).result?.nodeId;
      if (headings.length && playLink) break;
    }
    await sleep(200);
  }
  const node = { nodeId: headings[0] };
  const heading = headings.length && (await send('DOM.getOuterHTML', node)).result?.outerHTML;
  const box = headings.length && (await send('DOM.getBoxModel', node)).result?.model;
  check('SEO：关闭 JavaScript 后仍能看到路线标题和打开对局链接', !disableScripts.error && headings.length === 1 &&
    heading?.includes(seoRoute.name) && box?.width > 0 && box?.height > 0 && !!playLink, heading || '未读取到攻略标题');
} finally {
  await send('Emulation.setScriptExecutionDisabled', { value: false });
}

// 历史档案下载失败时，其余阵容榜仍来自已加载的快照模块。
const compsDownload = new URL('/data/comps.json', BASE).href;
let blockedComps = 0;
const denyCompsDownload = (event) => {
  const message = JSON.parse(event.data);
  if (message.method !== 'Fetch.requestPaused') return;
  blockedComps++;
  void send('Fetch.failRequest', { requestId: message.params.requestId, errorReason: 'BlockedByClient' });
};
ws.addEventListener('message', denyCompsDownload);
await send('Network.setCacheDisabled', { cacheDisabled: true });
await send('Fetch.enable', { patterns: [{ urlPattern: compsDownload }] });
try {
  await send('Page.navigate', { url: new URL('/comps' + still, BASE).href });
  let lineupFallback;
  for (let attempt = 0; attempt < 50; attempt++) {
    lineupFallback = await ev(`(() => {
      if (location.pathname !== '/comps' || !document.querySelector('#comp-search')) return null;
      return {
        live: document.querySelectorAll('#live-comps .live-cp').length,
        public: document.querySelectorAll('#public-popular .public-lineup').length,
        community: document.querySelectorAll('#wiki-lineups .wiki-lineup').length,
        history: document.querySelector('#historical-comps [data-comp-history-unavailable]')?.textContent.trim(),
      };
    })()`);
    if (lineupFallback?.history) break;
    await sleep(200);
  }
  check('阵容：历史档案请求失败后仍可使用实测、公开和社区阵容榜', blockedComps > 0 && lineupFallback?.live > 0 &&
    lineupFallback.public === PUBLIC_SOURCES.whatsYour.lineups.length && lineupFallback.community === PUBLIC_SOURCES.wxqWiki.lineups.length &&
    lineupFallback.history?.includes('历史阵容暂时无法载入'), JSON.stringify({ blockedComps, lineupFallback }));
} finally {
  await send('Fetch.disable');
  await send('Network.setCacheDisabled', { cacheDisabled: false });
  ws.removeEventListener('message', denyCompsDownload);
}

// ---- 宽度 ----
for (const [w, h] of [[320, 760], [390, 844], [820, 1180], [1180, 820], [1440, 900]]) {
  await size(w, h);
  for (const hsh of ['/', '/r/yuhuan', '/play/kaituan?s=3', '/lords', '/comps', '/cards']) { await go(hsh, 900); if (!(await noOverflow())) check(`无横向溢出 ${w} ${hsh}`, false); }
}
check('五种宽度（含 320px）× 6 页无横向溢出', !results.some((r) => r[1].startsWith('无横向溢出 ')));
if (GPU) {
  await size(1180, 820); await go('/?ban=%E6%B2%B3%E6%B4%9B', 3500);
  check('WebGL：首页玻璃画布在画', await ev(`(() => { const c = document.querySelector('#gl'); const g = c.getContext('webgl2'); if (!g) return false; const p = new Uint8Array(4); g.readPixels(c.width >> 1, c.height >> 1, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); return c.width > 100; })()`));
  // 群像图（L[n].small）慢不能挡住答案文字：用 CDP Fetch 把这些图扣住 3s 再放行，#ans 的文字要在打开页面 1s 内出来
  const smalls = new Set(Object.values(FACTS.lords).filter((x) => x.small).map((x) => new URL(x.small, BASE).pathname));
  let held = 0;
  const hold = (e) => {
    const m = JSON.parse(e.data);
    if (m.method !== 'Fetch.requestPaused') return;
    const slow = smalls.has(new URL(m.params.request.url).pathname);
    if (slow) held++;
    setTimeout(() => send('Fetch.continueRequest', { requestId: m.params.requestId }), slow ? 3000 : 0);
  };
  ws.addEventListener('message', hold);
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Image' }] });
  const mark = await send('Page.addScriptToEvaluateOnNewDocument', { source: `new MutationObserver((_, o) => { if (document.querySelector('#ans h2')?.textContent.trim()) { window.__ansAt = performance.now(); o.disconnect(); } }).observe(document, { childList: true, subtree: true });` });
  // 等够 3s 放行 + 停在群像上 + 推开玻璃，后面「没有脚本错误」才能把这段也算进去
  await go('/?ban=%E6%B2%B3%E6%B4%9B', 6000);
  const ansAt = await ev(`window.__ansAt`);
  check('WebGL：群像图晚到 3s，答案文字 1s 内先出来', held > 0 && ansAt < 1000, `扣住 ${held} 张群像图，答案文字 ${ansAt == null ? '没出来' : Math.round(ansAt) + 'ms'}`);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: mark.result.identifier });
  await send('Fetch.disable'); await send('Network.setCacheDisabled', { cacheDisabled: false });
  ws.removeEventListener('message', hold);
}
check('没有脚本错误', errors.length === 0, errors.join(' | '));
check('没有 404', bad.length === 0, bad.slice(0, 5).join(' | '));

ws.close(); proc.kill(); server?.close();
let fail = 0;
for (const [s, n, d] of results) { if (s === 'FAIL') fail++; console.log(s, n, d ? '· ' + d : ''); }
console.log(`${results.length - fail}/${results.length} 通过`);
process.exit(fail ? 1 : 0);
