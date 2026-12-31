// 数据完整性（v5）：plan.js 的每张牌都在官方卡池里、每条路线 7 个阶段齐全、棋盘位置合法、
// facts.js 与 plan.js 对齐、所有引用的图片文件存在、禁用推荐不会推荐被禁的路线。
// node scripts/verify-site.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateCardImages } from './lib/card-images.mjs';
import { buildS2Comps } from './lib/s2-comps.mjs';
import { checkPeakCommanderCoverage } from './lib/datawxq-card-snapshot.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = path.join(ROOT, 'site/dist');
// 动态 import 只接受 file:/data:/node: URL；Windows 的 D:\… 会被 ESM loader 拒绝。
// pathToFileURL 同时处理盘符与路径中的空格（转义为 %20）。
const load = (p) => import(pathToFileURL(p).href);
const { STAGES, BANS, ROUTES, TRAPS, RULES } = await load(path.join(D, 'data/plan.js'));
const { FACTS } = await load(path.join(D, 'data/facts.js'));
const { PUBLIC_SOURCES } = await load(path.join(D, 'data/public-sources.js'));
const { LIVE_STATS } = await load(path.join(D, 'data/datawxq-snapshot.js'));
const { ICONS } = await load(path.join(D, 'data/icons.js'));
const cards = JSON.parse(readFileSync(path.join(D, 'data/cards.json')));
const art = JSON.parse(readFileSync(path.join(D, 'data/art.json')));
const sectionNames = Object.fromEntries(['heroes', 'effects', 'equipment', 'talents'].map((k) => [k, new Set(cards[k].map((c) => c.name))]));
const { heroes: heroNames, equipment: equipmentNames, talents: talentNames } = sectionNames;
const allNames = new Set(Object.values(sectionNames).flatMap((names) => [...names]));
const fails = [];
const ok = (c, m) => { if (!c) fails.push(m); };
const file = (p) => ok(p && existsSync(path.join(D, p)), `缺文件 ${p}`);
const imageProblems = validateCardImages(cards, (p) => p && existsSync(path.join(D, p)));
for (const problem of imageProblems) ok(false, problem);

ok(STAGES.length === 7, '阶段数');
for (const r of ROUTES) {
  const f = FACTS.routes[r.id];
  ok(f, `${r.id} 没有 facts`);
  ok(heroNames.has(r.carry), `${r.id} 主核 ${r.carry}`);
  ok(heroNames.has(r.sig), `${r.id} 标志英雄 ${r.sig}`);
  ok(r.board.some((b) => b.h === r.carry), `${r.id} 棋盘里没有主核`);
  const seen = new Set();
  for (const b of r.board) {
    ok(heroNames.has(b.h), `${r.id} 棋盘 ${b.h}`);
    ok(b.r >= 1 && b.r <= 4 && b.c >= 1 && b.c <= 7, `${r.id} 位置越界 ${b.h}`);
    ok(!seen.has(b.r + ',' + b.c), `${r.id} 位置重复 ${b.h}`); seen.add(b.r + ',' + b.c);
  }
  ok(r.board.length <= 7, `${r.id} 超过 7 人`);
  for (const s of STAGES) {
    const x = r.stages[s.id];
    ok(x, `${r.id} 缺阶段 ${s.id}`);
    if (!x) continue;
    if (s.kind === 'auction') { ok(x.bid?.length >= 2, `${r.id} ${s.id} 拍品少于 2`); for (const [h, cap] of x.bid) { ok(allNames.has(h), `${r.id} ${s.id} 拍品 ${h}`); ok(cap > 0 && cap <= 15, `${r.id} ${s.id} 出价 ${cap}`); } }
    else { ok(x.buy?.length >= 1 && x.do?.length >= 1, `${r.id} ${s.id} 空`); for (const h of x.buy) ok(allNames.has(h), `${r.id} ${s.id} 买 ${h}`); for (const t of x.see || []) ok(talentNames.has(t), `${r.id} ${s.id} 天赋 ${t}`); for (const d of x.do) ok(d.length <= 40, `${r.id} ${s.id} 句子太长：${d}`); }
  }
  // 成型阵容的每个人都应该在某个阶段出现过（对局模式里棋盘会逐步点亮）
  const bought = new Set(Object.values(r.stages).flatMap((x) => [...(x.buy || []), ...(x.bid || []).map((b) => b[0])]));
  for (const b of r.board) ok(bought.has(b.h), `${r.id} 成型阵容里的 ${b.h} 从没出现在购买/拍卖里`);
  for (const t of [...r.talents.must, ...r.talents.good, ...r.talents.avoid]) ok(talentNames.has(t), `${r.id} 天赋 ${t}`);
  for (const g of r.gear) ok(equipmentNames.has(g), `${r.id} 装备 ${g}`);
  for (const n of r.logic) for (const c of n.cards) ok(n.lord ? FACTS.lords[c] : allNames.has(c), `${r.id} 机制 ${c}`);
  for (const l of r.lords) ok(FACTS.lords[l], `${r.id} 棋手 ${l}`);
  for (const p of r.pivots) if (p.to) ok(ROUTES.some((x) => x.id === p.to), `${r.id} 转型到不存在的 ${p.to}`);
  ok(r.idea.length <= 40, `${r.id} 一句话太长`);
  ok(f?.stat?.avg > 1 && f.stat.avg < 6 && f.stat.games > 300, `${r.id} 数字异常`);
  if (f?.splash) file(f.splash.src);
  if (f?.code) ok(/^\d{15,20}$/.test(f.code.key), `${r.id} 阵容码格式`);
  for (const entry of [...(f?.partners?.plus || []), ...(f?.partners?.minus || [])]) ok(heroNames.has(entry.h), `${r.id} 搭档 ${entry.h} 已下架`);
  for (const name of [...(f?.code?.extra || []), ...(f?.code?.missing || [])]) ok(heroNames.has(name), `${r.id} 阵容码引用非现役英雄 ${name}`);
  ok(ICONS[r.faction], `${r.id} 阵营图标`);
}
for (const [ban, v] of Object.entries(BANS)) {
  for (const id of v.picks) {
    const f = FACTS.routes[id];
    ok(f, `${ban} 推荐了不存在的 ${id}`);
    if (ban !== '未知') ok(!f.bans.includes(ban), `禁${ban}时推荐了打不了的 ${id}`);
  }
  ok(FACTS.bans[ban]?.length === v.picks.length, `${ban} facts 不齐`);
}
for (const t of TRAPS) { const d = FACTS.traps.find((x) => x.id === t.id); ok(d && d.uses > 100000 && d.avg >= 3.6, `陷阱 ${t.id}`); if (t.to) ok(ROUTES.some((x) => x.id === t.to), `陷阱 ${t.id} 链接`); }
for (const [n, l] of Object.entries(FACTS.lords)) { file(l.img); file(l.small); file(l.icon); }
// 棋手名单跟着官方卡池走：有多少算多少，但不许漏。
for (const c of cards.lords) ok(FACTS.lords[c.name], `棋手 ${c.name} 不在 facts.lords`);
ok(Object.keys(FACTS.lords).length === cards.lords.length, `棋手数 ${Object.keys(FACTS.lords).length} != 卡池 ${cards.lords.length}`);
for (const c of cards.heroes) {
  // 卡牌弹窗的属性表要显示这 10 项（app.js statTable），缺一项就会少一行，别让它在页面上悄悄消失。
  const s = c.stats || {};
  for (const k of ['hp', 'atk', 'ap', 'phyDefense', 'magDefense', 'criticalRate', 'criticalEffect', 'moveSpeed', 'mana0', 'as']) ok(typeof s[k] === 'number', `${c.name} 缺属性 ${k}`);
}
for (const v of Object.values(art.card)) file(v);
ok(RULES.length >= 6, '规则数');
const whatsYour = PUBLIC_SOURCES.meta?.whatsYour;
const wxqWiki = PUBLIC_SOURCES.meta?.wxqWiki;
ok(/^\d{4}-\d{2}-\d{2}$/.test(whatsYour?.snapshotDate || ''), 'whatsYour.fun 快照日期');
ok(whatsYour?.mode === '巅峰赛' && whatsYour.windowDays > 0 && whatsYour.startDate <= whatsYour.endDate, 'whatsYour.fun 模式和日期范围');
ok(Number.isFinite(whatsYour?.gameCount) && whatsYour.gameCount > 0 && Number.isFinite(whatsYour?.sampleCount) && whatsYour.sampleCount > 0, 'whatsYour.fun 汇总场次与样本');
ok(PUBLIC_SOURCES.whatsYour?.combinations?.length === whatsYour?.combinationCount && whatsYour.combinationCount > 0, 'whatsYour.fun 组合行数量');
ok(PUBLIC_SOURCES.whatsYour?.lineups?.length === whatsYour?.lineupCount && whatsYour.lineupCount > 0, 'whatsYour.fun 阵容行数量');
for (const row of PUBLIC_SOURCES.whatsYour?.combinations || []) {
  ok(row.lord && row.lineup && row.faction && row.avg >= 1 && row.avg <= 6, `whatsYour.fun 组合行不完整 ${row.rank}`);
  for (const percent of [row.sharePct, row.firstPct, row.top3Pct]) ok(percent >= 0 && percent <= 100, `whatsYour.fun 组合行百分比越界 ${row.rank}`);
}
ok(/^\d{4}-\d{2}-\d{2}$/.test(wxqWiki?.snapshotDate || '') && wxqWiki?.lineupCount > 0, '万象棋知识库榜单元数据');
ok(PUBLIC_SOURCES.wxqWiki?.lineups?.length === wxqWiki?.collectedLineupCount && wxqWiki.collectedLineupCount > 0, '万象棋知识库公开条目数量');
for (const row of PUBLIC_SOURCES.wxqWiki?.lineups || []) ok(row.key && row.name && row.uses >= 0 && row.heroes.length > 0 && /^https:\/\//.test(row.url), `万象棋知识库公开条目不完整 ${row.key}`);
// 实测对局快照（datawxq-snapshot.js）：棋手全对局 + 巅峰赛 / 万象大赛阵容组与三神装校验
const liveCardSnapshot = LIVE_STATS.meta?.cardSnapshot;
const currentCardSnapshot = cards.meta?.snapshot;
const liveReference = (valid, message) => {
  if (!valid) ok(false, `${message}。实测卡池 ${liveCardSnapshot || '未记录'}，当前卡池 ${currentCardSnapshot || '未记录'}。请重新导出并导入与当前卡池兼容的 datawxq 快照。`);
};
const liveLordIds = new Map(cards.lords.map((l) => [String(l.id), l.name]));
const liveLordNames = new Set(liveLordIds.values());
const liveSpecialHeroes = new Set(['王维', '始祖熊灵']);
for (const [modeKey, expectedMode] of [['commanders', '巅峰赛'], ['grandPrixCommanders', '万象大赛']]) {
  const meta = LIVE_STATS.meta?.[modeKey];
  const rows = LIVE_STATS[modeKey];
  if (modeKey === 'grandPrixCommanders' && meta === undefined && rows === undefined) continue;
  ok(meta && Array.isArray(rows) && rows.length > 0, `实测${expectedMode}棋手榜缺少数据`);
  if (!meta || !Array.isArray(rows) || !rows.length) continue;
  ok(meta.mode === expectedMode && /^\d{4}-\d{2}-\d{2}$/.test(meta.snapshotDate || ''),
    `实测${expectedMode}棋手榜模式或快照日期异常`);
  ok(Number.isInteger(meta.windowDays) && meta.windowDays > 0, `实测${expectedMode}棋手榜时间窗口异常`);
  ok(meta.count === rows.length && meta.totalGames === rows.reduce((sum, row) => sum + (row?.count ?? 0), 0),
    `实测${expectedMode}棋手榜数量或总场次异常`);
  const hasMinimumCount = Number.isSafeInteger(meta.minimumCount) && meta.minimumCount > 0;
  ok(meta.minimumCount == null || hasMinimumCount, `实测${expectedMode}棋手榜 minimumCount 异常`);
  // 巅峰赛全量覆盖按导入卡池日期判断，已提供的棋手仍逐一校验 ID 和名称。
  if (modeKey === 'commanders') {
    const coverage = checkPeakCommanderCoverage({
      cardSnapshot: liveCardSnapshot, currentSnapshot: currentCardSnapshot,
      count: rows.length, cardCount: cards.lords.length, minimumCount: meta.minimumCount,
      cardCountAtImport: meta.cardCountAtImport,
    });
    if (coverage.error) ok(false, coverage.error);
    if (coverage.notice) console.warn(coverage.notice);
  }
  const ids = new Set();
  for (const row of rows) {
    const { id, name, count, avg, first, top3 } = row ?? {};
    liveReference(liveLordIds.has(id) && liveLordIds.get(id) === name, `实测${expectedMode}棋手未知或 ID 不匹配 ${name}`);
    ok(!ids.has(id), `实测${expectedMode}棋手重复 ${name}`);
    ids.add(id);
    ok(Number.isSafeInteger(count) && count > 0 && Number.isFinite(avg) && avg >= 1 && avg <= 6 &&
      Number.isFinite(first) && Number.isFinite(top3) && first >= 0 && first <= top3 && top3 <= 1,
      `实测${expectedMode}棋手异常 ${name}`);
  }
}
for (const [modeKey, expectedMode] of [['peak', '巅峰赛'], ['grandPrix', '万象大赛']]) {
  const meta = LIVE_STATS.meta?.[modeKey];
  const rows = LIVE_STATS[modeKey] || [];
  ok(meta?.mode === expectedMode && /^\d{4}-\d{2}-\d{2}$/.test(meta?.snapshotDate || '') && rows.length > 0 && rows.length === meta?.collectedCount, `实测 ${expectedMode} 元数据异常`);
  const variantRows = rows.filter((row) => Array.isArray(row.vars));
  const variantTotal = variantRows.reduce((sum, row) => sum + row.vars.length, 0);
  ok(meta?.variantsLineupCount === variantRows.length && meta?.variantsTotal === variantTotal,
    `实测 ${expectedMode} 变阵计数元数据异常`);
  ok(variantRows.length === 0 || Number.isFinite(Date.parse(meta?.variantsCapturedAt)),
    `实测 ${expectedMode} 变阵快照时间异常`);
  for (const row of rows) {
    liveReference(row.key && row.heroes?.length > 0 && row.heroes.every((h) => heroNames.has(h)), `实测 ${expectedMode} 英雄不在现役卡池 ${row.key}`);
    ok(Number.isInteger(row.count) && row.count > 0 && row.avg >= 1 && row.avg <= 6 && row.first >= 0 && row.first <= row.top3 && row.top3 <= 1, `实测 ${expectedMode} 统计越界 ${row.key}`);
    for (const cmd of row.commanders || []) {
      liveReference(liveLordNames.has(cmd.name), `实测 ${expectedMode} 棋手未知 ${row.key} ${cmd.name}`);
      ok(Number.isInteger(cmd.count) && cmd.count > 0, `实测 ${expectedMode} 棋手场次异常 ${row.key} ${cmd.name}`);
    }
    for (const g of row.gear || []) liveReference(heroNames.has(g.hero) && g.items?.length > 0 && g.items.every((it) => equipmentNames.has(it)), `实测 ${expectedMode} 推荐装备异常 ${row.key} ${g.hero}`);
    if (Array.isArray(row.vars)) {
      for (const v of row.vars) {
        ok(v.add.length + v.rem.length >= 1 && Number.isInteger(v.n) && v.n > 0 && v.m >= 1 && v.m <= 6, `实测 ${expectedMode} 变阵异常 ${row.key}`);
        for (const h of [...v.add, ...v.rem]) liveReference(heroNames.has(h) || liveSpecialHeroes.has(h), `实测 ${expectedMode} 变阵英雄未知 ${row.key} ${h}`);
      }
    } else ok(row.vars === null, `实测 ${expectedMode} vars 类型异常 ${row.key}`);
  }
}
for (const p of ['index.html', 'app.js', 'app.css', 'glass.js', 'fonts/shuhei.woff2', 'assets/og.jpg', 'assets/icon.svg', 'robots.txt', 'sitemap.xml']) file(p);

// 阵容页数据（scripts/build_comps_site.mjs 生成）：结构、外键、meta 计数、体积。
// 查牌库没有的牌必须登记在 meta.missing 里，不能悄悄少一行。
const compsPath = path.join(D, 'data/comps.json');
file('data/comps.json');
const comps = existsSync(compsPath) ? JSON.parse(readFileSync(compsPath)) : { meta: {}, records: [] };
const compsRaw = existsSync(compsPath) ? readFileSync(compsPath) : '';
const retired = JSON.parse(readFileSync(path.join(ROOT, 'data/retired-heroes.json'), 'utf8'));
const retiredByName = new Map(retired.map((h) => [h.name, h]));
const listedRetired = new Map(Object.entries(comps.meta?.retiredHeroes || {}));
const usedRetired = new Set();
let nRetired = 0;
for (const [name, img] of listedRetired) {
  ok(!heroNames.has(name) && retiredByName.get(name)?.img === img && /^assets\/c\/[0-9a-f]{24}\.webp$/.test(img), `${name} 下架牌图不在归档表`);
  file(img);
}
function heroInArchive(name) {
  if (!listedRetired.has(name)) return false;
  usedRetired.add(name);
  return true;
}
const lordIcons = new Set(Object.keys(FACTS.lords));
const knownMissingHeroes = new Set(comps.meta?.missing?.heroes || []);
const seenCodes = new Set();
let nStats = 0, nVars = 0, nVarsTotal = 0;
ok(comps.records.length > 0, '阵容数据为空');
ok(comps.records.length === comps.meta.total, '阵容数与 meta.total 不一致');
for (const r of comps.records) {
  // 社区阵容是 17 位雪花号，官方预置是十几到几十的小编号，都是纯数字。
  ok(/^\d{1,20}$/.test(r.code || ''), `阵容码格式 ${r.code}`);
  ok(!seenCodes.has(r.code), `阵容码重复 ${r.code}`);
  seenCodes.add(r.code);
  ok(!!r.name, `${r.code} 没有阵容名`);
  ok(!/[\r\n\t]/.test(r.name), `${r.code} 阵容名里有控制字符`);
  ok(r.name === r.name.trim(), `${r.code} 阵容名首尾有空白`);
  // rosterKey = 「英雄数|英雄 id 升序」，前端靠它给阵容榜去重，格式错了会把两套不同的阵容并成一行。
  const [rkCount, ...rkIds] = String(r.rosterKey || '').split('|');
  ok(/^\d+(\|\d+)+$/.test(r.rosterKey || ''), `${r.code} rosterKey 格式 ${r.rosterKey}`);
  ok(+rkCount === r.heroes.length, `${r.code} rosterKey 的英雄数对不上`);
  ok(rkIds.every((id, i) => !i || id >= rkIds[i - 1]), `${r.code} rosterKey 的 id 没升序`);
  ok(r.heroes.length >= 1, `${r.code} 没有英雄`);
  let historical = false;
  for (const h of r.heroes) {
    if (heroInArchive(h)) {
      historical = true;
      ok(rkIds.includes(String(retiredByName.get(h)?.id)), `${r.code} 下架英雄 ${h} 的 id 被改写`);
    } else ok(heroNames.has(h), `${r.code} 英雄 ${h} 不在查牌库或归档`);
  }
  if (historical) nRetired++;
  ok(r.lords.length >= 1, `${r.code} 没有棋手`);
  for (const l of r.lords) ok(lordIcons.has(l) || (comps.meta?.missing?.lords || []).includes(l), `${r.code} 棋手 ${l} 没有图标也没登记`);
  if (r.st) {
    nStats++;
    ok(r.st.a >= 0 && r.st.a <= 1, `${r.code} 登场率越界`);
    ok(r.st.m > 1 && r.st.m < 7, `${r.code} 平均名次越界`);
    ok(Number.isInteger(r.st.n) && r.st.n > 0, `${r.code} 场次不是正整数`);
  }
  if (!Array.isArray(r.vars)) { ok(r.vars === null, `${r.code} vars 既不是数组也不是 null`); continue; }
  if (!r.vars.length) continue;
  ok(!!r.st, `${r.code} 有变阵却没有统计`);
  nVars++;
  nVarsTotal += r.vars.length;
  for (const v of r.vars) {
    ok(v.add.length + v.rem.length >= 1, `${r.code} 变阵没有换人`);
    for (const h of v.add) {
      ok(heroNames.has(h) || heroInArchive(h) || knownMissingHeroes.has(h), `${r.code} 变阵新增 ${h} 不在查牌库也没登记`);
      ok(!r.heroes.includes(h), `${r.code} 变阵新增 ${h} 本来就在阵容里`);
    }
    for (const h of v.rem) {
      ok(heroNames.has(h) || heroInArchive(h) || knownMissingHeroes.has(h), `${r.code} 变阵移除 ${h} 不在查牌库也没登记`);
      ok(r.heroes.includes(h), `${r.code} 变阵移除 ${h} 不在阵容里`);
      ok(!v.add.includes(h), `${r.code} ${h} 同时新增和移除`);
    }
    ok(Number.isInteger(v.n) && v.n >= 0, `${r.code} 变阵场次异常`);
    if (v.ar != null) ok(v.ar >= 0 && v.ar <= 1, `${r.code} 变阵登场率越界`);
    if (v.m != null) ok(v.m > 1 && v.m < 7, `${r.code} 变阵平均名次越界`);
  }
}
// 校验 S2 独立区块是由同源详情、官网阵容键和现役卡池重新构建的。
const s2Source = path.join(ROOT, 'data', 's2-comps.json');
try {
  const s2 = existsSync(s2Source) ? buildS2Comps(JSON.parse(readFileSync(s2Source, 'utf8')), cards) : null;
  ok(JSON.stringify(comps.currentSeason ?? null) === JSON.stringify(s2), 'S2 阵容区块与构建源不符');
} catch (e) { ok(false, `S2 阵容：${e.message}`); }

ok(nRetired === comps.meta.withRetiredHeroes, 'meta.withRetiredHeroes 对不上');
ok(usedRetired.size === listedRetired.size, 'meta.retiredHeroes 声明了未使用的牌');
ok(nStats === comps.meta.withStats, 'meta.withStats 对不上');
ok(nVars === comps.meta.withVariants, 'meta.withVariants 对不上');
ok(nVarsTotal === comps.meta.variantsTotal, 'meta.variantsTotal 对不上');
// data/comps.json 是构建源，不进前端（站点只发 site/dist/data/comps.json，那份由
// build_comps_site.mjs 裁字段并卡 50KB）。源文件只设一个防止误提交巨型产物的粗上限。
ok(Buffer.byteLength(compsRaw) <= 8 * 1024 * 1024, `data/comps.json 超过 8MB（${Buffer.byteLength(compsRaw)}）`);
ok(readFileSync(path.join(D, 'app.js'), 'utf8').includes("fetch('/data/comps.json', { signal: AbortSignal.timeout(12000) })"), 'app.js 没有异步加载和限时保护 /data/comps.json');
ok(!readFileSync(path.join(D, 'index.html'), 'utf8').includes('preload" href="/data/comps.json"'), '首页提前预加载了非必需的历史阵容档案');
// 页面文案里不应该出现统计术语
const copy = readFileSync(path.join(D, 'app.js'), 'utf8') + readFileSync(path.join(D, 'data/plan.js'), 'utf8');
for (const w of ['名次差', '双重差分', '交互项', '幸存者偏差', '判决', '全站最强', '碾压']) ok(!copy.includes(w), `文案里出现「${w}」`);

// 首抓 HTML 必须独立可读，并按页面用途向搜索引擎提供规范地址、索引策略和元数据。
const { SITE, SITE_NAME, SEO, PAGES, routeSeo, playSeo } = await load(path.join(D, 'data/seo.js'));
const decodeHtml = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, entity) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[entity]));
const textOf = (s) => decodeHtml(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const tags = (source, tag) => [...source.matchAll(new RegExp('<' + tag + '\\b[^>]*>', 'gi'))].map(([markup]) =>
  Object.fromEntries([...markup.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, key, quoted, singleQuoted]) => [key, decodeHtml(quoted ?? singleQuoted)])));
const hrefs = (source) => tags(source, 'a').map((tag) => tag.href);
const expectSingle = (values, expected, message) => {
  ok(expected === null ? values.length === 0 : values.length === 1 && values[0] === expected,
    `${message}（实际 ${JSON.stringify(values)}）`);
};
const cardSnapshot = String(cards.meta?.snapshot || '');
const cardsDate = /^\d{8}$/.test(cardSnapshot) ? cardSnapshot.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : '';
const publicDate = String(PUBLIC_SOURCES.meta?.whatsYour?.snapshotDate || '');
const expectedFooter = `更新于 公开数据 ${publicDate} · 卡池 ${cardsDate}`;
const expectedBrand = `公开数据 ${publicDate}`;
const routedPages = [
  { key: 'home', path: '/', meta: SEO.home },
  ...PAGES.map((page) => ({ ...page, meta: SEO[page.key] })),
  ...ROUTES.flatMap((route) => [
    { key: 'route', path: '/r/' + route.id, meta: routeSeo(route), route },
    { key: 'play', path: '/play/' + route.id, meta: playSeo(route), route },
  ]),
];
const hubContent = {
  lords: cards.lords.map((lord) => lord.name),
  comps: ['巅峰赛', '万象大赛', PUBLIC_SOURCES.whatsYour.lineups[0].name, PUBLIC_SOURCES.wxqWiki.lineups[0].name],
  cards: ['英雄', '效果牌', '装备', '天赋', ...new Set(ROUTES.map((route) => route.carry))],
  rules: RULES.map((rule) => rule.title),
};
const seenTitles = new Map();
const seenDescriptions = new Map();
for (const page of [...routedPages, { key: 'miss', path: null, meta: SEO.miss }]) {
  const { key, route } = page;
  const rel = key === 'miss' ? '404.html' : path.posix.join(page.path.slice(1), 'index.html');
  const fp = path.join(D, rel);
  if (!existsSync(fp)) {
    ok(false, `缺静态页 ${rel}（先跑 node scripts/build_seo_pages.mjs）`);
    continue;
  }
  const html = readFileSync(fp, 'utf8');
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  const canonical = page.path === null ? null : SITE + page.path;
  const [title, description] = page.meta;
  expectSingle(tags(head, 'link').filter((tag) => tag.rel === 'canonical').map((tag) => tag.href), canonical, `${rel} canonical 应为 ${canonical}`);
  expectSingle([...head.matchAll(/<title>([\s\S]*?)<\/title>/gi)].map(([, value]) => decodeHtml(value)), title, `${rel} title 与 data/seo.js 不一致`);
  const metas = tags(head, 'meta');
  for (const [field, name, expected] of [
    ['name', 'description', description],
    ['property', 'og:title', title],
    ['property', 'og:description', description],
    ['property', 'og:url', canonical],
    ['name', 'twitter:title', title],
    ['name', 'twitter:description', description],
    ['name', 'robots', key === 'play' || key === 'miss' ? 'noindex, follow' : null],
  ]) expectSingle(metas.filter((tag) => tag[field] === name).map((tag) => tag.content), expected, `${rel} ${name} 应为 ${expected}`);
  for (const [label, seen, value] of [['title', seenTitles, title], ['description', seenDescriptions, description]]) {
    ok(!!value && !seen.has(value), `${rel} 的 ${label} 为空或与 ${seen.get(value)} 重复`);
    seen.set(value, rel);
  }
  ok(html.includes(expectedFooter), `${rel} 页脚日期不等于数据日期`);
  ok(!/更新于 2026-11-19/.test(html), `${rel} 仍含旧页脚日期`);
  const brand = html.match(/<a class="brand" href="\/">万象棋谱<small>([^<]*)<\/small><\/a>/)?.[1] ?? null;
  ok(brand === expectedBrand, `${rel} 品牌版本应为 ${expectedBrand}，实际 ${brand ?? '缺失'}`);

  const main = html.match(/<main\b[^>]*\bid="view"[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? '';
  const body = textOf(main);
  const headings = [...main.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map(([, value]) => textOf(value));
  ok(headings.length === 1 && !!headings[0] && body.length > headings[0].length && !body.includes('载入中…'), `${rel} 缺可首抓的正文和唯一 H1`);
  for (const content of hubContent[key] || []) ok(body.includes(content), `${rel} 正文缺 ${content}`);
  const links = hrefs(main);
  if (key === 'home' || key === 'routes') {
    for (const guide of ROUTES) ok(links.includes('/r/' + guide.id) && body.includes(guide.name), `${rel} 缺 ${guide.name} 的正文链接`);
  }
  if (key === 'route') {
    expectSingle(headings, route.name, `${rel} H1 应为路线名`);
    for (const content of [route.idea, route.carry, ...route.lords, ...route.board.map((slot) => slot.h), ...STAGES.map((stage) => stage.name)]) {
      ok(body.includes(content), `${rel} 路线正文缺 ${content}`);
    }
    ok(links.includes('/play/' + route.id), `${rel} 缺开始对局链接`);
    const crumb = main.match(/<nav\b[^>]*\baria-label="面包屑"[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? '';
    const crumbText = textOf(crumb);
    const positions = ['首页', '路线攻略', route.name].map((label) => crumbText.indexOf(label));
    ok(hrefs(crumb).join(' ') === '/ /routes' && positions.every((p, i) => p > (positions[i - 1] ?? -1)) && crumb.includes('aria-current="page"'), `${rel} 缺可见面包屑`);
  }
  if (key === 'play') ok(body.includes(route.name) && links.includes('/r/' + route.id), `${rel} 缺路线名或返回攻略链接`);
  if (key === 'miss') ok(links.includes('/'), '404.html 缺返回首页链接');

  const schemas = [...head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(([, attrs]) => /\btype="application\/ld\+json"/.test(attrs));
  const hasSchema = key === 'home' || key === 'route';
  ok(schemas.length === Number(hasSchema), `${rel} JSON-LD 数量不符`);
  if (hasSchema && schemas[0]) {
    const [, attrs, raw] = schemas[0];
    ok(/\bid="page-schema"/.test(attrs), `${rel} JSON-LD 缺 page-schema 标识`);
    try {
      const schema = JSON.parse(raw);
      ok(schema['@context'] === 'https://schema.org', `${rel} JSON-LD @context 不符`);
      if (key === 'home') {
        ok(schema['@type'] === 'WebSite' && schema.name === SITE_NAME && schema.url === canonical && schema.inLanguage === 'zh-CN', '首页 WebSite JSON-LD 不符');
      } else {
        const expected = [[1, '首页', SITE + '/'], [2, '路线攻略', SITE + '/routes'], [3, route.name, canonical]];
        const crumbs = schema.itemListElement;
        ok(schema['@type'] === 'BreadcrumbList' && Array.isArray(crumbs) && crumbs.length === expected.length && crumbs.every((item, i) =>
          item?.['@type'] === 'ListItem' && [item.position, item.name, item.item].every((field, j) => field === expected[i][j])), `${rel} 面包屑 JSON-LD 不符`);
      }
    } catch (e) { ok(false, `${rel} JSON-LD 无效：${e.message}`); }
  }
}
const sitemap = readFileSync(path.join(D, 'sitemap.xml'), 'utf8');
const locs = [...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]);
const indexable = routedPages.filter((page) => page.key !== 'play');
for (const page of indexable) ok(locs.includes(SITE + page.path), `sitemap 缺 ${SITE + page.path}`);
ok(locs.length === indexable.length, `sitemap 地址数 ${locs.length} != 可索引页 ${indexable.length}`);
ok(new Set(locs).size === locs.length, 'sitemap 有重复地址');
ok(!/<(?:changefreq|priority|lastmod)\b/i.test(sitemap), 'sitemap 含无来源的 lastmod 或频率、优先级标记');
const robots = readFileSync(path.join(D, 'robots.txt'), 'utf8');
ok(/^User-agent:\s*\*\s*$/im.test(robots) && /^Allow:[ \t]*\/[ \t]*$/im.test(robots) && !/^Disallow:[ \t]*[^ \t\r\n#]/im.test(robots), 'robots.txt 应允许抓取全部页面');
expectSingle([...robots.matchAll(/^Sitemap:[ \t]*(\S+)[ \t]*$/gim)].map(([, url]) => url), SITE + '/sitemap.xml', 'robots.txt Sitemap 地址错误');
ok(readFileSync(path.join(D, 'app.js'), 'utf8').includes("from './data/seo.js'"), 'app.js 没有从 data/seo.js 取 SEO 元数据');
// 部署配置必须和生成的路由一致，包含可访问但不索引的对局页。
const vercel = JSON.parse(readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const rewrites = vercel.rewrites || [];
const rewriteMap = new Map(rewrites.map((x) => [x.source, x.destination]));
const rewritePages = routedPages.slice(1);
ok(rewrites.length === rewriteMap.size, 'vercel.json 有重复 rewrite');
for (const page of rewritePages) {
  const dest = rewriteMap.get(page.path);
  ok(dest === page.path + '/index.html', `vercel.json 缺 ${page.path} 的 rewrite（实际 ${dest}）`);
  ok(dest && existsSync(path.join(D, dest.replace(/^\//, ''))), `rewrite 目标文件不存在：${dest}`);
}
const orphan = [...rewriteMap.keys()].filter((pathname) => !rewritePages.some((page) => page.path === pathname));
ok(orphan.length === 0, `vercel.json 有指向不存在页面的 rewrite：${orphan.join(', ')}`);

// 快照、模板或构建逻辑改动后，已跟踪的 HTML 和 sitemap 必须与当前输入一致。
const seoBuild = spawnSync(process.execPath, ['scripts/build_seo_pages.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
ok(seoBuild.status === 0, `静态 SEO 产物校验失败：${seoBuild.error?.message || [seoBuild.stdout, seoBuild.stderr].filter(Boolean).join('\n').trim()}`);

console.log(fails.length ? fails.join('\n') : 'OK');
console.log(`${ROUTES.length} 条路线 · ${Object.keys(BANS).length} 种禁用 · ${TRAPS.length} 个陷阱 · ${fails.length} 个问题`);
process.exit(fails.length ? 1 : 0);
