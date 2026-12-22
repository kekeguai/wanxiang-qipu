// 语义级变更检测：区分「官方卡池真的变了」和「只是日期戳变了」。
//
// cards.json 的 meta.snapshot/meta.patch、facts.js 的 built 和 release.json 的 release 每日变化，
// 生成页面页脚的卡池日期也会变。它们会制造空 PR，因此分别忽略时间字段，并比较其余语义内容。
//
// 另外 release.json 的 files 是 site/dist 每个文件的 SHA-256，cards.json/facts.js 因为日期变，
// 它们的哈希也必然变，所以比对清单时把两项一并去掉。其余字段的比较会报告真实内容变化。
//
// 退出码：0 = 没有真实数据变更；2 = 有真实变更；1 = 出错（生成物缺失、HEAD 里读不到原文件、
// git 或 JSON 解析失败等），此时判断不了有没有变更，调用方必须当失败处理，不能当成有变更去开 PR。
// node scripts/check_real_diff.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CARDS = 'site/dist/data/cards.json';
const FACTS = 'site/dist/data/facts.js';
const REL = 'site/dist/release.json';
const IGNORE = new Set([CARDS, FACTS, REL]);

// Windows 上这个仓库可能属于别的用户（dubious ownership），只对本仓库路径放行，不写全局配置。
const SAFE = ['-c', `safe.directory=${ROOT.replace(/\\/g, '/')}`];
const git = (...args) => execFileSync('git', [...SAFE, ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const lines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);

// 显式的出错路径：打印原因后退出 1。未捕获的异常（git 失败、JSON 解析失败等）Node 默认也以 1 退出。
function fail(msg) {
  console.error(`check_real_diff 出错：${msg}`);
  process.exit(1);
}

// HEAD 里的原文件。HEAD 里没有这个文件或 git 出错时直接抛异常（退出码 1），不再吞掉当成「有变更」
function head(p) {
  return git('show', `HEAD:${p}`);
}

// cards.json：只忽略 meta.snapshot 和由其生成的 meta.patch，其余逐字段比对
function cardsDiff() {
  // 生成物不在说明前面的生成步骤出了问题，按出错处理，不当成「有变更」
  if (!existsSync(path.join(ROOT, CARDS))) fail(`${CARDS} 没有生成`);
  const a = JSON.parse(head(CARDS));
  const b = JSON.parse(read(CARDS));
  if (a.meta) delete a.meta.snapshot;
  if (b.meta) delete b.meta.snapshot;
  // patch 是 build_data.py 从 snapshot 日期推出来的（20261119 → 11/19），同样天天变。
  if (a.meta) delete a.meta.patch;
  if (b.meta) delete b.meta.patch;
  return JSON.stringify(a) === JSON.stringify(b) ? null : `${CARDS} 内容有变化（已忽略 meta.snapshot/meta.patch）`;
}

// facts.js：只忽略生成日期，其余路线、棋手与数据变更仍需开 PR。
function factsDiff() {
  if (!existsSync(path.join(ROOT, FACTS))) fail(`${FACTS} 没有生成`);
  const validDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const parseFacts = (source) => {
    const match = source.match(/^\/\/ 生成：scripts\/build_facts\.mjs（勿手改）\r?\nexport const FACTS = (\{.*\});\r?\n?$/s);
    if (!match) fail(`${FACTS} 不是可识别的生成文件`);
    return JSON.parse(match[1]);
  };
  const a = parseFacts(head(FACTS));
  const b = parseFacts(read(FACTS));
  if (!validDate(a.built) || !validDate(b.built)) fail(`${FACTS} 缺少有效 built 日期`);
  delete a.built;
  delete b.built;
  return JSON.stringify(a) === JSON.stringify(b) ? null : `${FACTS} 内容有变化（已忽略 built 日期）`;
}

// release.json：忽略 release 时间戳、cards/facts 哈希和 HTML 哈希。HTML 文件在下面逐个比较正文，
// 这样能保留真实 SEO 内容变化，同时排除只更新了页脚卡池日期的哈希差异。
function releaseDiff() {
  if (!existsSync(path.join(ROOT, REL))) fail(`${REL} 没有生成`);
  const a = JSON.parse(head(REL));
  const b = JSON.parse(read(REL));
  delete a.release;
  delete b.release;
  if (a.files) delete a.files['data/cards.json'];
  if (b.files) delete b.files['data/cards.json'];
  if (a.files) delete a.files['data/facts.js'];
  if (b.files) delete b.files['data/facts.js'];
  for (const files of [a.files, b.files]) {
    if (!files) continue;
    for (const name of Object.keys(files)) if (/\.html$/.test(name)) delete files[name];
  }
  return JSON.stringify(a) === JSON.stringify(b) ? null : `${REL} 的文件清单有变化`;
}

function sameHtmlIgnoringCardDate(before, after) {
  const comparable = (html) => html.replace(/\r\n?/g, '\n')
    .replace(/(更新于 公开数据 \d{4}-\d{2}-\d{2} · 卡池 )\d{4}-\d{2}-\d{2}/g, '$1<CARD_DATE>');
  return comparable(before) === comparable(after);
}

// HTML 的真实内容按正文比较，只忽略模板页脚里自动写入的卡池快照日期。
// 其余文件任何 tracked 改动或新增文件都算真实变更。
function otherChanges() {
  const tracked = lines(git('diff', '--name-only', 'HEAD'));
  const untracked = lines(git('ls-files', '--others', '--exclude-standard'));
  const trackedSet = new Set(tracked);
  return [...new Set([...tracked, ...untracked])].filter((p) => {
    if (IGNORE.has(p)) return false;
    if (!trackedSet.has(p) || !/^site\/dist\/.+\.html$/.test(p)) return true;
    if (!existsSync(path.join(ROOT, p))) return true;
    return !sameHtmlIgnoringCardDate(head(p), read(p));
  });
}

const reasons = [cardsDiff(), factsDiff(), releaseDiff()].filter(Boolean);
const other = otherChanges();
if (other.length) {
  const head10 = other.slice(0, 10).join(', ');
  reasons.push(`其他文件有变化（${other.length} 个）：${head10}${other.length > 10 ? ' …' : ''}`);
}

if (!reasons.length) {
  console.log('No real data changes, skip PR');
  process.exit(0);
}
console.log(reasons.join('\n'));
console.log('REAL_CHANGES');
process.exit(2);
