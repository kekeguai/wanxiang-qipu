// 把 README 里的「十套路线」「S2 热门阵容回顾」两张表按 site/dist/data 重新生成（标记之间的内容会被覆盖）。
//   node scripts/sync_readme.mjs           写回 README.md
//   node scripts/sync_readme.mjs --check   只检查是否同步（CI 用），不同步时退出码 1
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = path.join(ROOT, 'site/dist/data');
// 动态 import 只接受 file:/data:/node: URL；Windows 的 D:\… 会被 ESM loader 拒绝。
// pathToFileURL 同时处理盘符与路径中的空格（转义为 %20）。
const load = (p) => import(pathToFileURL(p).href);
const { ROUTES } = await load(path.join(D, 'plan.js'));
const { FACTS } = await load(path.join(D, 'facts.js'));
const { s2PopularLineups, popularRate } = await load(path.join(D, 's2-popular.js'));
const comps = JSON.parse(readFileSync(path.join(D, 'comps.json'), 'utf8'));
const SITE = 'https://wxq.007.al/';
const TIER = { top: '首选', ok: '可以打', avg: '一般' };
const short = (f) => ({ 三分之地: '三分', 大河流域: '大河' }[f] || f);

const routes = [...ROUTES].sort((a, b) => FACTS.routes[a.id].stat.avg - FACTS.routes[b.id].stat.avg).map((r) => {
  const f = FACTS.routes[r.id];
  return `| [${r.name}](${SITE}r/${r.id}) | ${short(r.faction)} | ${r.carry} | ${r.lords.join('、')} | **${f.stat.avg.toFixed(2)}**（${f.stat.lord}） | ${f.done ? f.done.avg.toFixed(2) : '—'} | ${f.done ? TIER[f.tier] : '新打法'} | ${r.tag} |`;
});
const routeTable = [
  '| 路线 | 阵营 | 主核 | 棋手 | 平均名次<br><sub>棋手的全部对局</sub> | <sub>只算打成的对局</sub> | 档位 | 特点 |',
  '|---|---|---|---|---|---|---|---|',
  ...routes,
].join('\n');

const popular = s2PopularLineups(comps);
const m = comps.currentSeason?.meta;
const cell = (v) => String(v).replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
const popularTable = popular.length ? [
  `万象大赛 · 近 ${m.windowDays} 天 · 全服 · 更新于 ${m.statsFetchedAt.slice(0, 10)}。从 ${m.matchedCount} 套已核对的阵容中按登场率列前 ${popular.length} 套，不代表全榜。`,
  '',
  '| 阵容 | 登场率 | 平均名次 | 场次 |',
  '|---|---:|---:|---:|',
  ...popular.map((r) => `| ${cell(r.name)} | ${popularRate(r.st.a)} | ${r.st.m.toFixed(2)} | ${r.st.n.toLocaleString('en-US')} |`),
  '',
  `[查看阵容与变阵](${SITE}comps)`,
].join('\n') : '暂无已核对的 S2 样本。';

const file = path.join(ROOT, 'README.md');
const before = readFileSync(file, 'utf8');
// Windows 上 core.autocrlf 会把 README 检出成 CRLF，正则按 LF 写；统一按 LF 处理后原样写回
const eol = before.includes('\r\n') ? '\r\n' : '\n';
let after = before.split('\r\n').join('\n');
for (const [key, body] of [['routes', routeTable], ['s2-popular', popularTable]]) {
  const re = new RegExp(`(<!-- ${key}:start -->\\n)[\\s\\S]*?(\\n<!-- ${key}:end -->)`);
  if (!re.test(after)) { console.error(`README 里缺少 <!-- ${key}:start --> / <!-- ${key}:end --> 标记`); process.exit(1); }
  after = after.replace(re, (_, start, end) => start + body + end);
}
if (eol === '\r\n') after = after.split('\n').join('\r\n');
if (process.argv.includes('--check')) {
  if (after !== before) { console.error('README 的路线表或热门回顾和 site/dist/data 不一致：运行 node scripts/sync_readme.mjs'); process.exit(1); }
  console.log('README 表格与数据一致');
} else {
  writeFileSync(file, after);
  console.log(after === before ? 'README 无变化' : 'README 表格已更新');
}
