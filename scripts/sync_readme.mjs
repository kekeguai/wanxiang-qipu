// 把 README 里的「十套路线」「当前阵容榜」两张表按 site/dist/data 重新生成（标记之间的内容会被覆盖）。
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
const { PUBLIC_SOURCES } = await load(path.join(D, 'public-sources.js'));
const SITE = 'https://wxq.007.al/';
const short = (f) => ({ 三分之地: '三分', 大河流域: '大河' }[f] || f);

const routes = ROUTES.map((r) => `| [${r.name}](${SITE}r/${r.id}) | ${short(r.faction)} | ${r.carry} | ${r.lords.join('、')} | ${r.tag} |`);
const routeTable = [
  '| 路线 | 阵营 | 主核 | 棋手 | 特点 |',
  '|---|---|---|---|---|',
  ...routes,
].join('\n');

const popular = [...PUBLIC_SOURCES.whatsYour.lineups]
  .sort((a, b) => b.sharePct - a.sharePct || a.rank - b.rank)
  .slice(0, 10);
const m = PUBLIC_SOURCES.meta.whatsYour;
const cell = (v) => String(v).replace(/[\r\n]+/g, ' ').replace(/\|/g, '\\|');
const rate = (value) => `${value.toFixed(1)}%`;
const popularTable = popular.length ? [
  `whatsYour.fun · ${m.mode} · ${m.segment || '页面默认分段'} · ${m.startDate} 至 ${m.endDate} · 快照 ${m.snapshotDate}。公开阵容榜共 ${m.lineupCount} 套，按登场份额列前 ${popular.length} 套。[来源页面](${m.lineupSourceUrl})`,
  '',
  '| 阵容 | 登场份额 | 登顶率 | 前三率 |',
  '|---|---:|---:|---:|',
  ...popular.map((r) => `| ${cell(r.name)} | ${rate(r.sharePct)} | ${rate(r.firstPct)} | ${rate(r.top3Pct)} |`),
  '',
  `[查看当前榜单与历史阵容](${SITE}comps)`,
].join('\n') : '暂无公开阵容榜快照。';

const file = path.join(ROOT, 'README.md');
const before = readFileSync(file, 'utf8');
// Windows 上 core.autocrlf 会把 README 检出成 CRLF，正则按 LF 写；统一按 LF 处理后原样写回
const eol = before.includes('\r\n') ? '\r\n' : '\n';
let after = before.split('\r\n').join('\n');
for (const [key, body] of [['routes', routeTable], ['public-popular', popularTable]]) {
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
