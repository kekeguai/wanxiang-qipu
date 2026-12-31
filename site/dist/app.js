// 万象棋谱 v5
// 页面：/ 开局 · /play/:id 对局 · /r/:id 路线 · /routes · /lords · /comps · /cards · /rules
import { STAGES, BANS, ROUTES, TRAPS, RULES } from './data/plan.js';
import { FACTS } from './data/facts.js';
import { ICONS } from './data/icons.js';
import { Glass, composeAnswer, composeParade } from './glass.js';
import { NOINDEX, PAGES, SITE, SEO, pageSchema, routeSeo, playSeo } from './data/seo.js';
import { PUBLIC_SOURCES } from './data/public-sources.js';
import { LIVE_STATS } from './data/datawxq-snapshot.js';
import { routeCombinations, routeWikiLineups, publicLineupActions, publicLineupStats, indexLineupRecords, liveLineupStats, routeLiveLineups } from './data/public-matches.js';
import { renderCardReference, renderLordReference } from './data/card-reference.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STILL = /[?&]still\b/.test(location.search);
const RM = STILL || matchMedia('(prefers-reduced-motion: reduce)').matches;
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
const R = Object.fromEntries(ROUTES.map((r) => [r.id, r]));
const FIXED_PATHS = new Map(PAGES.map(({ key, path }) => [key, path]));
const F = FACTS.routes;
const L = FACTS.lords;
const view = $('#view');
const sheet = $('#sheet');
const panel = $('#panel');

let CARDS = null, BY = {}, ART = {}, COMPS = { meta: {}, records: [] };
let compsLoaded = false;
let compsFailed = false;
let compsPromise = null;
let INDEXED_ALL_RECORDS = indexLineupRecords([]);
let INDEXED_HISTORY_RECORDS = indexLineupRecords([]);
let INDEXED_S2_RECORDS = indexLineupRecords([]);
let RETIRED_HEROES_SET = new Set();

function routeNeedsComps(firstPart) {
  return !firstPart || firstPart === 'routes' || firstPart === 'r' || firstPart === 'route' || firstPart === 'comps' || firstPart === 'rules';
}

function ensureComps() {
  if (compsLoaded) return Promise.resolve(COMPS);
  if (!compsPromise) {
    compsFailed = false;
    compsPromise = fetch('/data/comps.json', { signal: AbortSignal.timeout(12000) })
      .then((response) => {
        if (!response.ok) throw new Error(`历史阵容 HTTP ${response.status}`);
        return response.json();
      })
      .then((comps) => {
        const seasonRecords = comps?.currentSeason?.records ?? [];
        if (!Array.isArray(comps?.records) || !Array.isArray(seasonRecords)) {
          throw new Error('历史阵容格式无效');
        }
        fixAssets(comps);
        const historyIndex = indexLineupRecords(comps.records);
        const seasonIndex = indexLineupRecords(seasonRecords);
        const combinedIndex = indexLineupRecords([...seasonRecords, ...comps.records]);
        COMPS = comps;
        INDEXED_HISTORY_RECORDS = historyIndex;
        INDEXED_S2_RECORDS = seasonIndex;
        INDEXED_ALL_RECORDS = combinedIndex;
        RETIRED_HEROES_SET = new Set(Object.keys(comps.meta?.retiredHeroes || {}));
        compsLoaded = true;
        return COMPS;
      })
      .catch(() => {
        compsFailed = true;
        return COMPS;
      })
      .finally(() => {
        compsPromise = null;
        refreshArchiveView();
      });
  }
  return compsPromise;
}

function archiveLineupAttr(row) {
  if (compsLoaded) return '';
  const { name, heroes, lords, url } = row;
  return ` data-archive-lineup="${esc(JSON.stringify({ name, heroes, lords, url }))}"`;
}

function copyUnavailable() {
  if (compsFailed) return { label: '阵容码暂未载入', title: '历史阵容暂时无法载入，可在阵容榜重试' };
  if (!compsLoaded) return { label: '正在匹配阵容码', title: '正在加载历史阵容以匹配阵容码' };
  return { label: '暂未匹配阵容码', title: '未找到英雄名单完全一致且棋手兼容的可复制阵容码' };
}

function refreshArchiveView() {
  $$('[data-archive-lineup]', view).forEach((actions) => {
    const row = JSON.parse(actions.dataset.archiveLineup);
    const focused = actions.contains(document.activeElement);
    if (actions.classList.contains('cpft')) {
      actions.innerHTML = liveLineupActionsHTML(row);
      if (compsLoaded) actions.removeAttribute('data-archive-lineup');
      if (focused) $('a', actions)?.focus({ preventScroll: true });
      return;
    }
    const card = actions.parentElement;
    $('.lineup-history', card)?.remove();
    actions.outerHTML = publicLineupActionsHTML(row) + publicLineupStatsHTML(row);
    if (focused) $('.lineup-actions a', card)?.focus({ preventScroll: true });
  });
  const sample = $('#route-s2-context[data-archive-pending]', view);
  if (sample) sample.outerHTML = routeS2Context(R[sample.dataset.route]);
  if ($('#comps-archives', view)) refreshCompsHistory();
  const note = $('#history-note', panel);
  if (note && sheet.open) note.innerHTML = historyNoteHTML();
  reveal();
}

const ROUTE_COMBOS_CACHE = new Map();
function cachedRouteCombinations(route) {
  let rows = ROUTE_COMBOS_CACHE.get(route.id);
  if (!rows) {
    rows = routeCombinations(route, PUBLIC_SOURCES);
    ROUTE_COMBOS_CACHE.set(route.id, rows);
  }
  return rows;
}
function cachedBestRouteCombination(route, lord) {
  return cachedRouteCombinations(route).find((row) => row.lord === lord) || null;
}

const PUBLIC_LINEUP_ROWS = (() => {
  const splitFactions = (value) => String(value || '').split('/').map((part) => part.trim()).filter(Boolean);
  const combosByLineup = new Map();
  for (const combination of PUBLIC_SOURCES.whatsYour.combinations) {
    const entry = { lord: combination.lord, factions: splitFactions(combination.faction) };
    const bucket = combosByLineup.get(combination.lineup);
    if (bucket) bucket.push(entry);
    else combosByLineup.set(combination.lineup, [entry]);
  }
  return PUBLIC_SOURCES.whatsYour.lineups.map((row) => {
    const rowFactions = splitFactions(row.faction);
    const candidates = combosByLineup.get(row.name) || [];
    const lords = [...new Set(candidates
      .filter((combination) => combination.factions.every((faction) => rowFactions.includes(faction)))
      .map((combination) => combination.lord))];
    return { ...row, lords };
  });
})();

const LIVE_LINEUP_MODES = ['peak', 'grandPrix'];
const AVAILABLE_LIVE_LINEUP_MODES = LIVE_LINEUP_MODES.filter((key) => LIVE_STATS.meta[key] && LIVE_STATS[key]?.length);
const LIVE_LINEUP_RECORDS = Object.fromEntries(LIVE_LINEUP_MODES.map((key) => [key, indexLineupRecords(
  (LIVE_STATS[key] || []).map((row) => ({ ...row, lords: row.commanders.map((commander) => commander.name) })),
)]));
const LIVE_ROUTE_ROWS = new Map(ROUTES.map((route) => [route.id, LIVE_LINEUP_MODES.map((modeKey) => ({
  modeKey,
  rows: routeLiveLineups(route, LIVE_STATS[modeKey]),
}))]));
const LIVE_COMMANDER_SOURCES = ['commanders', 'grandPrixCommanders']
  .filter((key) => LIVE_STATS.meta[key] && LIVE_STATS[key]?.length)
  .map((key) => ({
    key,
    meta: LIVE_STATS.meta[key],
    rows: new Map(LIVE_STATS[key].map((row) => [row.name, row])),
  }));
let liveMode = AVAILABLE_LIVE_LINEUP_MODES[0];
let popularMode = AVAILABLE_LIVE_LINEUP_MODES[0];

function liveDomId(modeKey, key) {
  return `cp-live-${modeKey}-${String(key).replace(/[^a-zA-Z0-9_-]/g, '-')}`;
}

function liveGearHTML(gear) {
  if (!gear?.length) return '';
  return `<div class="cp-gear">${gear.map((unit) => {
    const meta = [
      unit.threeItemRate != null ? `三神装 ${cpPct(unit.threeItemRate)}` : '',
      unit.awakenedRate != null ? `觉醒 ${cpPct(unit.awakenedRate)}` : '',
    ].filter(Boolean).join(' · ');
    return `<div class="cp-gear-row"><span class="cp-gear-hero">${esc(unit.hero)}</span><span class="cp-gear-items">${unit.items.map((item) => `<button class="chip sm-item" type="button" data-card="${esc(item)}" data-card-kind="equipment">${esc(item)}</button>`).join('')}</span>${meta ? `<span class="src">${meta}</span>` : ''}</div>`;
  }).join('')}</div>`;
}

function liveLineupActionsHTML(row) {
  const actions = publicLineupActions(row, {
    records: INDEXED_ALL_RECORDS,
    routes: ROUTES,
    retiredHeroes: RETIRED_HEROES_SET,
  });
  const unavailable = copyUnavailable();
  const copyBtn = actions.code
    ? `<button class="btn sm cpbtn" type="button" data-copy="${esc(actions.code)}"${actions.retired ? ' data-retired title="含已下架牌，可能无法导入"' : ''}>${actions.retired ? '复制旧阵容码' : '复制阵容码'}</button>`
    : `<button class="btn sm cpbtn" type="button" disabled title="${unavailable.title}">${unavailable.label}</button>`;
  const go = actions.route ? `<a class="cpgo" href="/r/${esc(actions.route.id)}" data-r="${esc(actions.route.id)}">去这里看打法 ${I.arrow}</a>` : '';
  return copyBtn + go;
}

function liveLineupCard(row, modeKey) {
  const meta = LIVE_STATS.meta?.[modeKey];
  const modeBadge = meta ? `${meta.mode} · 近 ${meta.windowDays} 天 · ${meta.snapshotDate}` : modeKey;
  const lords = (row.commanders || []).map((c) => c.name);
  const lineup = { name: row.name, heroes: row.heroes, lords };
  const vars = Array.isArray(row.vars) && row.vars.length
    ? `<details class="cpv" data-lazy-variants data-comp-scope="live-${modeKey}" data-comp-code="${esc(row.key)}"><summary>查看变阵 <b>${row.vars.length}</b></summary><ol></ol></details>`
    : '';
  const cmdChips = (row.commanders || []).slice(0, 3).map((cmd) => {
    const icon = lordIcon(cmd.name);
    return `<span class="cpl">${icon ? `<img src="${esc(icon)}" alt="">` : ''}${esc(cmd.name)}<small>${cmd.count.toLocaleString()}</small></span>`;
  }).join('');
  return `<article class="cp live-cp" data-live-item data-live-mode="${modeKey}" data-roster-key="${esc(row.key)}" ${cpSearchAttrs({ name: row.name, heroes: row.heroes, lords })} id="${esc(liveDomId(modeKey, row.key))}">
    <div class="cphd"><h3 class="d">${esc(row.name)}</h3><span class="chip${modeKey === 'peak' ? ' tier-top' : ' tier-ok'}">${esc(modeBadge)}</span></div>
    ${cmdChips ? `<div class="cpls">${cmdChips}</div>` : ''}
    <div class="chs">${row.heroes.map(cpHero).join('')}</div>
    <div class="stats"><span>场次<b>${row.count.toLocaleString()}</b></span><span>平均名次<b>${row.avg.toFixed(2)}</b></span><span>吃鸡<b>${cpPct(row.first)}</b></span><span>前三<b>${cpPct(row.top3)}</b></span><span>登场率<b>${cpPct(row.appear)}</b></span></div>
    ${liveGearHTML(row.gear)}
    ${vars}
    <div class="cpft"${archiveLineupAttr(lineup)}>${liveLineupActionsHTML(lineup)}</div>
  </article>`;
}

function livePopularSection(revealOnScroll = false) {
  if (!popularMode) return '';
  const activeMode = popularMode;
  const meta = LIVE_STATS.meta[activeMode];
  const rows = LIVE_STATS[activeMode].slice(0, 6);
  return `<section class="wrap sec${revealOnScroll ? ' rv' : ''}" id="live-popular">
    <div class="hdr live-popular-hdr"><div><h2 class="d">最新实测热门阵容</h2><p id="home-live-summary">${esc(meta.mode)} · 近 ${esc(meta.windowDays)} 天${activeMode === 'peak' && LIVE_STATS.meta.version ? ` · ${esc(LIVE_STATS.meta.version)}` : ''} · ${esc(meta.snapshotDate)} 快照 · 共 ${meta.sampleCount.toLocaleString()} 份样本。展示场次最多的前 ${rows.length} 套。</p></div><a class="btn sm" href="/comps?mode=${encodeURIComponent(activeMode)}#comp-search" data-popular-all>查看该赛制全部 ${LIVE_STATS[activeMode].length} 套</a></div>
    <div class="live-popular-controls" role="group" aria-label="热门实测阵容赛制">
      ${AVAILABLE_LIVE_LINEUP_MODES.map((modeKey) => {
        const mode = LIVE_STATS.meta[modeKey];
        return `<button class="live-popular-mode${modeKey === activeMode ? ' on' : ''}" type="button" data-popular-mode="${modeKey}" aria-pressed="${modeKey === activeMode}">${esc(mode.mode)} · ${esc(mode.snapshotDate)}</button>`;
      }).join('')}
    </div>
    <div class="cpgrid" id="home-live-cards">${rows.map((row) => liveLineupCard(row, activeMode)).join('')}</div>
  </section>`;
}

function refreshLivePopular(modeKey) {
  if (!AVAILABLE_LIVE_LINEUP_MODES.includes(modeKey) || modeKey === popularMode) return;
  const section = $('#live-popular');
  const cards = $('#home-live-cards');
  if (!section || !cards) return;
  popularMode = modeKey;
  const meta = LIVE_STATS.meta[modeKey];
  const rows = LIVE_STATS[modeKey].slice(0, 6);
  cards.innerHTML = rows.map((row) => liveLineupCard(row, modeKey)).join('');
  $('#home-live-summary').textContent = `${meta.mode} · 近 ${meta.windowDays} 天${modeKey === 'peak' && LIVE_STATS.meta.version ? ` · ${LIVE_STATS.meta.version}` : ''} · ${meta.snapshotDate} 快照 · 共 ${meta.sampleCount.toLocaleString()} 份样本。展示场次最多的前 ${rows.length} 套。`;
  const allLink = $('[data-popular-all]', section);
  if (allLink) {
    allLink.href = `/comps?mode=${encodeURIComponent(modeKey)}#comp-search`;
    allLink.textContent = `查看该赛制全部 ${LIVE_STATS[modeKey].length} 套`;
  }
  $$('[data-popular-mode]', section).forEach((button) => {
    const active = button.dataset.popularMode === modeKey;
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function liveSnapshotLabel(modeKey) {
  const { mode, windowDays, snapshotDate } = LIVE_STATS.meta[modeKey];
  const version = modeKey === 'peak' ? LIVE_STATS.meta.version : null;
  return `${mode}${version ? ` ${version}` : ''} · ${snapshotDate} 快照 · 近 ${windowDays} 天`;
}

function liveVariantCoverage(meta) {
  return meta.variantsLineupCount ? `，其中 ${meta.variantsLineupCount} 套含 ${meta.variantsTotal} 条变阵` : '';
}

function liveCompsSection() {
  if (!AVAILABLE_LIVE_LINEUP_MODES.length) return '';
  const hashMode = AVAILABLE_LIVE_LINEUP_MODES.find((key) => location.hash.startsWith(`#cp-live-${key}-`));
  const requestedMode = hashMode || new URLSearchParams(location.search).get('mode');
  const options = AVAILABLE_LIVE_LINEUP_MODES.map((key) => {
    const meta = LIVE_STATS.meta[key];
    return { key, label: `${meta.mode} · 近 ${meta.windowDays} 天 (${LIVE_STATS[key].length})` };
  });
  if (options.length > 1) {
    const total = AVAILABLE_LIVE_LINEUP_MODES.reduce((sum, key) => sum + LIVE_STATS[key].length, 0);
    options.push({ key: 'all', label: `全部模式 (${total})` });
  }
  liveMode = options.some(({ key }) => key === requestedMode) ? requestedMode : options[0].key;
  const scopes = AVAILABLE_LIVE_LINEUP_MODES.map(liveSnapshotLabel).join(' / ');
  const coverage = AVAILABLE_LIVE_LINEUP_MODES.map((key) => {
    const meta = LIVE_STATS.meta[key];
    const threshold = meta.minimumCount == null ? '' : `（每套至少 ${meta.minimumCount} 场）`;
    return `${meta.mode}${threshold}收录 ${LIVE_STATS[key].length} / ${meta.total} 套，${meta.sampleCount.toLocaleString()} 份样本${liveVariantCoverage(meta)}。`;
  }).join('');
  return `<section id="live-comps" class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr">
      <div>
        <h2 class="d">最新实测对局阵容</h2>
        <p>${esc(scopes)} · 全服（allPlayers）场次、棋手分布与主核三神装。</p>
      </div>
      <div class="seg" id="live-mode-tabs" role="group" aria-label="实测阵容模式切换">
        ${options.map(({ key, label }) => `<button type="button" data-live-mode="${key}" data-mode-label="${esc(label)}" aria-pressed="${liveMode === key}" class="${liveMode === key ? 'on' : ''}">${esc(label)}</button>`).join('')}
      </div>
    </div>
    <div class="cpsum">${esc(coverage)}</div>
    <p class="small" id="live-comps-empty" hidden>当前赛制没有符合筛选条件的阵容，可以切换赛制。</p>
    <div class="cpgrid" id="live-comps-results">${AVAILABLE_LIVE_LINEUP_MODES.map((key) => LIVE_STATS[key].map((row) => liveLineupCard(row, key)).join('')).join('')}</div>
  </section>`;
}

function routeLiveContext(r, selectedLord) {
  const groups = LIVE_ROUTE_ROWS.get(r.id);
  const entries = groups.flatMap(({ modeKey, rows }) => rows.slice(0, 3).map((row) => ({ row, modeKey })));
  const missing = groups.filter(({ rows }) => !rows.length).map(({ modeKey }) => {
    const { mode, minimumCount } = LIVE_STATS.meta[modeKey];
    const threshold = minimumCount == null ? '' : `收录门槛为每套至少 ${minimumCount} 场。`;
    return `<p class="small route-live-missing" data-route-no-lineup="${modeKey}">${esc(mode)}本次快照暂未匹配到终局阵容组。${esc(threshold)}路线的使用率和成绩需另行统计。</p>`;
  }).join('');
  const commanders = LIVE_COMMANDER_SOURCES.map(({ key, meta, rows }) => {
    const row = rows.get(selectedLord);
    if (!row) return '';
    return `<article class="rs2row" data-route-commander="${key}">
      <div class="rs2name"><b>${esc(selectedLord)} · ${esc(meta.mode)}全对局</b><span>${esc(meta.snapshotDate)} 快照 · 近 ${meta.windowDays} 天 · 含未成型对局</span></div>
      <div class="rs2stats"><span>${row.count.toLocaleString()} 局</span><span>平均名次 <b>${row.avg.toFixed(2)}</b></span><span>登顶 <b>${cpPct(row.first)}</b></span><span>前三 <b>${cpPct(row.top3)}</b></span></div>
    </article>`;
  }).join('');
  return `<section class="wrap sec rv" id="route-live-context" data-route="${esc(r.id)}">
    <div class="hdr"><div><h2 class="d">最新实测阵容与出装</h2><p>${esc(liveSnapshotLabel('peak'))} / ${esc(liveSnapshotLabel('grandPrix'))}</p></div></div>
    <p class="small rs2note">入选阵容须含路线主核「${esc(r.carry)}」，与棋盘至少重合 5 张不同英雄，并出现适配棋手。各赛制按场次从多到少，最多展示 3 套。成绩按终局阵容组计算。</p>
    ${entries.length ? `<div class="rs2grid">${entries.map(({ row, modeKey }) => {
      const m = LIVE_STATS.meta[modeKey];
      const cmds = (row.commanders || []).slice(0, 3).map((c) => `${c.name} ${c.count.toLocaleString()}`).join(' · ');
      return `<article class="rs2row live-route-row" data-live-mode="${modeKey}" data-roster-key="${esc(row.key)}">
        <div class="rs2name">
          <b>${esc(row.name)} <span class="chip${modeKey === 'peak' ? ' tier-top' : ' tier-ok'}">${esc(m.mode)} · ${esc(m.windowDays)}天 · ${esc(m.snapshotDate)}</span></b>
          <span>${row.heroes.map(esc).join('、')}${cmds ? ` · 热门棋手：${esc(cmds)}` : ''}</span>
        </div>
        <div class="rs2stats"><span>${row.count.toLocaleString()} 局</span><span>平均名次 <b>${row.avg.toFixed(2)}</b></span><span>吃鸡 <b>${cpPct(row.first)}</b></span><span>前三 <b>${cpPct(row.top3)}</b></span></div>
        <a class="btn sm" href="/comps#${esc(liveDomId(modeKey, row.key))}">在阵容库查看</a>
        ${row.gear?.length ? `<div class="lineup-history">${liveGearHTML(row.gear)}</div>` : ''}
      </article>`;
    }).join('')}</div>` : ''}
    ${missing}
    ${commanders ? `<h3>推荐棋手全对局</h3><div class="rs2grid">${commanders}</div>` : ''}
  </section>`;
}

const store = {
  get(k, d) { try { const v = localStorage.getItem('wx.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('wx.' + k, JSON.stringify(v)); } catch {} },
};

// 棋手主色（取自官方棋手背景图）
const LC = { 乔汐: '#c43033', 姜导: '#8c7b6a', 嬴律: '#bb5851', 孙小宾: '#2f63d6', 小妲己: '#d9a53c', 常小娥: '#d13b76', 庄小鱼: '#3863c7', 弈星: '#4f5a9a', 明先生: '#d7393f', 昭君: '#3a74e8', 玉环: '#3aa3a0', 班叔: '#8a9a5b', 瑶妹: '#c865a0', 白歌: '#b08a60', 镜: '#8e96b8', 闹闹: '#5068bc', 阿离: '#d9b43c', 香香: '#e07a3a', 马可: '#d0433a' };
const LORD_TRAP = { 白歌: 'wukong', 常小娥: 'lukong', 阿离: 'shouyue', 闹闹: 'rilou', 镜: 'jingpig' };

// ---------- 小部件 ----------
const I = {
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.6-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>',
};

function emb(name, cls = 'emb') {
  const i = ICONS[name === '无阵营' || name === '未知' ? '无阵营' : name];
  if (!i) return '';
  return `<svg class="${cls}" viewBox="0 0 ${i.w} ${i.h}" aria-hidden="true"><g transform="${i.tr}"><path d="${i.d}"/></g></svg>`;
}
const facLabel = (f) => `<span class="fac f-${esc(f)}">${emb(f)}${esc(f)}</span>`;
const short = (f) => ({ 三分之地: '三分', 大河流域: '大河' }[f] || f);

// 品阶：游戏里用节点数表示
function tierGlyph(n) {
  if (!n) return '';
  const pts = n === 1 ? [] : Array.from({ length: n }, (_, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [12 + 6.4 * Math.cos(a), 12 + 6.4 * Math.sin(a)]; });
  const lines = pts.map(([x, y]) => `<line x1="12" y1="12" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`).join('');
  const dots = n === 1 ? '<circle cx="12" cy="12" r="3.6"/>' : pts.map(([x, y]) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5"/>`).join('');
  return `<svg class="tier tg" viewBox="0 0 24 24" aria-label="${n} 阶"><circle class="bgc" cx="12" cy="12" r="11.5"/>${lines}${dots}</svg>`;
}

function face(name) { const c = BY[name]; return c?.img || ''; }
function lordIcon(name) { return L[name]?.icon || ''; }

function card(name, o = {}) {
  const c = BY[name];
  const hero = c?._k === 'heroes';
  const src = hero ? (c.art || c.img) : c?.img;
  const cls = ['cd', hero ? '' : 'fx', o.core ? 'core' : '', o.keep ? 'keep' : '', `f-${c?.faction || '无阵营'}`].join(' ');
  return `<button class="${cls}" data-card="${esc(name)}" type="button">
    <div class="art">${hero ? tierGlyph(c.tier) : ''}${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : ''}</div>
    ${o.cap ? `<span class="cap">${esc(o.cap)}</span>` : ''}
    <div class="nm">${esc(name)}</div>${o.why ? `<div class="why">${esc(o.why)}</div>` : ''}
  </button>`;
}

function ruler(avg, o = {}) {
  if (avg == null) return '';
  const dp = o.dp ?? 1;
  const p = Math.max(0, Math.min(100, ((avg - 1) / 5) * 100)).toFixed(1);
  return `<div class="ruler ${o.sm ? 'sm' : ''}" style="--p:${p}%" role="img" aria-label="平均第 ${avg.toFixed(dp)} 名（6 人局）">
    <div class="rtop"><span class="rnum">${avg.toFixed(dp)}</span><span class="rl">${o.label || '平均名次'}${o.sm ? '' : '（6 人局）'}</span></div>
    <div class="track"><i></i></div>
    <div class="ticks"><em>第 1 名</em><em>平均</em><em>第 6 名</em></div>
  </div>`;
}

function routeStatsDate() {
  const hit = String(FACTS.source || '').match(/(?:^|\D)(\d{8})(?=\s*读取)/);
  if (!hit) return '';
  const date = hit[1];
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}
function routeStatsSnapshot() {
  const date = routeStatsDate();
  return date ? `历史统计快照：${esc(date)}` : '历史统计快照日期暂缺';
}

function routeGroups() {
  return `<div class="rgrid">${ROUTES.map(routeTile).join('')}</div>`;
}
const wan = (n) => (n >= 10000 ? `${(n / 10000).toFixed(n >= 1e6 ? 0 : 1)} 万` : n.toLocaleString());
const publicMeta = PUBLIC_SOURCES.meta.whatsYour;
const publicPct = (value) => `${value.toFixed(1)}%`;
const publicScope = () => `${esc(publicMeta.mode)} · ${esc(publicMeta.segment)} · ${esc(publicMeta.startDate)} 至 ${esc(publicMeta.endDate)}`;

function combinationStats(row) {
  if (!row) return '<p class="small public-missing">当前公开榜单暂无匹配到该棋手与路线的组合。</p>';
  return `${ruler(row.avg, { dp: 2, label: `${esc(row.lord)} × ${esc(row.lineup)} · 组合平均名次` })}
    <div class="stats"><span>份额<b>${publicPct(row.sharePct)}</b></span><span>登顶<b>${publicPct(row.firstPct)}</b></span><span>前三<b>${publicPct(row.top3Pct)}</b></span></div>
    <div class="src">${esc(publicMeta.snapshotDate)} 快照 · <button data-note>数据说明</button></div>`;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 3800);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try {
    const i = document.createElement('textarea');
    i.value = text; i.style.position = 'fixed'; i.style.opacity = '0';
    document.body.appendChild(i); i.select();
    const ok = document.execCommand('copy'); i.remove(); return ok;
  } catch { return false; }
}

// 选择棋手：路线的棋手里第一个你有的；没设置「我的棋手」时用首选
function owned() {
  const saved = store.get('owned', []);
  return Array.isArray(saved) ? [...new Set(saved.filter((name) => typeof name === 'string' && Object.hasOwn(L, name)))] : [];
}
function lordFor(route, own = owned()) {
  if (!own.length) return { lord: route.lords[0], have: true };
  const hit = route.lords.find((l) => own.includes(l));
  return hit ? { lord: hit, have: true } : { lord: route.lords[0], have: false };
}

function picksFor(ban) {
  const own = owned();
  const preferred = (FACTS.bans[ban] || FACTS.bans['未知']).map(({ id }) => id);
  // 保留本局手工推荐顺序，同时让已解锁的棋手匹配其余可用路线。
  const candidates = own.length ? new Set([...preferred, ...ROUTES.map(({ id }) => id)]) : preferred;
  return [...candidates].filter((id) => !F[id].bans.includes(ban))
    .map((id) => ({ id, r: R[id], ...lordFor(R[id], own) }))
    .filter(({ have }) => have);
}

// ---------- 页面：开局 ----------
let glass = null;
let answered = null;
let paraded = null;

function currentBan(q) {
  const ban = q.get('ban');
  return Object.hasOwn(BANS, ban) ? ban : '未知';
}

function homePage(q) {
  const ban = currentBan(q);
  const own = owned();
  const bans = ['河洛', '逐鹿', '日落海', '三分之地', '大河流域'];
  return `
  <section class="wrap home-top">
    <div class="q">
      <h1 class="d">这局禁了哪个阵营？</h1>
      <p class="hint">开局画面上方会显示「本局禁用」。</p>
      <fieldset class="bans"><legend class="bans-legend">本局禁用阵营</legend>
        ${bans.map((b) => `<label class="ban f-${b} ${ban === b ? 'on' : ''}" data-ban="${b}"><input type="radio" name="ban" value="${b}"${ban === b ? ' checked' : ''}>${emb(b)}${b}</label>`).join('')}
        <label class="ban none f-未知 ${ban === '未知' ? 'on' : ''}" data-ban="未知"><input type="radio" name="ban" value="未知"${ban === '未知' ? ' checked' : ''}>还没看到</label>
      </fieldset>
      <div class="owned">
        ${own.length ? `<span class="ics">${own.slice(0, 8).map((n) => `<img src="${esc(lordIcon(n))}" alt="${esc(n)}">`).join('')}</span><span>只推荐你有的 ${own.length} 个棋手</span><button class="link" data-owned>修改</button>` : `<button class="link" data-owned>只推荐我有的棋手</button>`}
      </div>
    </div>
    <div class="stage" id="stage">
      <canvas id="gl" aria-hidden="true"></canvas>
    </div>
    <div class="ans" id="ans" aria-live="polite"></div>
  </section>

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">十套路线</h2><p>同体系公开组合 · ${publicScope()} · ${esc(publicMeta.snapshotDate)} 快照。</p></div><a class="btn sm" href="/routes">全部路线</a></div>
    ${routeGroups()}
  </section>

  ${publicLineupsSection(true)}
  ${wikiLineupsSection(PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10), true)}
  ${livePopularSection(true)}

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">几条通用规则</h2><p>不管打哪套都适用。</p></div><a class="btn sm" href="/rules">全部规则</a></div>
    <div class="rules">${RULES.slice(0, 4).map(ruleCard).join('')}</div>
  </section>`;
}

function routeTile(r) {
  const f = F[r.id];
  const row = cachedBestRouteCombination(r, lordFor(r).lord);
  const live = LIVE_ROUTE_ROWS.get(r.id).map(({ modeKey, rows }) => {
    const top = rows[0];
    if (!top) return '';
    const { mode, snapshotDate } = LIVE_STATS.meta[modeKey];
    return `<span class="src" data-route-tile-mode="${modeKey}">${esc(mode)}终局组 · ${esc(snapshotDate)} · 平均第 ${top.avg.toFixed(2)} 名 · ${top.count.toLocaleString()} 局</span>`;
  }).join('');
  return `<a class="rt" href="/r/${esc(r.id)}">
    <div class="pic">${f.splash ? `<img src="${esc(f.splash.src)}" alt="" loading="lazy" style="object-position:${f.splash.fx}% ${Math.min(40, f.splash.fy)}%">` : ''}${facLabel(r.faction)}</div>
    <div class="bd">
      <h3 class="d">${esc(r.name)}</h3>
      <p class="tag">${esc(r.tag)}</p>
      <p>${esc(r.idea)}</p>
      <div class="rt-metric rt-public-metric"><span class="rt-combo-title">公开组合 · 棋手 × 阵容</span><div class="lr">${row ? ruler(row.avg, { sm: true, dp: 2, label: `${esc(row.lord)} · 同体系组合` }) : '<span class="src">公开组合待匹配</span>'}<span class="lds">${r.lords.map((n) => `<img src="${esc(lordIcon(n))}" alt="${esc(n)}" title="${esc(n)}">`).join('')}</span></div></div>
      <div class="rt-metric rt-live"><span class="rt-live-title">终局阵容组 · 各赛制场次最多</span>${live || '<span class="src">当前暂无匹配的终局阵容</span>'}</div>
    </div>
  </a>`;
}

function jac(a, b) {
  const A = new Set(a), B = new Set(b);
  let hit = 0;
  for (const x of A) if (B.has(x)) hit++;
  return { hit, j: hit / (A.size + B.size - hit) };
}

function publicLineupActionsHTML(row) {
  const actions = publicLineupActions(row, {
    records: INDEXED_ALL_RECORDS,
    routes: ROUTES,
    retiredHeroes: RETIRED_HEROES_SET,
  });
  const unavailable = copyUnavailable();
  const copyButton = actions.code
    ? `<button class="btn sm" type="button" data-copy="${esc(actions.code)}"${actions.retired ? ' data-retired title="含已下架牌，可能无法导入"' : ''}>${actions.retired ? '复制旧阵容码' : '复制阵容码'}</button>`
    : `<button class="btn sm" type="button" disabled title="${unavailable.title}">${unavailable.label}</button>`;
  const guideButton = actions.guideUrl
    ? `<a class="btn sm" href="${esc(actions.guideUrl)}"${actions.route ? ` data-r="${esc(actions.route.id)}"` : ' target="_blank" rel="noreferrer"'}>怎么打</a>`
    : '<button class="btn sm" type="button" disabled>暂无打法</button>';
  return `<div class="lineup-actions"${archiveLineupAttr(row)}>${copyButton}${guideButton}</div>`;
}

function publicLineupStatsHTML(row) {
  const snapshots = publicLineupStats(row, {
    historyRecords: INDEXED_HISTORY_RECORDS,
    s2Records: INDEXED_S2_RECORDS,
  });
  const entries = [
    ...LIVE_LINEUP_MODES.map((key) => ({
      key,
      label: `${LIVE_STATS.meta[key].mode}实测阵容组`,
      meta: LIVE_STATS.meta[key],
      stats: liveLineupStats(row, LIVE_LINEUP_RECORDS[key]),
    })),
    { key: 's2', label: 'S2 阵容组', meta: COMPS.currentSeason?.meta, stats: snapshots.s2 },
    { key: 'history', label: '历史阵容组', meta: COMPS.meta, stats: snapshots.history },
  ];
  const rows = entries.flatMap(({ key, label, meta, stats }) => {
    if (!stats) return [];
    const date = meta?.snapshotDate || String(meta?.statsFetchedAt || '').slice(0, 10);
    const scope = meta?.statsScope === 'allPlayers' ? '全服' : '统计范围待核对';
    const windowLabel = meta?.windowDays ? ` · 近 ${esc(meta.windowDays)} 天` : '';
    const versionLabel = meta?.version ? ` · ${esc(meta.version)}` : '';
    return [`<div class="lineup-history-row" data-lineup-stats="${key}" data-stats-date="${esc(date)}">
      <span class="lineup-history-label">${label}${versionLabel} · ${scope}${windowLabel} · ${esc(date)} 快照</span>
      <div class="rs2stats"><span>场次 <b data-stat="games">${stats.games.toLocaleString()}</b></span><span>平均名次 <b data-stat="average">${stats.average.toFixed(2)}</b></span>${stats.win == null ? '' : `<span>吃鸡 <b data-stat="win">${cpPct(stats.win)}</b></span>`}${stats.top3 == null ? '' : `<span>前三 <b data-stat="top3">${cpPct(stats.top3)}</b></span>`}</div>
    </div>`];
  });
  return rows.length ? `<div class="lineup-history" aria-label="同英雄阵容组的对局统计">${rows.join('')}</div>` : '';
}

function publicLineupsSection(revealOnScroll = false, limit = 10) {
  const rows = PUBLIC_LINEUP_ROWS.slice(0, limit);
  const inLineupLibrary = parse().parts[0] === 'comps';
  return `<section class="wrap sec${revealOnScroll ? ' rv' : ''}" id="public-popular">
    <div class="hdr"><div><h2 class="d">公开阵容榜</h2><p>${publicScope()} · ${esc(publicMeta.snapshotDate)} 快照。按公开份额展示 ${rows.length} 套，共 ${publicMeta.gameCount.toLocaleString()} 场对局、${publicMeta.sampleCount.toLocaleString()} 份样本。</p></div><a class="btn sm" data-board-more="public" href="${inLineupLibrary ? '#comp-search' : '/comps#public-popular'}">${inLineupLibrary ? '回到阵容筛选' : `查看全部 ${PUBLIC_LINEUP_ROWS.length} 套`}</a></div>
    <div class="rs2grid">${rows.map((row) => `<article class="rs2row public-lineup" data-lineup="${esc(row.name)}" ${cpSearchAttrs(row)}>
      <div class="rs2name"><b class="d">${esc(row.name)}</b><span>${esc(row.heroes.length ? row.heroes.join('、') : row.faction)}</span></div>
      <div class="rs2stats"><span>份额 <b>${publicPct(row.sharePct)}</b></span><span>登顶 <b>${publicPct(row.firstPct)}</b></span><span>前三 <b>${publicPct(row.top3Pct)}</b></span></div>
      ${publicLineupActionsHTML(row)}
      ${publicLineupStatsHTML(row)}
    </article>`).join('')}</div>
  </section>`;
}

function wikiLineupsSection(rows = PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10), revealOnScroll = false) {
  const meta = PUBLIC_SOURCES.meta.wxqWiki;
  const capturedDate = meta.capturedAt.slice(0, 10);
  const inLineupLibrary = parse().parts[0] === 'comps';
  return `<section class="wrap sec${revealOnScroll ? ' rv' : ''}" id="wiki-lineups">
    <div class="hdr"><div><h2 class="d">社区阵容榜</h2><p>社区使用量、玩家评分与点赞 · 公开列表采集于 ${esc(capturedDate)} · 已收录 ${meta.collectedLineupCount} / ${meta.lineupCount} 套。使用量按页面万次精度记录。</p></div><a class="btn sm" data-board-more="wiki" href="${inLineupLibrary ? '#comp-search' : '/comps#wiki-lineups'}">${inLineupLibrary ? '回到阵容筛选' : `查看全部 ${meta.collectedLineupCount} 条`}</a></div>
    ${rows.length ? `<div class="rs2grid">${rows.map((row) => `<article class="rs2row wiki-lineup" data-wiki-key="${esc(row.key)}" ${cpSearchAttrs(row)}>
      <div class="rs2name"><b>${esc(row.name)}</b><span>${row.lords.map(esc).join('、')} · ${row.heroes.map(esc).join('、')}</span></div>
      <div class="rs2stats"><span>社区使用 约 <b>${wan(row.uses)}</b> 次</span><span>玩家评分 <b>${row.score == null ? '待评分' : row.score.toFixed(1)}</b></span><span>赞 <b>${row.likes?.toLocaleString() ?? '—'}</b></span></div>
      ${publicLineupActionsHTML(row)}
      ${publicLineupStatsHTML(row)}
    </article>`).join('')}</div>` : '<p class="small">当前采集的社区条目中，暂无包含路线主核、至少五张英雄重合且有适配棋手的条目。</p>'}
  </section>`;
}

function ruleCard(x) { return `<div class="rule"><h3>${esc(x.title)}</h3><p>${esc(x.body)}</p></div>`; }

function answerHTML(ban, [p, ...others]) {
  if (!p) return `<h2 class="d">没有适配路线</h2>
    <p>当前禁用和你选择的棋手没有匹配到可用路线。可以修改棋手，或浏览路线看适配条件。</p>
    <div class="acts"><button class="btn go" type="button" data-owned>修改我的棋手</button><a class="btn" href="/routes">查看所有路线</a></div>`;
  const r = p.r, f = F[r.id];
  const row = cachedBestRouteCombination(r, p.lord);
  const own = owned();
  const alt = r.lords.filter((l) => l !== p.lord && (!own.length || own.includes(l)));
  const note = BANS[ban]?.note;
  const reason = r.lordWhy?.[p.lord];
  const priority = own.length ? '按本局禁用选路线，优先使用你拥有的适配棋手' : '按本局禁用对应的攻略顺序推荐';
  return `
    <div class="for"><img src="${esc(lordIcon(p.lord))}" alt="">用 <b>${esc(p.lord)}</b> 打</div>
    <h2 class="d">${esc(r.name)}</h2>
    <p class="idea">${esc(r.idea)}</p>
    ${combinationStats(row)}
    <p class="share">${priority}。${reason ? `选用${esc(p.lord)}，${esc(reason)}。` : ''}组合成绩供参考，范围为${publicScope()}。</p>
    <div class="acts">
      <a class="btn go" href="${playHref(r.id, p.lord, 0)}">${I.play}开始对局</a>
      ${resumePlayLink(r, p.lord)}
      <a class="btn" href="/r/${esc(r.id)}">怎么打</a>
      ${f.code ? `<button class="btn" data-code="${r.id}">${I.copy}阵容码</button>` : ''}
    </div>
    ${alt.length ? `<p class="nolord">没有${esc(p.lord)}：${alt.map(esc).join('、')}也能打。</p>` : ''}
    ${note ? `<p class="note">${esc(note)}</p>` : ''}
    ${others.length ? `<div class="alts"><div class="t">备选</div>
      ${others.slice(0, 3).map((a) => { const stats = cachedBestRouteCombination(a.r, a.lord); const c = BY[a.r.carry]; return `<a class="alt" href="/r/${esc(a.id)}">
        <span class="ai">${c?.art ? `<img src="${esc(c.art)}" alt="">` : ''}</span>
        <span><span class="an">${esc(a.r.name)}</span><span class="al">${esc(a.lord)} · ${esc(short(a.r.faction))}</span></span>
        <span class="av">${stats ? stats.avg.toFixed(2) : '—'}<small>${stats ? '同体系组合' : '公开组合待匹配'}</small></span></a>`; }).join('')}
    </div>` : ''}`;
}

async function homeMount(q) {
  const stage = $('#stage');
  const cv = $('#gl');
  const ban = currentBan(q);
  glass?.destroy();
  glass = null; answered = null;
  const dark = darkMQ.matches;
  const paradeLords = ['孙小宾', '嬴律', '明先生', '香香', '昭君', '玉环', '班叔', '瑶妹', '马可', '小妲己', '庄小鱼', '白歌'];
  const g = new Glass(cv, { flute: innerWidth < 600 ? 20 : 26, tint: dark ? [0.06, 0.08, 0.16] : [0.9, 0.93, 1] });
  if (!g.ok) {
    stage.insertAdjacentHTML('afterbegin', `<img class="still" alt="" src="${esc(L['孙小宾'].img)}" style="object-fit:contain;object-position:50% 100%">`);
  } else {
    glass = g;
    paraded = composeParade(paradeLords.map((n) => L[n].small), { h: 900, dark }).then((parade) => {
      if (glass !== g) return;
      g.set(0, parade, 0, 0, true);
      g.panSpeed = RM ? 0 : 0.012;
      g.open = -1;
      g.draw(); g.kick();
      stage.addEventListener('pointermove', (e) => {
        const b = stage.getBoundingClientRect();
        g.pointer((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height);
      });
      stage.addEventListener('pointerleave', () => g.pointer(0.5, 0.5));
    });
  }
  // 文字立即出现，不等图片；群像和答案图同时加载，玻璃先停在棋手群像上，再推开露出答案
  showAnswer(ban, { quiet: true, glassDelay: RM ? 0 : 700 });
}

function scrollHomeAnswer(ans) {
  if (!ans) return;
  const behavior = RM ? 'auto' : 'smooth';
  if (innerWidth <= 900) {
    ans.scrollIntoView({ behavior, block: 'start' });
    return;
  }
  const start = $('.acts .btn.go', ans);
  if (!start) return;
  const overflow = start.getBoundingClientRect().bottom - innerHeight + 24;
  if (overflow > 0) window.scrollBy({ top: overflow, behavior });
}

async function showAnswer(ban, o = {}) {
  const ans = $('#ans');
  if (!ans) return;
  const picks = picksFor(ban);
  ans.innerHTML = answerHTML(ban, picks);
  $$('.ban').forEach((b) => {
    const input = $('input[name="ban"]', b);
    const on = b.dataset.ban === ban;
    b.classList.toggle('on', on);
    if (input) input.checked = on;
  });
  if (!RM && !o.quiet) {
    $$('#ans > *').forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 520, delay: 60 + i * 45, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }));
  }
  if (!o.quiet) scrollHomeAnswer(ans);
  const p = picks[0];
  const stage = $('#stage');
  stage.classList.toggle('answered', !!p);
  if (!p) {
    answered = null;
    if (glass) {
      glass.open = -1;
      glass.panSpeed = RM ? 0 : 0.012;
      glass.draw(); glass.kick();
    }
    const still = $('.still', stage);
    if (still) still.hidden = true;
    return;
  }
  const key = p.id + p.lord;
  if (answered === key) return;
  answered = key;
  const f = F[p.id];
  const dark = darkMQ.matches;
  if (glass) {
    const g = glass;
    const b = stage.getBoundingClientRect();
    const scale = Math.min(1.6, devicePixelRatio || 1);
    const cv = await composeAnswer({ splash: f.splash?.src, lord: L[p.lord]?.img, w: Math.round(b.width * scale), h: Math.round(b.height * scale), dark, fx: (f.splash?.fx ?? 60) / 100, fy: 0.3 });
    // 答案图先到也要等群像贴上玻璃，否则群像会把推开的答案又盖回去
    await paraded;
    if (o.glassDelay) await new Promise((ok) => setTimeout(ok, o.glassDelay));
    if (g !== glass || answered !== key) return;
    if (g.bInfo) { g.swap(); g.pan = 0; g.panSpeed = 0; }
    g.set(1, cv);
    if (RM) { g.open = 1; g.panSpeed = 0; g.draw(); } else g.reveal(1.15, () => { g.panSpeed = 0; });
  } else {
    const still = $('.still', stage);
    if (still) { still.src = L[p.lord].img; still.hidden = false; }
  }
}

// ---------- 页面：路线列表 ----------
function routesPage() {
  return `<section class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h1 class="d" style="font-size:clamp(36px,5vw,64px)">十套路线</h1><p>同体系公开组合 · ${publicScope()} · ${esc(publicMeta.snapshotDate)} 快照。</p></div><a class="btn go sm" href="/">按禁用挑一套</a></div>
    ${routeGroups()}
  </section>
  ${publicLineupsSection()}${wikiLineupsSection(PUBLIC_SOURCES.wxqWiki.lineups.slice(0, 10))}`;
}

// ---------- 棋盘 ----------
function boardSVG(r, o = {}) {
  // 7 列 × 4 行、奇偶行错开的六边形棋盘（和游戏里的站位图一致）；第 1 行是前排
  const s = 36, w = Math.sqrt(3) * s * 1.1, rowH = 2 * s + 20;
  const padL = 46, padT = 26;
  const W = padL + w * 7.5 + 6, H = padT + rowH * 3 + s * 2 + 24;
  const hex = (cx, cy, k) => Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 180 * (60 * i - 30); return `${(cx + s * k * Math.cos(a)).toFixed(1)},${(cy + s * k * Math.sin(a)).toFixed(1)}`; }).join(' ');
  const pos = (row, col) => [padL + w / 2 + (col - 1) * w + (row % 2 === 0 ? w / 2 : 0), padT + s + (row - 1) * rowH];
  let cells = '';
  for (let row = 1; row <= 4; row++) for (let col = 1; col <= 7; col++) { const [x, y] = pos(row, col); cells += `<polygon class="cell" points="${hex(x, y, 0.97)}"/>`; }
  const have = o.have, fresh = o.fresh;
  const toks = r.board.map((b, i) => {
    const [x, y] = pos(b.r, b.c);
    const core = b.h === r.carry;
    const st = have ? (have.has(b.h) ? (fresh?.has(b.h) ? 'new' : '') : 'ghost') : '';
    const id = `hx${o.uid || ''}${i}`;
    const img = face(b.h);
    return `<g class="tok ${core ? 'core' : ''} ${st}" data-card="${esc(b.h)}" style="cursor:pointer">
      <clipPath id="${id}"><polygon points="${hex(x, y, 0.9)}"/></clipPath>
      ${img ? `<image href="${esc(img)}" x="${x - s}" y="${y - s}" width="${s * 2}" height="${s * 2}" clip-path="url(#${id})" preserveAspectRatio="xMidYMid slice"/>` : ''}
      <polygon class="ring" points="${hex(x, y, 0.9)}"/>
      ${core ? `<rect class="tagc" x="${x - 17}" y="${y - s - 8}" width="34" height="17" rx="8.5"/><text class="tagt" x="${x}" y="${y - s + 4.5}">主核</text>` : ''}
      <text class="nmt" x="${x}" y="${y + s + 14}">${esc(b.h)}</text>
    </g>`;
  }).join('');
  return `<svg class="board" viewBox="0 0 ${W.toFixed(0)} ${H.toFixed(0)}" role="img" aria-label="成型站位">
    <text class="lab" x="2" y="${padT + s + 4}">前排</text><text class="lab" x="2" y="${padT + s + rowH * 3 + 4}">后排</text>
    <text class="lab" x="${(W / 2).toFixed(0)}" y="12" text-anchor="middle">↑ 对面</text>
    ${cells}${toks}</svg>`;
}

// ---------- 页面：路线 ----------
let rglass = null;
// 保留原 S2 完整阵容组与变阵的历史快照。
function routeS2Context(r) {
  if (!compsLoaded) return `<section class="wrap sec" id="route-s2-context" data-route="${esc(r.id)}" data-archive-pending>
    <div class="hdr"><h2 class="d">历史 S2 阵容样本</h2></div>
    ${compsFailed ? '<p>历史阵容暂时无法载入。 <button type="button" class="link" data-comps-retry>重试</button></p>' : '<p class="small">正在加载历史阵容。</p>'}
  </section>`;
  const s2 = COMPS.currentSeason;
  if (!s2?.records?.length) return '';
  const m = s2.meta;
  const matches = s2.records.filter((x) => x.heroes.includes(r.carry)).sort((x, y) => y.st.n - x.st.n || x.rosterKey.localeCompare(y.rosterKey, 'en'));
  return `<section class=\"wrap sec rv\" id=\"route-s2-context\" data-route=\"${esc(r.id)}\">
    <div class=\"hdr\"><div><h2 class=\"d\">历史 S2 阵容样本</h2><p>历史快照 · 万象大赛 · 近 ${esc(m.windowDays)} 天 · ${esc(m.version)} · 更新于 ${esc(m.statsFetchedAt.slice(0, 10))}</p></div></div>
    <p class=\"small rs2note\">从 ${esc(m.discoveryCount)} 套候选中，${esc(m.officialMatchCount)} 套与官方阵容精确匹配。按主核列出阵容组与变阵。成绩按原快照的阵容组口径保存，不代表完整路线表现。</p>
    ${matches.length ? `<div class=\"rs2grid\">${matches.map((x) => `<article class=\"rs2row\" data-roster-key=\"${esc(x.rosterKey)}\">
      <div class=\"rs2name\"><b>${esc(x.name)}</b><span>${x.heroes.map(esc).join('、')}</span></div>
      <div class=\"rs2stats\"><span>${x.st.n.toLocaleString()} 局</span><span>登场率 <b>${cpPct(x.st.a)}</b></span><span>平均第 <b>${x.st.m.toFixed(2)}</b> 名</span></div>
      <a class=\"btn sm\" href=\"/comps#cp-s2-${esc(x.code)}\">查看阵容和变阵</a>
    </article>`).join('')}</div>` : `<p class=\"small rs2empty\">已核验的历史 S2 代表阵容组中，没有一套直接包含「${esc(r.carry)}」。代表阵容候选未命中，不代表路线不适用。</p>`}
    ${routeS2VariantRows(r, s2)}
  </section>`;
}


function routeS2VariantRows(r, s2) {
  const rows = s2.records.flatMap((base) => base.heroes.includes(r.carry) ? [] : base.vars.filter((variant) => variant.add.includes(r.carry)).map((variant) => ({ base, variant })))
    .sort((a, b) => b.variant.n - a.variant.n || a.base.rosterKey.localeCompare(b.base.rosterKey, 'en') || a.variant.m - b.variant.m).slice(0, 3);
  if (!rows.length) return '';
  return `<div class="rs2variant-wrap"><h3>主核出现在阵容组变阵</h3>
    <p class="small">只列场次最多的 3 条。场次、登场率和名次描述所属阵容组里的这条变阵，不是路线成绩；登场率按该阵容组计算。</p>
    <div class="rs2variant-grid">${rows.map(({ base, variant }) => `<article class="rs2variant" data-base-roster-key="${esc(base.rosterKey)}" data-variant-add="${esc(variant.add.join('|'))}" data-variant-rem="${esc(variant.rem.join('|'))}">
      <div class="rs2name"><b>所属阵容组：${esc(base.name)}</b><span>加入 ${variant.add.map(esc).join('、')}${variant.rem.length ? ` · 换出 ${variant.rem.map(esc).join('、')}` : ''}</span></div>
      <div class="rs2stats"><span>${variant.n.toLocaleString()} 局</span><span>组内占比 <b>${cpPct(variant.ar)}</b></span><span>平均第 <b>${variant.m.toFixed(2)}</b> 名</span></div>
      <a class="btn sm" href="/comps#cp-s2-${esc(base.code)}">查看所属阵容组</a>
    </article>`).join('')}</div></div>`;
}

function routePublicContext(route) {
  const rows = cachedRouteCombinations(route);
  const wikiRows = routeWikiLineups(route, PUBLIC_SOURCES).slice(0, 3);
  return `<section class=\"wrap sec rv\" id=\"route-public-context\">
    <div class=\"hdr\"><div><h2 class=\"d\">同体系公开组合</h2><p>棋手 × 阵容 · ${publicScope()} · ${esc(publicMeta.snapshotDate)} 快照。按包含路线主核、至少五张英雄重合和适配棋手匹配。</p></div></div>
    ${rows.length ? `<div class=\"rs2grid\">${rows.map((row) => `<article class=\"rs2row public-combination\" data-lord=\"${esc(row.lord)}\">
      <div class=\"rs2name\"><b>${esc(row.lord)} × ${esc(row.lineup)}</b><span>${row.heroes.map(esc).join('、')}</span></div>
      <div class=\"rs2stats\"><span>平均第 <b>${row.avg.toFixed(2)}</b> 名</span><span>份额 <b>${publicPct(row.sharePct)}</b></span><span>登顶 <b>${publicPct(row.firstPct)}</b></span><span>前三 <b>${publicPct(row.top3Pct)}</b></span></div>
      ${publicLineupActionsHTML({ name: row.lineup, heroes: row.heroes, lords: [row.lord], url: row.lineupUrl })}
      ${publicLineupStatsHTML({ name: row.lineup, heroes: row.heroes, lords: [row.lord] })}
    </article>`).join('')}</div>` : '<p class=\"small public-missing\">当前公开榜单暂无满足匹配条件的组合。</p>'}
  </section>${wikiLineupsSection(wikiRows, true)}`;
}
function routePage(id) {
  const r = R[id];
  if (!r) return notFound();
  const f = F[id];
  const own = owned();
  const { lord: selectedLord, have } = lordFor(r, own);
  const row = cachedBestRouteCombination(r, selectedLord);
  const s = f.stat;
  const tiers = r.board.map((b) => BY[b.h]).filter(Boolean);
  const top = Math.max(...tiers.map((c) => c.tier));
  const topNames = tiers.filter((c) => c.tier === top).map((c) => c.name);
  const cont = f.contest;
  const contText = !cont ? '—' : cont.level === 3 ? '很怕' : cont.level === 2 ? '有点怕' : '不怕';
  const contSub = (!cont ? '' : cont.level === 1 ? '单张就能用，被抢一张影响不大' : cont.level === 3 ? '同局有人一起打，名次明显变差' : '同局有人一起打，会差一些') + (f.pick != null ? `；${Math.round(f.pick)}% 的对局里有人打` : '');
  const lordsHTML = r.lords.map((name) => {
    const stats = cachedBestRouteCombination(r, name);
    const available = !own.length || own.includes(name);
    const selected = have && name === selectedLord;
    const description = selected ? '当前开始对局使用的棋手' : '点击查看棋手资料';
    return `<span class="lord-choice"><button class="lordpill${selected ? ' current' : ''}" data-lord="${esc(name)}" type="button" aria-label="${esc(name)}，${description}" title="${esc(r.lordWhy?.[name] || '')}"><img src="${esc(lordIcon(name))}" alt=""><b>${esc(name)}</b><small>${selected ? '当前使用' : available ? '查看资料' : '未选为已拥有'} · ${stats ? `同体系 ${stats.avg.toFixed(2)}` : '公开组合待匹配'}</small></button>${selected || !available ? '' : `<a class="lord-start" data-play-lord="${esc(name)}" aria-label="用${esc(name)}开始${esc(r.name)}" href="${playHref(id, name, 0)}">用这位开局</a>`}</span>`;
  }).join('');
  const stageHTML = STAGES.map((st) => stageCard(r, st)).join('');
  return `
  <nav class="wrap seo-breadcrumb route-crumb" aria-label="面包屑"><ol>
    <li><a href="/">首页</a></li><li><a href="/routes">路线攻略</a></li><li aria-current="page">${esc(r.name)}</li>
  </ol></nav>
  <section class="rhero">
    <div class="stage" id="rstage"><canvas id="rgl" aria-hidden="true"></canvas></div>
    <div class="wrap in">
      ${facLabel(r.faction)}
      <h1 class="d ${r.name.length >= 6 ? 'long' : ''}">${esc(r.name)}</h1>
      <p class="idea">${esc(r.idea)}</p>
      <div class="lr">${lordsHTML}</div>
      ${combinationStats(row)}
      <p class="share">${publicScope()} · ${esc(publicMeta.snapshotDate)} 快照。以上成绩只表示已公开的同体系组合。</p>
      <div class="acts">
        ${have ? `<a class="btn go" href="${playHref(id, selectedLord, 0)}">${I.play}开始对局</a>
          ${resumePlayLink(r, selectedLord)}` : '<button class="btn go" type="button" data-owned>选择适配棋手</button>'}
        ${f.code ? `<button class="btn" data-code="${id}">${I.copy}阵容码</button>` : ''}
        <a class="btn" href="#plan">每个阶段买什么</a>
      </div>
    </div>
  </section>

  <section class="wrap sec rv" style="padding-top:clamp(28px,4vw,48px)">
    <div class="facts">
      <div class="fact"><div class="k">什么时候打不了</div><div class="v ${f.bans.length ? 'bad' : ''}">${f.bans.length ? `禁${esc(f.bans.map(short).join('或禁'))}` : '无固定限制'}</div><div class="s">${f.bans.length > 1 ? '主核和关键牌不在同一个阵营' : f.bans.length ? '主核所在阵营' : '按禁用替换缺少的配牌'}</div></div>
      <div class="fact"><div class="k">历史撞车参考</div><div class="v ${cont?.level === 1 ? 'good' : cont?.level === 3 ? 'bad' : ''}">${contText}</div><div class="s">${esc(routeStatsDate())} 快照 · ${contSub}</div></div>
      <div class="fact"><div class="k">要等几阶</div><div class="v">${top} 阶</div><div class="s">${topNames.join('、')}</div></div>
      <div class="fact"><div class="k">历史成型样本</div><div class="v">${f.done ? `平均第 ${f.done.avg.toFixed(1)} 名` : '—'}</div><div class="s">${esc(routeStatsDate())} 快照 · ${f.done ? '只算最后打成的对局' : '该快照暂无数据'}${r.hard ? ' · ' + esc(r.hard) : ''}</div></div>
    </div>
  </section>

  ${routeLiveContext(r, selectedLord)}
  ${routePublicContext(r)}
  ${routeS2Context(r)}

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">体检</h2><p>从卡面推出来的：成本、自动涨级、主核、弱点、没成型时能打多少。点越多越好。</p></div></div>
    <div class="check">${[['cost', '成本'], ['engine', '自动涨级'], ['carry', '主核'], ['risk', '弱点'], ['floor', '没成型时']].map(([k, n]) => `<div class="ck"><span class="k">${n}</span><span class="dots3 d${r.check[k][0]}" aria-label="${r.check[k][0]} / 3"><i></i><i></i><i></i></span><span class="t">${esc(r.check[k][1])}</span></div>`).join('')}</div>
  </section>

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">强在哪</h2></div></div>
    <div class="logic">${r.logic.map((n, i) => `${i ? `<svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>` : ''}
      <div class="lnode ${i === r.logic.length - 1 ? 'last' : ''}">
        <div class="faces">${n.cards.map((c) => `<img src="${esc(n.lord ? lordIcon(c) : face(c))}" alt="${esc(c)}" title="${esc(c)}">`).join('')}</div>
        <div class="kw">${emb(kwIcon(n.key))}${esc(n.key)}</div>
        <p>${esc(n.text)}</p>
      </div>`).join('')}</div>
  </section>

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">成型站位</h2><p>点头像看卡。金色是主核。</p></div></div>
    <div class="formation">
      <div class="bwrap">${boardSVG(r, { uid: 'r' })}</div>
      <div class="side">
        <h3>站位</h3><ul>${r.place.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
        <h3>${esc(r.carry)}的装备</h3>
        <div class="gear">${r.gear.map((g) => `<figure data-card="${esc(g)}"><img src="${esc(BY[g]?.img || '')}" alt="">${esc(g)}</figure>`).join('')}</div>
        ${f.partners.plus.length ? `<h3>历史搭档参考 · 值得带</h3><div class="chips" style="margin-bottom:18px">${f.partners.plus.map((p) => `<button class="face good" data-card="${esc(p.h)}"><img src="${esc(face(p.h))}" alt="">${esc(p.h)}</button>`).join('')}</div>` : ''}
        ${f.partners.minus.length ? `<h3>历史搭档参考 · 决赛替换</h3><div class="chips">${f.partners.minus.map((p) => `<button class="face bad" data-card="${esc(p.h)}"><img src="${esc(face(p.h))}" alt="">${esc(p.h)}</button>`).join('')}</div>` : ''}
      </div>
    </div>
  </section>

  <section class="wrap sec rv" id="plan">
    <div class="hdr"><div><h2 class="d">每个阶段买什么</h2><p>金点 = 留到最后的牌。拍卖上的数字是出价上限。</p></div>${have ? `<a class="btn go sm" href="${playHref(id, selectedLord, 0)}">${I.play}对局里一步步看</a>` : ''}</div>
    <div class="tl">${stageHTML}</div>
  </section>

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">天赋</h2><p>每次升级三选一。</p></div></div>
    <div class="tal">
      <div><div class="t">看到就拿</div><div class="chips">${r.talents.must.map((t) => `<button class="chip gold" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('')}</div></div>
      <div><div class="t">可以拿</div><div class="chips">${r.talents.good.map((t) => `<button class="chip" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('')}</div></div>
      <div><div class="t">别拿</div><div class="chips">${r.talents.avoid.length ? r.talents.avoid.map((t) => `<button class="chip bad" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('') : '<span class="small">没有特别冲突的</span>'}</div></div>
    </div>
  </section>

  <section class="wrap sec rv">
    <div class="hdr"><div><h2 class="d">打不成怎么办</h2></div></div>
    <div class="pivots">${r.pivots.map((p) => `<div class="pv"><div class="w">${esc(p.when)}</div><div class="h">${esc(p.do)}</div>${p.to ? `<a class="btn sm" href="/r/${esc(p.to)}">${esc(R[p.to].name)} ${I.arrow}</a>` : '<span></span>'}</div>`).join('')}</div>
  </section>

  ${f.code ? `<section class="wrap sec rv">${codeBlock(r, f.code)}</section>` : ''}

  <section class="wrap sec rv">
    <details class="box" id="route-history"><summary>${routeStatsSnapshot()} · 查看旧路线统计</summary><p class="small">${esc(s.label)} · ${s.games.toLocaleString()} 局，平均第 ${s.avg} 名，前三 ${Math.round(s.top3)}%，吃鸡 ${Math.round(s.win)}%，其中 ${Math.round(s.share * 100)}% 的对局终局有${esc(r.sig)}。${f.done ? `${esc(f.done.label)} · ${f.done.games.toLocaleString()} 局，平均第 ${f.done.avg} 名。` : ''}</p></details>
    <p class="small">站位、出价上限和每阶段的买法来自卡面机制和社区打法。<button class="link" data-note>数据说明</button></p>
  </section>`;
}

function kwIcon(k) {
  return { 整备: '整备', 登场: '登场', 开团: '开团', 复生: '复生', 牺牲: '牺牲', 图腾: '图腾', 合成: '合成', 闪现: '闪现', 觉醒: '合成', 重放: '登场', 古币: '河洛', 放大: '凯旋', 装备: '合成', 施法: '闪现', 保存: '复生', 充能: '凯旋', 打出: '登场', 卖掉: '退场', 复制: '合成', 保护: '复生', 叠加: '凯旋', 收割: '凯旋', 战术牌: '逐鹿', 累计: '凯旋' }[k] || '凯旋';
}

function stageCard(r, st) {
  const x = r.stages[st.id] || {};
  const B = new Set(r.board.map((b) => b.h));
  if (st.kind === 'auction') {
    return `<div class="st auc"><div class="sh"><b>${st.name}</b><span>${st.rounds}</span></div>
      <div class="cdrow">${(x.bid || []).map(([h, cap]) => card(h, { cap: `≤${cap}`, core: h === r.carry, keep: B.has(h) })).join('')}</div>
      <ul>${(x.bid || []).filter((b) => b[2]).map(([h, , why]) => `<li>${esc(h)}：${esc(why)}</li>`).join('')}</ul>
      <div class="meta">拍品：${st.pool}</div></div>`;
  }
  return `<div class="st"><div class="sh"><b>${st.name}</b><span>${st.rounds}</span></div>
    <div class="cdrow">${(x.buy || []).map((h) => card(h, { core: h === r.carry, keep: B.has(h) })).join('')}</div>
    <ul>${(x.do || []).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
    <div class="meta">每回合 +${st.income} 能量 · ${st.level}</div></div>`;
}

function codeBlock(r, c) {
  const diff = [c.missing.length ? `少了${c.missing.join('、')}` : '', c.extra.length ? `多了${c.extra.join('、')}` : ''].filter(Boolean).join('，');
  return `<div class="code">
    <div>
      <h3>导入游戏：${esc(c.name)}</h3>
      <p>官方社区阵容，被导入 ${wan(c.uses)} 次。${diff ? `和这套相比${esc(diff)}。` : '和这套一致。'}</p>
      <ol><li>复制阵容码</li><li>游戏大厅右下角「阵容」→「收藏阵容」</li><li>点「导入阵容」</li></ol>
      <div class="k">${esc(c.key)}</div>
    </div>
    <button class="btn" data-code="${r.id}">${I.copy}复制阵容码</button>
  </div>`;
}

let routeMountSeq = 0;

async function routeMount(id, seq = ++routeMountSeq) {
  const r = R[id];
  if (!r) return;
  const f = F[id];
  rglass?.destroy(); rglass = null;
  const cv = $('#rgl');
  if (!cv || !f.splash) return;
  const narrow = innerWidth < 760;
  const dark = darkMQ.matches;
  const g = new Glass(cv, { flute: narrow ? 18 : 30, edge: narrow ? 0 : 0.5, vert: 0, frost: 0.7, tint: dark ? [0.04, 0.055, 0.11] : [0.91, 0.93, 0.98] });
  const img = new Image();
  img.src = f.splash.src;
  await img.decode().catch(() => {});
  // 图片解码期间可能发生路由切换。旧任务不能再操作已经替换的 canvas。
  if (seq !== routeMountSeq || !cv.isConnected || $('#rgl') !== cv) {
    g.destroy();
    return;
  }
  if (!g.ok) {
    $('#rstage').insertAdjacentHTML('afterbegin', `<img class="still" alt="" src="${esc(f.splash.src)}" style="object-position:${f.splash.fx}% 30%">`);
    return;
  }
  rglass = g;
  // 窄屏：画面在上、文字在下，玻璃只做一道从下往上的磨砂
  const fx = narrow ? f.splash.fx / 100 : Math.min(0.85, f.splash.fx / 100 + 0.12);
  g.set(0, img, fx, 0.3);
  g.set(1, img, fx, 0.3);
  if (narrow) { g.o.edge = 0; g.open = 1; g.amt = 0; } else { g.open = 1; }
  g.draw();
  if (!RM) {
    const st = $('#rstage');
    st.parentElement.addEventListener('pointermove', (e) => { const b = st.getBoundingClientRect(); g.pointer((e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height); });
  }
}

// ---------- 页面：对局模式 ----------
let wake = null;
let wakeRequest = null;
let wantWake = false;

function parsePlayStep(value) {
  const step = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isInteger(step) && step >= 0 && step < STAGES.length ? step : null;
}

function savedPlay(route) {
  const saved = store.get('play.' + route.id, null);
  const step = parsePlayStep(saved?.step ?? saved);
  return { step, lord: step !== null && route.lords.includes(saved?.lord) ? saved.lord : null };
}

function playState(route, q) {
  const saved = savedPlay(route);
  const requestedLord = q.get('lord');
  const explicitStep = q.get('s');
  const lord = route.lords.includes(requestedLord) ? requestedLord :
    (explicitStep === null && saved.lord) || lordFor(route).lord;
  const step = explicitStep === null ? saved.step : parsePlayStep(explicitStep);
  return { lord, step: step ?? 0 };
}

function playHref(id, lord, step) {
  return `/play/${esc(id)}?lord=${encodeURIComponent(lord)}&amp;s=${step}`;
}

function resumePlayLink(route, fallbackLord) {
  const { step, lord } = savedPlay(route);
  if (!(step > 0)) return '';
  const own = owned();
  if (lord && own.length && !own.includes(lord)) return '';
  return `<a class="btn" data-play-resume href="${playHref(route.id, lord || fallbackLord, step)}">继续上次 · ${esc(STAGES[step].name)}</a>`;
}

function playPage(id, q) {
  const r = R[id];
  if (!r) return notFound();
  const { lord, step: i } = playState(r, q);
  const st = STAGES[i];
  const x = r.stages[st.id] || {};
  const B = new Set(r.board.map((b) => b.h));
  const have = new Set(), fresh = new Set();
  STAGES.slice(0, i + 1).forEach((s, k) => {
    const y = r.stages[s.id] || {};
    [...(y.buy || []), ...(y.bid || []).map((b) => b[0])].forEach((h) => { if (!have.has(h) && k === i) fresh.add(h); have.add(h); });
  });
  const tip = RULES.find((t) => t.stage === st.id);
  const next = STAGES[i + 1], prev = STAGES[i - 1];
  const f = F[id];
  const body = st.kind === 'auction' ? `
      <p class="lab">出价上限（能量）</p>
      <div class="bid">${(x.bid || []).map(([h, cap, why]) => card(h, { cap: `最多 ${cap}`, why, core: h === r.carry, keep: B.has(h) })).join('')}</div>
      <ul class="todo">
        ${x.bid?.[0] ? `<li>第一目标：${esc(x.bid[0][0])}${x.bid[0][2] ? `（${esc(x.bid[0][2])}）` : ''}</li>` : ''}
        <li>拍输了不花钱；出价会进分红池，血越少分得越多</li>
      </ul>` : `
      <p class="lab">买这些（金点 = 留到最后）</p>
      <div class="cdrow">${(x.buy || []).map((h) => card(h, { core: h === r.carry, keep: B.has(h) })).join('')}</div>
      <ul class="todo">${(x.do || []).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
      ${x.see?.length ? `<div class="see"><span class="t">这阶段看到就拿</span>${x.see.map((t) => `<button class="chip gold" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('')}</div>` : ''}`;
  return `<div class="play">
    <div class="pbar"><div class="wrap">
      <a class="back" href="/r/${esc(id)}" aria-label="返回路线">${I.back}</a>
      <div class="ti"><b>${esc(r.name)}</b><small>${esc(lord)} · 第 ${i + 1} / ${STAGES.length} 步</small></div>
      <div class="dots">${STAGES.map((s, k) => `<button class="${s.kind === 'auction' ? 'auc' : ''} ${k < i ? 'done' : ''} ${k === i ? 'on' : ''}" data-step="${k}"${k === i ? ' aria-current="step"' : ''}>${s.kind === 'auction' ? `拍卖${'一二三'[['a1', 'a2', 'a3'].indexOf(s.id)]}` : s.name}</button>`).join('')}</div>
      <div class="ptools">
        ${'wakeLock' in navigator ? `<button class="btn ${wake ? 'on' : ''}" data-wake aria-pressed="${!!wake}" title="屏幕常亮">${I.sun}<span>常亮</span></button>` : ''}
        <button class="btn" data-pivot="${id}" title="撞车了 / 打不成">${I.swap}<span>撞车了</span></button>
      </div>
    </div></div>
    <div class="pmain">
      <div class="pstage" id="pstage">
        <h1 class="d" tabindex="-1">${st.name}</h1>
        <div class="rd"><span class="chip">${st.rounds}</span>${st.kind === 'auction' ? `<span class="chip gold">拍品：${st.pool}</span>` : `<span class="chip">每回合 +${st.income} 能量</span><span class="chip">${st.level}</span>`}</div>
        ${body}
        ${tip ? `<div class="tip"><b>${esc(tip.title)}</b>${esc(tip.body)}</div>` : ''}
      </div>
      <aside class="prail">
        <div class="bwrap"><p class="t"><span>成型站位</span><span>实线 = 这时应该已经买过</span></p>${boardSVG(r, { have, fresh, uid: 'p' })}</div>
        <div class="box"><p class="t"><span>天赋看到就拿</span></p><div class="chips">${r.talents.must.map((t) => `<button class="chip gold" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('')}</div>
          ${r.talents.avoid.length ? `<p class="t" style="margin-top:14px"><span>别拿</span></p><div class="chips">${r.talents.avoid.map((t) => `<button class="chip bad" data-card="${esc(t)}" data-card-kind="talents">${esc(t)}</button>`).join('')}</div>` : ''}
        </div>
      </aside>
    </div>
    <div class="pnav"><div class="wrap">
      <button class="btn" data-step="${i - 1}" ${prev ? '' : 'disabled'}>${I.back}${prev ? esc(prev.name) : '上一步'}</button>
      <span class="kbd">键盘 ← → 翻页 · 手机左右滑</span>
      ${next ? `<button class="btn go" data-step="${i + 1}"><span>下一步：${esc(next.name)}</span>${I.arrow}</button>` : `<a class="btn go" href="/r/${esc(id)}"><span>打完了</span>${I.arrow}</a>`}
    </div></div>
  </div>`;
}

// 当前对局页的路线 id；不在对局页时返回 undefined
function playId() {
  const { parts } = parse();
  if (parts.length === 2 && parts[0] === 'play' && Object.hasOwn(R, parts[1])) return parts[1];
}

function playStep(k, { focus = false } = {}) {
  const id = playId();
  const step = parsePlayStep(k);
  if (!id || step === null) return;
  const q = new URLSearchParams(location.search);
  const { lord } = playState(R[id], q);
  store.set('play.' + id, { step, lord });
  q.set('s', step);
  q.set('lord', lord);
  history.replaceState(history.state, '', `/play/${id}?${q}`);
  render({ step: true, focusPlayStage: focus });
}

function syncWakeButton() {
  const button = $('[data-wake]');
  button?.classList.toggle('on', !!wake);
  button?.setAttribute('aria-pressed', String(!!wake));
}

function stopWake() {
  wantWake = false;
  wakeRequest = null;
  const lock = wake;
  wake = null;
  void lock?.release().catch(() => {});
  syncWakeButton();
}

async function acquireWake(notify = false) {
  if (!wantWake || wake || wakeRequest || !playId() || document.hidden) return;
  const request = Promise.resolve().then(() => navigator.wakeLock.request('screen'));
  wakeRequest = request;
  try {
    const lock = await request;
    if (wakeRequest !== request || !playId() || document.hidden) {
      await lock.release();
      return;
    }
    if (lock.released) return;
    wake = lock;
    lock.addEventListener('release', () => {
      if (wake === lock) wake = null;
      syncWakeButton();
    }, { once: true });
    if (notify) toast('屏幕会保持常亮');
  } catch {
    if (wakeRequest === request && notify) {
      wantWake = false;
      toast('无法开启屏幕常亮');
    }
  } finally {
    if (wakeRequest === request) wakeRequest = null;
    syncWakeButton();
  }
}

function toggleWake() {
  if (wantWake) {
    stopWake();
    toast('屏幕常亮已关闭');
  } else {
    wantWake = true;
    void acquireWake(true);
  }
}

// 系统在标签隐藏时释放屏幕锁，返回对局界面时恢复。
document.addEventListener('visibilitychange', () => { if (!document.hidden) void acquireWake(); });

// ---------- 页面：棋手 ----------
const LORD_COMBOS_CACHE = new Map();
function lordCombinations(lord) {
  let rows = LORD_COMBOS_CACHE.get(lord);
  if (!rows) {
    rows = ROUTES.flatMap((route) => cachedRouteCombinations(route)
      .filter((row) => row.lord === lord)
      .map((row) => ({ ...row, route })))
      .sort((a, b) => b.sharePct - a.sharePct || a.rank - b.rank);
    LORD_COMBOS_CACHE.set(lord, rows);
  }
  return rows;
}

function lordsPage() {
  const list = Object.entries(L).sort((a, b) => a[0].localeCompare(b[0], 'zh-Hans-CN'));
  const scopes = LIVE_COMMANDER_SOURCES.map(({ key, meta }) => (
    `<p class="src">${esc(liveSnapshotLabel(key))}（${meta.totalGames.toLocaleString()} 局次）</p>`
  )).join('');
  return `<section class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h1 class="d" style="font-size:clamp(36px,5vw,64px)">棋手</h1><p>全对局统计包含未成型对局。公开组合按具体阵容统计。</p></div><button class="btn sm" data-owned>设置我有的棋手</button></div>
    ${scopes}
    <p class="src">公开组合 · ${esc(publicMeta.snapshotDate)} 快照 · ${publicScope()}</p>
    <details class="quick-reference" id="lord-reference">
      <summary>棋手技能和适配路线</summary>
      <div class="seo-content">${renderLordReference(CARDS.lords, ROUTES)}</div>
    </details>
    <div class="lgrid">${list.map(([n, v]) => {
    const row = lordCombinations(n)[0];
    const overall = LIVE_COMMANDER_SOURCES.map(({ key, meta, rows }) => {
      const live = rows.get(n);
      if (!live) return '';
      return `<div class="lc-overall" data-live-lord="${esc(n)}" data-commander-stats="${key}">
        <span class="lc-tag">${esc(meta.mode)} · 近 ${meta.windowDays} 天全对局 · ${esc(meta.snapshotDate)}</span>
        <div class="stats"><span>平均第<b>${live.avg.toFixed(2)}</b>名</span><span>前三<b>${cpPct(live.top3)}</b></span><span>登顶<b>${cpPct(live.first)}</b></span><span><b>${live.count.toLocaleString()}</b> 局</span></div>
      </div>`;
    }).join('');
    return `<button class="lc" data-lord="${esc(n)}" style="--lc:${LC[n] || 'var(--act)'}">
      <div class="pic"><img src="${esc(v.small)}" alt="" loading="lazy"></div>
      <div class="bd">
        <h3 class="d">${esc(n)}</h3>
        ${overall}
        ${row ? `<div class="stats"><span>${esc(row.lineup)}</span><span>平均第 <b>${row.avg.toFixed(2)}</b> 名</span><span>前三 <b>${publicPct(row.top3Pct)}</b></span><span>份额 <b>${publicPct(row.sharePct)}</b></span></div>` : '<p class="small" style="margin:0">当前公开榜单没有匹配到完整路线组合。</p>'}
        <div class="rs">${v.routes.length ? v.routes.map((id) => `<span class="chip">${esc(R[id].name)}</span>`).join('') : LORD_TRAP[n] ? `<span class="chip">有旧版样本</span>` : '<span class="chip">暂无法推荐</span>'}</div>
      </div>
    </button>`; }).join('')}</div>
  </section>`;
}

function openLord(n) {
  const v = L[n];
  if (!v) return;
  const trap = LORD_TRAP[n] && TRAPS.find((t) => t.id === LORD_TRAP[n]);
  const combinations = lordCombinations(n);
  const overall = LIVE_COMMANDER_SOURCES.map(({ key, meta, rows }) => {
    const live = rows.get(n);
    if (!live) return '';
    return `<div data-commander-stats="${key}">
      <h3>${esc(meta.mode)}全对局表现</h3>
      ${ruler(live.avg, { dp: 2, label: '平均名次' })}
      <div class="stats" style="margin-top:8px"><span>场次<b>${live.count.toLocaleString()}</b></span><span>前三<b>${cpPct(live.top3)}</b></span><span>登顶<b>${cpPct(live.first)}</b></span></div>
      <p class="src" style="margin-top:6px">${esc(meta.snapshotDate)} 快照 · 近 ${meta.windowDays} 天 · 含未成型对局</p>
    </div>`;
  }).join('');
  openSheet(`<div class="lordbig" style="--lc:${LC[n] || 'var(--act)'}"><img src="${esc(v.img)}" alt=""></div>
    <h2 class="d">${esc(n)}</h2>
    ${overall}
    ${combinations.length ? `<h3>公开棋手 × 阵容组合</h3>${combinations.slice(0, 5).map((row) => `<p><a class="btn sm" href="/r/${esc(row.route.id)}">${esc(row.lineup)} · ${row.avg.toFixed(2)} 名 · 份额 ${publicPct(row.sharePct)}</a></p>`).join('')}<p class="src">${publicScope()} · 组合没有逐条场次数</p>` : '<p class="small">当前公开榜单没有匹配到完整路线组合。</p>'}
    ${v.routes.length ? `<h3>打什么</h3><div class="chips">${v.routes.map((id) => `<a class="btn sm" href="/r/${esc(id)}">${esc(R[id].name)}</a>`).join('')}</div>` : trap ? '' : '<h3>打什么</h3><p class="small">当前路线库里还没有以它为主的打法，暂无法推荐。</p>'}
    ${trap ? `<h3>旧版样本</h3><p>${esc(trap.name)}：${esc(trap.why)}${esc(trap.fix)}</p>` : ''}
    <h3>技能</h3>
    ${v.stages.map((s) => s.cards.map((c) => `<div class="skill"><b>${esc(c.name)}<small>${esc(s.stage)}</small></b><p>${esc(c.text)}</p></div>`).join('')).join('')}`);
}

// ---------- 页面：查牌 ----------
let cq = { tab: 'heroes', q: '', fac: '全部', tier: 0 };
function cardsPage() {
  const tabs = [['heroes', '英雄'], ['effects', '效果牌'], ['equipment', '装备'], ['talents', '天赋']];
  const facs = ['全部', ...new Set(CARDS.heroes.map((c) => c.faction).filter(Boolean))];
  return `<section class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h1 class="d" style="font-size:clamp(36px,5vw,64px)">查牌</h1><p>官方卡面${CARDS.meta?.patch ? ` · ${esc(CARDS.meta.patch)} 快照` : ''}。点卡看效果和在哪些路线里用到。</p></div></div>
    <details class="quick-reference" id="card-reference">
      <summary>常用卡牌效果速查</summary>
      <div class="seo-content">${renderCardReference(CARDS, ROUTES)}</div>
    </details>
    <div class="cfilter">
      <input id="cq" type="search" placeholder="搜名字或效果，比如「复生」" value="${esc(cq.q)}" autocomplete="off">
      <div class="seg" id="ctab">${tabs.map(([k, n]) => `<button data-ctab="${k}" class="${cq.tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
      <div class="seg" id="cfac" ${cq.tab === 'heroes' ? '' : 'hidden'}>${facs.map((f) => `<button data-cfac="${esc(f)}" class="${cq.fac === f ? 'on' : ''}">${f === '全部' ? '全部阵营' : esc(short(f))}</button>`).join('')}</div>
      <div class="seg" id="ctier">${[0, 1, 2, 3, 4, 5].map((t) => `<button data-ctier="${t}" class="${cq.tier === t ? 'on' : ''}">${t ? `${t} 阶` : '全部'}</button>`).join('')}</div>
    </div>
    <div id="cgrid"></div>
  </section>`;
}
function cardsFill() {
  const g = $('#cgrid');
  if (!g) return;
  const q = cq.q.trim();
  let list = CARDS[cq.tab] || [];
  if (cq.tab === 'heroes' && cq.fac !== '全部') list = list.filter((c) => c.faction === cq.fac);
  if (cq.tier) list = list.filter((c) => c.tier === cq.tier);
  if (q) list = list.filter((c) => c.name.includes(q) || (c.text || '').includes(q) || (c.awake || '').includes(q));
  if (cq.tab === 'heroes') {
    g.className = 'cgrid';
    g.innerHTML = [...list].sort((a, b) => a.tier - b.tier).map((c) => card(c.name)).join('') || '<p class="small">没有找到。</p>';
  } else {
    g.className = 'cgrid txt';
    g.innerHTML = list.map((c) => `<button class="ci" data-card="${esc(c.name)}" data-card-kind="${esc(cq.tab)}"><img src="${esc(c.img || '')}" alt="" loading="lazy"><span><b>${esc(c.name)}</b><p>${esc(c.text || '')}</p></span></button>`).join('') || '<p class="small">没有找到。</p>';
  }
}

// 官方客户端的属性算法（research/raw/js-cards.js:1056-1058）：
// 暴击率 = criticalRate/10000*100，暴击效果 = (1+criticalEffect/10000)*100，攻速 = as/10000。
// 移速官方客户端不渲染，按原值显示（85 个英雄都是 4600）。
const stPct = (v) => `${+((v / 10000) * 100).toFixed(1)}%`;
function statTable(c) {
  const s = c.stats;
  if (!s) return '';
  const rows = [
    ['生命', s.hp],
    ['物攻', s.atk],
    ['法强', s.ap],
    ['护甲', s.phyDefense],
    ['魔抗', s.magDefense],
    ['暴击率', s.criticalRate == null ? null : stPct(s.criticalRate)],
    ['暴击效果', s.criticalEffect == null ? null : stPct(10000 + s.criticalEffect)],
    ['移速', s.moveSpeed],
    ['初始能量', s.mana0],
    ['攻速', s.as == null ? null : +(s.as / 10000).toFixed(1)],
  ].filter(([, v]) => v != null && v !== '');
  return rows.length ? `<h3>属性</h3><div class="stt">${rows.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>` : '';
}

function openCard(name, kind) {
  const c = kind ? CARDS[kind]?.find((item) => item.name === name) : BY[name];
  if (!c) return;
  const section = kind || c._k;
  const used = ROUTES.filter((r) => {
    if (section === 'equipment') return r.gear.includes(name);
    if (section === 'talents') return [...r.talents.must, ...r.talents.good].includes(name) || Object.values(r.stages).some((s) => s.see?.includes(name));
    return r.board.some((b) => b.h === name) || Object.values(r.stages).some((s) => s.buy?.includes(name) || s.bid?.some(([h]) => h === name));
  });
  const avoid = section === 'talents' ? ROUTES.filter((r) => r.talents.avoid.includes(name)) : [];
  const full = ART['hero:' + name];
  const nodes = c.skills?.[0]?.nodes || [];
  openSheet(`${full ? `<img class="big" src="${esc(full)}" alt="${esc(name)} 卡面">` : c.art ? `<img class="big" src="${esc(c.art)}" alt="">` : c.img ? `<img class="big" style="max-width:120px" src="${esc(c.img)}" alt="">` : ''}
    <h2 class="d">${esc(name)}</h2>
    <div class="chips">${c.tier ? `<span class="chip">${c.tier} 阶</span>` : ''}${c.faction ? `<span class="chip">${esc(c.faction)}</span>` : ''}${c.cost != null && section !== 'heroes' ? `<span class="chip">${c.cost} 能量</span>` : ''}</div>
    ${c.text ? `<p>${esc(c.text)}</p>` : ''}
    ${statTable(c)}
    ${c.awake ? `<h3>觉醒后</h3><p>${esc(c.awake)}</p>` : ''}
    ${c.skills?.[0] ? `<h3>技能：${esc(c.skills[0].name)}</h3><p>${esc(c.skills[0].text)}</p>${nodes.length ? `<div class="lv">${nodes.map((n) => `<div><span>${n.lv} 级</span>${esc(n.text)}</div>`).join('')}</div>` : ''}` : ''}
    ${(c.rel || []).length ? `<h3>可以变成</h3><ul class="plain">${c.rel.map((x) => `<li><b>${esc(x.name)}</b>：${esc(x.text)}</li>`).join('')}</ul>` : ''}
    ${used.length ? `<h3>用在这些路线</h3><div class="chips">${used.map((r) => `<a class="btn sm" href="/r/${esc(r.id)}">${esc(r.name)}</a>`).join('')}</div>` : ''}
    ${avoid.length ? `<h3>和这些路线冲突</h3><div class="chips">${avoid.map((r) => `<a class="chip bad" href="/r/${esc(r.id)}">${esc(r.name)}</a>`).join('')}</div>` : ''}`);
}

// ---------- 页面：阵容 ----------
// 数据来自 data/comps.json，由 scripts/build_comps_site.mjs 裁字段后输出到 data/comps.json。
// 三种「空」要分清楚：st 是 null = 没有统计，不显示 0；vars 是 null = 没抓过变阵，不提；vars 是 [] = 查过确实没有。
// 百分比文案：0 写 0%，不足 1% 保留一位小数（别把小比例抹成 0%），其余四舍五入到整数。
// 不再用 0.1 阈值切换精度：那样 9.9% 写 10.0%、10% 写 10%，同一个数两种写法（issue #20）。
const cpPct = (v) => { const p = v * 100; return p === 0 ? '0%' : p < 1 ? `${p.toFixed(1)}%` : `${Math.round(p)}%`; };

const retiredHero = (name) => Object.hasOwn(COMPS.meta?.retiredHeroes || {}, name);
const archivedComp = (r) => r.heroes.some(retiredHero);

function cpHero(name) {
  if (retiredHero(name)) return `<span class="chi" title="已下架的旧版英雄"><img src="${esc(COMPS.meta.retiredHeroes[name])}" alt="" loading="lazy" decoding="async"><span>${esc(name)}</span></span>`;
  const c = BY[name];
  // 变阵里可能出现查牌库里没有的牌（例如新英雄）：名字照显示，只是没有图标，不假装有。
  if (!c) return `<span class="chi pic-none" title="这张牌不在查牌库里">${esc(name)}</span>`;
  return `<button class="chi" type="button" data-card="${esc(name)}">${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy" decoding="async">` : ''}<span>${esc(name)}</span></button>`;
}

function cpLord(name) {
  const icon = lordIcon(name);
  return `<span class="cpl">${icon ? `<img src="${esc(icon)}" alt="">` : ''}${esc(name)}</span>`;
}

function cpVariant(v, current = false) {
  const rateLabel = current ? '阵容组内占比' : '登场率';
  const swap = [
    ...v.add.map((n) => `<b class="up"${retiredHero(n) ? ' title="已下架的旧版英雄"' : ''}>+${esc(n)}</b>`),
    ...v.rem.map((n) => `<b class="dn"${retiredHero(n) ? ' title="已下架的旧版英雄"' : ''}>−${esc(n)}</b>`),
  ].join('');
  return `<li><div class="sw">${swap || '<b>原阵容</b>'}</div>
    <div class="stats">${v.n != null ? `<span>${v.n.toLocaleString()} 局</span>` : ''}${v.ar != null ? `<span>${rateLabel}<b>${cpPct(v.ar)}</b></span>` : ''}${v.m != null ? `<span>平均名次<b>${v.m.toFixed(1)}</b></span>` : ''}</div></li>`;
}

const cpSearchText = (r) => [r.name, ...(r.heroes || []), ...(r.lords || [])].join(' ');

function cpSearchAttrs(r, group = [r]) {
  const searchable = group.map(cpSearchText).join(' ');
  const lords = [...new Set(group.flatMap((x) => x.lords || []))];
  return `data-comp-search="${esc(searchable)}" data-comp-lords="${esc(JSON.stringify(lords))}"`;
}

function cpCard(r, { current = false } = {}) {
  const st = r.st;
  const archived = archivedComp(r);
  const stats = st
    ? `<div class="stats"><span>登场率<b>${cpPct(st.a)}</b></span><span>平均名次<b>${st.m.toFixed(current ? 2 : 1)}</b></span><span>${st.n.toLocaleString()} 局</span></div>`
    : '<div class="src">暂无统计</div>';
  const vars = Array.isArray(r.vars)
    ? r.vars.length
      ? `<details class="cpv" data-lazy-variants data-comp-scope="${current ? 's2' : 'history'}" data-comp-code="${esc(r.code)}"><summary>查看变阵 <b>${r.vars.length}</b></summary><ol></ol></details>`
      : '<div class="src">查过，这套没有变阵</div>'
    : '';
  // 阵容码就是这条记录的 code（lineupCode）。预置阵容的短编号也能导入，同样给复制。
  const copyBtn = r.code
    ? `<button class="btn sm cpbtn" type="button" data-copy="${esc(r.code)}"${archived ? ' data-retired title="有已下架的牌，可能无法导入"' : ''}>${archived ? '复制旧阵容码' : '复制阵容码'}</button>`
    : '<button class="btn sm cpbtn" type="button" disabled>无阵容码</button>';
  const rt = cpRoute(r);
  const go = rt ? `<a class="cpgo" href="/r/${esc(rt.id)}" data-r="${esc(rt.id)}">去这里看打法 ${I.arrow}</a>` : '';
  return `<article class="cp" tabindex="-1" data-comp-item data-comp-scope="${current ? 's2' : 'history'}" id="${current ? 'cp-s2' : 'cp'}-${esc(r.code)}">
    <div class="cphd"><h3 class="d">${esc(r.name)}</h3>${archived ? '<span class="chip archived">含下架牌</span>' : ''}${r.preset ? '<span class="chip">官方预置</span>' : ''}</div>
    <div class="cpls">${r.lords.map(cpLord).join('')}<span class="src">社区阵容 ${esc(r.code)}</span></div>
    <div class="chs">${r.heroes.map(cpHero).join('')}</div>
    ${stats}${vars}
    <div class="cpft">${copyBtn}${go}</div>
  </article>`;
}

// 阵容榜：按 rosterKey 把「同一套英雄、不同阵容码」的记录合成一组，组只占一行。
// 只用 datawxq 的统计（脚本已经按这个来源过滤过，st 为 null 的进不来），按平均名次升序。
// 平均名次越低越好；同分时场次多的排前面（样本更实）。
const CP_TOP = 10;
// 变阵明细只在展开时生成；阵容记录仍可直接搜索。
document.addEventListener('toggle', (e) => {
  const details = e.target;
  if (details?.tagName !== 'DETAILS' || !details.open || !('lazyVariants' in details.dataset)) return;
  const scope = details.dataset.compScope;
  let record;
  let isGroupRatio = false;
  if (scope === 'live-peak' || scope === 'live-grandPrix') {
    const bucket = scope === 'live-peak' ? LIVE_STATS.peak : LIVE_STATS.grandPrix;
    record = bucket?.find((x) => x.key === details.dataset.compCode);
    isGroupRatio = true;
  } else {
    const records = scope === 's2' ? COMPS.currentSeason?.records : COMPS.records;
    record = records?.find((x) => x.code === details.dataset.compCode);
    isGroupRatio = scope === 's2';
  }
  const list = details.querySelector('ol');
  if (!record || !Array.isArray(record.vars) || !list) return;
  list.innerHTML = record.vars.map((v) => cpVariant(v, isGroupRatio)).join('');
  delete details.dataset.lazyVariants;
}, true);

function cpTop() {
  const groups = new Map();
  for (const r of COMPS.records || []) {
    if (!r.st || !r.rosterKey) continue;
    const g = groups.get(r.rosterKey);
    if (g) g.push(r);
    else groups.set(r.rosterKey, [r]);
  }
  return [...groups.values()]
    .sort((a, b) => a[0].st.m - b[0].st.m || b[0].st.n - a[0].st.n)
    .slice(0, CP_TOP);
}

// 阵容名会随版本改，不能按名字写死。Jaccard >= 0.86 视为同一套；
// 或者主核相同、至少 5 张牌重合（换了两三张的变阵），也算有对应打法。
function cpRoute(r) {
  if (archivedComp(r)) return null;
  let best = null, bj = 0;
  for (const rt of ROUTES) {
    const x = jac(r.heroes, rt.board.map((b) => b.h));
    if (!(x.j >= 0.86 || (x.hit >= 5 && r.heroes.includes(rt.carry)))) continue;
    if (x.j > bj) { bj = x.j; best = rt; }
  }
  return best;
}

function cpRank() {
  const top = cpTop();
  if (!top.length) return '';
  const scope = COMPS.meta?.statsScope;
  // 样本数与抓取日期来自 data/comps.json 的 statsSnapshot（经 build_comps_site 进 meta），不写死。
  const sampleCount = COMPS.meta?.statsSampleCount;
  const fetchedAt = COMPS.meta?.statsFetchedAt;
  const facts = [
    typeof sampleCount === 'number' && Number.isFinite(sampleCount) ? `${sampleCount.toLocaleString('en-US')} 局样本` : '',
    typeof fetchedAt === 'string' && fetchedAt ? `更新于 ${esc(fetchedAt.slice(0, 10))}` : '',
  ].filter(Boolean).join(' · ');
  return `<div class="cprank">
    <div class="cprh"><b class="d">历史样本平均名次前 ${top.length} 套</b><span class="src">统计维度：全服${scope ? `（${esc(scope)}）` : ''}${facts ? ` · ${facts}` : ''} · 按平均名次升序，越低越好</span></div>
    <ol class="cprs">${top.map((g, i) => {
    const r = g[0];
    const rt = cpRoute(r);
    const groupLords = [...new Set(g.flatMap((x) => x.lords || []))];
    return `<li class="cpr" data-comp-topten ${cpSearchAttrs(r, g)}>
      <span class="rank">${i + 1}</span>
      <div class="cprn"><b class="d">${esc(r.name)}</b><span class="cprl">${groupLords.map(cpLord).join('')}</span>${g.length > 1 ? `<span class="src">共 ${g.length} 套同阵容</span>` : ''}</div>
      ${ruler(r.st.m, { sm: true, dp: 2 })}
      <div class="cprst"><span>吃鸡<b>${cpPct(r.st.f)}</b></span><span>前三<b>${cpPct(r.st.t)}</b></span><span class="cprg">${r.st.n.toLocaleString()} 局</span></div>
      <div class="cpra">${rt ? `<a class="btn sm" href="/r/${esc(rt.id)}" data-r="${esc(rt.id)}">查看打法</a>` : `<span class="src">${archivedComp(r) ? '历史阵容 · 含下架牌' : '暂无对应打法'}</span>`}</div>
    </li>`;
  }).join('')}</ol>
  </div>`;
}

function compLordOptions() {
  const records = [...PUBLIC_SOURCES.wxqWiki.lineups, ...(COMPS.currentSeason?.records || []), ...(COMPS.records || [])];
  return [...new Set([
    ...records.flatMap((r) => r.lords || []),
    ...PUBLIC_SOURCES.whatsYour.combinations.map((combination) => combination.lord),
    ...AVAILABLE_LIVE_LINEUP_MODES.flatMap((key) => LIVE_STATS[key].flatMap((row) => row.commanders.map(({ name }) => name))),
    ...LIVE_COMMANDER_SOURCES.flatMap(({ rows }) => [...rows.keys()]),
  ])].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

function cpSearchControls() {
  return `<section class="wrap sec comp-search" aria-label="阵容筛选">
    <div class="hdr"><h1 class="d">阵容榜</h1></div>
    <div class="comp-search-controls">
      <div class="comp-search-field"><label for="comp-search">搜索阵容名、英雄或棋手</label><input id="comp-search" type="search" placeholder="输入阵容名、英雄或棋手" autocomplete="off" aria-describedby="comp-search-status comp-search-empty"></div>
      <div class="comp-search-field"><label for="comp-lord">按棋手筛选</label><select id="comp-lord" aria-describedby="comp-search-status comp-search-empty"><option value="">全部棋手</option>${compLordOptions().map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}</select></div>
      <button class="btn sm" type="button" data-comp-clear>清除筛选</button>
    </div>
    <div class="comp-search-info"><p id="comp-search-status" class="small" role="status" aria-live="polite" aria-atomic="true"></p><p id="comp-search-empty" class="small comp-search-empty" hidden>没有找到符合条件的阵容，请换个关键词或棋手。</p></div>
  </section>`;
}

const ARCHIVE_PAGE_SIZE = 32;
let compsCache = null;

function archiveWindow(scope, records) {
  const grid = $(`[data-comp-grid="${scope}"]`);
  if (!grid) return null;
  const current = scope === 's2';
  const anchorPrefix = current ? '#cp-s2-' : '#cp-';
  return {
    current,
    grid,
    more: $(`[data-comp-more="${scope}"]`),
    entries: records.map((record) => ({ record, search: cpSearchText(record).toLowerCase(), lords: new Set(record.lords) })),
    pinned: records.find((record) => location.hash === anchorPrefix + record.code),
    rendered: [],
    limit: ARCHIVE_PAGE_SIZE,
  };
}

function buildCompsCache() {
  const input = $('#comp-search'), select = $('#comp-lord');
  if (!input || !select) return null;
  const index = (selector) => $$(selector).map((el) => {
    let lords = [];
    try { lords = JSON.parse(el.dataset.compLords || '[]'); } catch {}
    return {
      el,
      search: (el.dataset.compSearch || '').toLowerCase(),
      lords: new Set(lords),
    };
  });
  const live = index('#live-comps [data-live-item]').map((item) => ({ ...item, mode: item.el.dataset.liveMode }));
  const current = index('#public-popular .public-lineup');
  const wiki = index('#wiki-lineups .wiki-lineup');
  const topTen = index('#historical-comps [data-comp-topten]');
  return {
    input,
    select,
    groups: { live, current, wiki, topTen },
    all: [...current, ...wiki, ...topTen],
    archives: {
      s2: archiveWindow('s2', COMPS.currentSeason?.records || []),
      history: archiveWindow('history', COMPS.records || []),
    },
    filter: '',
    sections: {
      publicPopular: $('#public-popular'),
      wikiLineups: $('#wiki-lineups'),
      s2Comps: $('#s2-comps'),
      historicalComps: $('#historical-comps'),
      rank: $('#historical-comps .cprank'),
    },
    liveResults: $('#live-comps-results'),
    liveEmpty: $('#live-comps-empty'),
    modeButtons: $$('#live-mode-tabs [data-live-mode]'),
    status: $('#comp-search-status'),
    empty: $('#comp-search-empty'),
  };
}

function paintArchive(window, matches, filtering) {
  if (!window) return 0;
  const records = window.entries.filter(matches).map(({ record }) => record);
  const visible = records.slice(0, window.limit);
  if (!filtering && window.pinned && !visible.includes(window.pinned)) visible.push(window.pinned);
  const samePrefix = window.rendered.every((record, i) => visible[i] === record);
  const from = samePrefix ? window.rendered.length : 0;
  if (!samePrefix || visible.length !== from) {
    const html = visible.slice(from).map((record) => cpCard(record, { current: window.current })).join('');
    if (samePrefix) window.grid.insertAdjacentHTML('beforeend', html);
    else window.grid.innerHTML = html;
    window.rendered = visible;
  }
  window.more.hidden = records.length <= visible.length;
  window.more.textContent = `显示更多（已显示 ${visible.length} / ${records.length} 套）`;
  return records.length;
}

function compsFill() {
  if (!compsCache || !compsCache.input.isConnected) compsCache = buildCompsCache();
  if (!compsCache) return;
  const { input, select, groups, all, archives, sections, status, empty, liveResults, liveEmpty, modeButtons } = compsCache;
  const query = input.value.trim().toLowerCase();
  const lord = select.value;
  const filter = JSON.stringify([query, lord]);
  if (compsCache.filter !== filter) {
    for (const archive of Object.values(archives)) if (archive) archive.limit = ARCHIVE_PAGE_SIZE;
    compsCache.filter = filter;
  }
  const matches = (item) => (!query || item.search.includes(query)) && (!lord || item.lords.has(lord));
  for (const item of all) item.el.hidden = !matches(item);
  let visibleLive = 0;
  let liveScopeTotal = 0;
  const perMode = new Map(AVAILABLE_LIVE_LINEUP_MODES.map((mode) => [mode, 0]));
  for (const item of groups.live) {
    const modeOk = liveMode === 'all' || item.mode === liveMode;
    if (modeOk) liveScopeTotal += 1;
    const inResults = matches(item);
    if (inResults) perMode.set(item.mode, perMode.get(item.mode) + 1);
    const matched = modeOk && inResults;
    item.el.hidden = !matched;
    if (matched) visibleLive += 1;
  }
  const filtering = !!(query || lord);
  for (const button of modeButtons) {
    const mode = button.dataset.liveMode;
    const count = mode === 'all' ? [...perMode.values()].reduce((sum, n) => sum + n, 0) : perMode.get(mode);
    button.textContent = filtering ? `${button.dataset.modeLabel}（${count} 套匹配）` : button.dataset.modeLabel;
  }
  if (liveEmpty) liveEmpty.hidden = visibleLive > 0;
  if (liveResults) liveResults.hidden = visibleLive === 0;
  const visibleCurrent = groups.current.filter((item) => !item.el.hidden).length;
  const visibleWiki = groups.wiki.filter((item) => !item.el.hidden).length;
  const visibleS2 = paintArchive(archives.s2, matches, filtering);
  const visibleHistory = paintArchive(archives.history, matches, filtering);
  const visibleTopTen = groups.topTen.filter((item) => !item.el.hidden).length;
  if (sections.publicPopular) sections.publicPopular.hidden = visibleCurrent === 0;
  if (sections.wikiLineups) sections.wikiLineups.hidden = visibleWiki === 0;
  if (sections.s2Comps) sections.s2Comps.hidden = visibleS2 === 0;
  if (sections.historicalComps) {
    sections.historicalComps.hidden = !!archives.history && visibleHistory + visibleTopTen === 0;
  }
  if (sections.rank) sections.rank.hidden = visibleTopTen === 0;
  if (status) {
    const totals = [
      `实测阵容 ${visibleLive} / ${liveScopeTotal} 套`,
      `公开榜 ${visibleCurrent} / ${groups.current.length} 套`,
      `知识库 ${visibleWiki} / ${groups.wiki.length} 套`,
    ];
    if (archives.s2) totals.push(`历史 S2 ${visibleS2} / ${archives.s2.entries.length} 套`);
    if (groups.topTen.length) totals.push(`历史前十 ${visibleTopTen} / ${groups.topTen.length} 套`);
    if (archives.history) totals.push(`历史 ${visibleHistory} / ${archives.history.entries.length} 套`);
    status.textContent = totals.join(' · ');
  }
  if (empty) empty.hidden = visibleLive + visibleCurrent + visibleWiki + visibleS2 + visibleHistory + visibleTopTen !== 0;
}

function archiveGrid(scope) {
  return `<div class="cpgrid" data-comp-grid="${scope}"></div>
    <button class="btn sm comp-more" type="button" data-comp-more="${scope}" hidden>显示更多</button>`;
}

function cpCurrentSeason() {
  const s2 = COMPS.currentSeason;
  if (!s2?.records?.length) return '';
  const m = s2.meta;
  const discoverySource = m.discoveryScope === 'allPlayers' ? '「全服玩家」来源'
    : m.discoveryScope === 'topPlayers' ? '「顶尖棋手」来源' : '已核对的候选来源';
  const excludedSummary = m.excludedCount > 0 ? `另有 ${m.excludedCount} 组详情核验未通过，已排除。` : '';
  return `<section id="s2-comps" class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h2 class="d">历史 S2 阵容统计</h2><p>历史快照 · 万象大赛 · 近 ${esc(m.windowDays)} 天 · ${esc(m.version)} · 更新于 ${esc(m.statsFetchedAt.slice(0, 10))}</p></div></div>
    <div class="cpsum">从${esc(discoverySource)}按最低 ${esc(m.discoveryMinimumCount ?? '—')} 场筛得 ${esc(m.discoveryTotal ?? m.discoveryCount)} 组（${esc(m.discoveryPageCount ?? '—')} 页），统计口径为全服。对照本次抓取的腾讯官网阵容 ${esc(m.officialFeedPages ?? '—')} 页、${esc(m.officialFeedRecords ?? '—')} 套，${esc(m.officialMatchCount)} 组英雄名单完全一致；详情核验后收录 ${esc(m.matchedCount)} 套，其余候选不收录。${esc(excludedSummary)}共 ${esc(m.variantsTotal)} 条变阵。</div>
    ${archiveGrid('s2')}
  </section>`;
}

function cpHistoricalSection() {
  const m = COMPS.meta || {};
  const recs = COMPS.records || [];
  if (!recs.length) {
    return `<section id="historical-comps" class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
      <div class="hdr"><div><h2 class="d">历史阵容</h2>
        ${compsLoaded ? '<p>当前没有历史阵容存档。</p>' : compsFailed
          ? '<p data-comp-history-unavailable>历史阵容暂时无法载入。</p><button class="btn sm" type="button" data-comps-retry>重试加载</button>'
          : '<p role="status">正在加载历史阵容…</p>'}
      </div></div>
    </section>`;
  }
  return `<section id="historical-comps" class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h2 class="d" style="font-size:clamp(36px,5vw,64px)">历史阵容</h2><p>保留旧版官方社区阵容与 ${esc(String(m.statsFetchedAt || '').slice(0, 10))} 的统计快照，不与 S2 混算。</p></div></div>
    <div class="cpsum">共 ${recs.length} 套 · ${m.withStats || 0} 套有对局统计 · ${m.withVariants || 0} 套有变阵（${m.variantsTotal || 0} 条）${m.withRetiredHeroes ? ` · ${m.withRetiredHeroes} 套含下架牌，保留作历史记录` : ''}</div>
    ${cpRank()}
    ${archiveGrid('history')}
  </section>
  <section class="wrap sec">
    <p class="small">历史阵容名来自官方社区，是玩家原创内容，原文照录，版权归原作者。S2 阵容按英雄命名，阵容码来自匹配的官方社区记录。下架过的旧牌不会替换成同角色的新牌。登场率是这套阵容在统计对局里的占比，平均名次按 6 人一局算。统计和变阵只覆盖匹配到的那部分阵容。</p>
  </section>`;
}

function compsPage() {
  return `${cpSearchControls()}${liveCompsSection()}
    ${publicLineupsSection(false, PUBLIC_SOURCES.whatsYour.lineups.length)}
    ${wikiLineupsSection(PUBLIC_SOURCES.wxqWiki.lineups, false)}
    <div id="comps-archives">${cpCurrentSeason()}${cpHistoricalSection()}</div>`;
}

function scrollToCompAnchor() {
  if (!location.hash) return;
  const target = document.getElementById(location.hash.slice(1));
  if (target && !target.closest('[hidden]')) target.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
}

function refreshCompsHistory() {
  const archive = $('#comps-archives');
  const select = $('#comp-lord');
  if (!archive || !select) return;
  archive.innerHTML = cpCurrentSeason() + cpHistoricalSection();
  const selected = select.value;
  select.replaceChildren(new Option('全部棋手', ''), ...compLordOptions().map((name) => new Option(name, name)));
  select.value = selected;
  compsCache = null;
  compsFill();
  if (location.hash.startsWith('#cp-') && !location.hash.startsWith('#cp-live-')) scrollToCompAnchor();
}

// ---------- 页面：规则 ----------
function rulesPage() {
  return `<section class="wrap sec" style="padding-top:clamp(24px,4vw,48px)">
    <div class="hdr"><div><h1 class="d" style="font-size:clamp(36px,5vw,64px)">通用规则</h1><p>不管打哪套都适用。对局模式里会在对应阶段提醒。</p></div></div>
    <div class="rules">${RULES.map(ruleCard).join('')}</div>
  </section>
  ${publicLineupsSection()}`;
}

function notFound() { return `<section class="wrap seo-content"><h1 class="d">没有这个页面</h1><p><a class="btn" href="/">回到开局</a></p></section>`; }

// ---------- 抽屉 ----------
function openSheet(html) {
  panel.innerHTML = `<button class="x" data-close aria-label="关闭">${I.x}</button>${html}`;
  if (!sheet.open) sheet.showModal();
  panel.scrollTop = 0;
}
sheet.addEventListener('click', (e) => { if (e.target === sheet || e.target.closest('[data-close]')) sheet.close(); });

function historyNoteHTML() {
  const historyDate = String(COMPS.meta?.statsFetchedAt || '').slice(0, 10);
  const s2Date = String(COMPS.currentSeason?.meta?.statsFetchedAt || '').slice(0, 10);
  const archived = compsLoaded ? `历史阵容统计 ${esc(historyDate || '无快照')}；S2 样本 ${esc(s2Date || '无快照')}。`
    : compsFailed ? '<span>历史阵容暂时无法载入。</span> <button class="link" type="button" data-comps-retry>重试</button>'
      : '正在加载历史阵容。';
  return `旧路线统计快照 ${esc(routeStatsDate())}。${archived}`;
}

function openNote() {
  const { peak, grandPrix } = LIVE_STATS.meta;
  const grandPrixFilter = grandPrix.filterVersion ? ` 阵容筛选版本 ${esc(grandPrix.filterVersion)}。` : '';
  openSheet(`<h2 class="d">数字怎么来的</h2>
    <p>路线打法按官方卡面与机制编写。公开组合和社区指标按各自统计口径展示。</p>
    <dl>
      <dt>平均名次</dt><dd>6 人一局，第 1 名最好，3.5 是平均。</dd>
      <dt>前三 · 吃鸡</dt><dd>进前三、拿第一的对局比例。</dd>
      <dt>组合平均名次</dt><dd>统计对象是榜单中具体的棋手 × 阵容组合，不代表棋手所有对局，也不代表本站完整路线的成绩。路线展示只匹配包含路线主核、至少五张英雄重合且棋手适配的公开条目。</dd>
      <dt>份额 · 登顶 · 前三</dt><dd>这些指标没有逐条组合场次数，也没有按本局禁用拆分，因此不能从这里推出按禁用的成绩或可靠样本量。</dd>
      <dt>历史搭档参考</dt><dd>旧快照中同一个主核的对局，比较有这张牌和没有这张牌的结果，扣除了这张牌在所有对局里的平均表现。</dd>
      <dt>历史撞车参考</dt><dd>旧快照中同局多一个对手也打这个主核时的名次变化，扣除了对手阵容本身强弱的影响。</dd>
      <dt>社区使用量 · 评分 · 点赞</dt><dd>使用量按页面万次显示值记录，评分与点赞也不代表对局胜率。当前页面只包含部分阵容卡片。</dd>
      <dt>同阵容组对局</dt><dd>卡片所列英雄与实测或历史阵容组的英雄集合一致、棋手适配时，显示对应统计。阵容组成绩覆盖该组全部棋手。同一张卡片内每份快照只显示一次。不同日期的快照分别显示。</dd>
      <dt>实测对局统计</dt><dd>
        ${LIVE_COMMANDER_SOURCES.map(({ key, meta }) => `<div data-live-note="${key}"><b>棋手全对局</b> · ${esc(liveSnapshotLabel(key))} · ${meta.count} 位棋手，${meta.totalGames.toLocaleString()} 局次（含未成型对局）。</div>`).join('')}
        <div data-live-note="peak"><b>${esc(liveSnapshotLabel('peak'))}</b> · ${peak.collectedCount} 套阵容，${peak.sampleCount.toLocaleString()} 份样本${liveVariantCoverage(peak)}。</div>
        <div data-live-note="grandPrix"><b>${esc(liveSnapshotLabel('grandPrix'))}</b> · ${grandPrix.collectedCount} 套阵容，${grandPrix.sampleCount.toLocaleString()} 份样本${liveVariantCoverage(grandPrix)}。${grandPrixFilter}</div>
      </dd>
    </dl>
    <h3>没有数据的部分</h3>
    <p>站位、拍卖出价上限、每个阶段买哪些牌，来自卡面机制和社区打法。</p>
    <h3>历史存档</h3>
    <p id="history-note">${historyNoteHTML()}</p>`);
  if (!compsLoaded && !compsFailed) void ensureComps();
}

// 完整棋手池：官方卡池里的 lords，不按是否有样本或推荐路线过滤。
function allLords() {
  const out = new Map();
  for (const c of CARDS.lords || []) out.set(c.name, { name: c.name, img: c.img || '' });
  for (const [n, x] of Object.entries(L)) if (!out.has(n)) out.set(n, { name: n, img: x.icon || '' });
  return [...out.values()];
}

function openOwned() {
  const own = new Set(owned());
  const list = allLords().map((x) => ({ ...x, can: (L[x.name]?.routes || []).length > 0 }));
  list.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  openSheet(`<h2 class="d">我有的棋手</h2><p>点选你有的棋手，开局推荐只用这些。一个都不选 = 不限制。</p>
    <div class="lordpick">${list.map((x) => { const on = own.has(x.name); const img = x.img || lordIcon(x.name); return `<button class="${on ? 'on' : ''}" data-own="${esc(x.name)}" aria-pressed="${on}"${x.can ? '' : ' disabled title="当前路线库里还没有以它为主的打法"'}>${img ? `<img src="${esc(img)}" alt="">` : ''}${esc(x.name)}${x.can ? '' : '<small>暂无法推荐</small>'}</button>`; }).join('')}</div>
    <p style="margin-top:18px;display:flex;gap:10px"><button class="btn go" data-close>好了</button><button class="btn ghost" data-own-clear>全部清除</button></p>`);
}

function openPivot(id) {
  const r = R[id], f = F[id];
  const cont = f.contest;
  openSheet(`<h2 class="d">打不成怎么办</h2>
    <p>历史撞车参考 · ${esc(routeStatsDate())} 快照。${cont?.level === 1 ? `${esc(r.carry)}被抢一两张时影响较小。` : `前 4 回合看到有人和你凑${esc(r.carry)}，可以结合下方条件考虑换路线。`}</p>
    <div class="pivots" style="margin-top:14px">${r.pivots.map((p) => `<div class="pv" style="grid-template-columns:1fr"><div class="w">${esc(p.when)}</div><div class="h">${esc(p.do)}</div>${p.to ? `<a class="btn sm" href="/play/${esc(p.to)}" style="justify-self:start">改打${esc(R[p.to].name)} ${I.arrow}</a>` : ''}</div>`).join('')}</div>`);
}

// ---------- 路由 ----------
function parse() {
  const p = location.pathname.replace(/\/+$/, '').replace(/\/index\.html$/, '');
  return { parts: p ? p.slice(1).split('/') : [], q: new URLSearchParams(location.search) };
}

// 站内跳转统一走这里：换地址不刷新页面
function go(p, { replace = false } = {}) {
  if (replace) history.replaceState(null, '', p);
  else history.pushState(null, '', p);
  render();
}

let lastKey = '';
let renderSeq = 0;
function render(o = {}) {
  const { parts, q } = parse();
  const [firstPart, b] = parts;
  const route = parts.length === 2 && Object.hasOwn(R, b) ? R[b] : null;
  if (firstPart === 'route' && route) {
    go('/r/' + route.id + location.search + location.hash, { replace: true });
    return;
  }
  let a = 'miss';
  if (!parts.length) a = undefined;
  else if (parts.length === 1 && FIXED_PATHS.has(firstPart)) a = firstPart;
  else if (route && (firstPart === 'r' || firstPart === 'play')) a = firstPart;
  const seq = ++renderSeq;
  const archiveWasLoaded = compsLoaded;
  const archiveHadFailed = compsFailed;
  if (a !== 'play' && (wantWake || wake || wakeRequest)) stopWake();
  const key = `${a || ''}/${b || ''}`;
  const first = !lastKey;
  const same = key === lastKey;
  lastKey = key;
  document.body.classList.toggle('playing', a === 'play');
  $$('.nav a').forEach((x) => x.classList.toggle('on', x.dataset.nav === (a === 'r' || a === 'play' ? 'routes' : a || 'home')));
  if (a !== undefined && a !== '' && glass) { glass.destroy(); glass = null; }
  if (a !== 'r' && rglass) { rglass.destroy(); rglass = null; }
  let html, mount;
  if (!a) { html = homePage(q); mount = () => homeMount(q); }
  else if (a === 'routes') html = routesPage();
  else if (a === 'r') { html = routePage(b); mount = () => routeMount(b); }
  else if (a === 'play') html = playPage(b, q);
  else if (a === 'lords') html = lordsPage();
  else if (a === 'comps') {
    html = compsPage();
    mount = () => { compsFill(); scrollToCompAnchor(); };
  }
  else if (a === 'cards') { html = cardsPage(); mount = cardsFill; }
  else if (a === 'rules') html = rulesPage();
  else html = notFound();
  const swap = () => {
    if (seq !== renderSeq) return;
    compsCache = null;
    view.innerHTML = html;
    if (a === 'play' && q.get('s') === '0') store.set('play.' + b, { step: 0, lord: playState(route, q).lord });
    if (!o.keepScroll && !(o.step && same)) window.scrollTo(0, 0);
    mount && mount();
    if (o.focusPlayStage) $('.pstage h1')?.focus();
    reveal();
    setSeo(a === 'r' ? 'route' : a || 'home', route);
    if (routeNeedsComps(a)) {
      if (compsLoaded !== archiveWasLoaded || compsFailed !== archiveHadFailed) refreshArchiveView();
      if (!compsLoaded && !compsFailed) void ensureComps();
    }
  };
  if (!RM && !o.step && !first && document.startViewTransition && !same) document.startViewTransition(swap);
  else swap();
  if (o.step && !RM) $$('#pstage > *').forEach((el, i) => el.animate([{ opacity: 0, transform: 'translateX(18px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: i * 35, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }));
}

function setMeta(attr, name, content) {
  let el = $(`meta[${attr}="${name}"]`, document.head);
  if (content == null) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.append(el);
  }
  el.content = content;
}

function setSeo(key, route) {
  const [title, desc] = key === 'route' ? routeSeo(route) : key === 'play' ? playSeo(route) : SEO[key];
  let pagePath = FIXED_PATHS.get(key);
  if (key === 'home') pagePath = '/';
  if (key === 'route') pagePath = '/r/' + route.id;
  if (key === 'play') pagePath = '/play/' + route.id;
  const url = pagePath ? SITE + pagePath : null;
  document.title = title;
  setMeta('name', 'description', desc);
  setMeta('name', 'robots', key === 'play' || key === 'miss' ? NOINDEX : null);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', desc);
  setMeta('property', 'og:url', url);
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', desc);

  let canonical = $('link[rel="canonical"]', document.head);
  if (url) {
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.append(canonical);
    }
    canonical.href = url;
  } else canonical?.remove();

  const schema = pageSchema(key, route);
  let schemaEl = $('#page-schema', document.head);
  if (schema) {
    if (!schemaEl) {
      schemaEl = document.createElement('script');
      schemaEl.id = 'page-schema';
      schemaEl.type = 'application/ld+json';
      document.head.append(schemaEl);
    }
    schemaEl.textContent = JSON.stringify(schema);
  } else schemaEl?.remove();
}

let io;
function reveal() {
  io?.disconnect();
  if (RM) { $$('.rv').forEach((e) => e.classList.add('in')); return; }
  io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  $$('.rv').forEach((e) => io.observe(e));
}

// ---------- 事件 ----------
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-comps-retry]') && !compsPromise && !compsLoaded) {
    void ensureComps();
    refreshArchiveView();
  } else if (e.target.closest?.('[data-cards-retry]')) {
    void boot();
  }
});
// 站内链接（href="/..."）点击后走 pushState，不刷新页面；外链、新窗口、右键照常。
document.addEventListener('click', (e) => {
  if (!CARDS || e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (href === '#comp-search') {
    const search = $('#comp-search');
    if (!search) return;
    e.preventDefault();
    search.focus({ preventScroll: true });
    search.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  if (!href.startsWith('/') || href.startsWith('//')) return;
  e.preventDefault();
  go(href);
});

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-card],[data-lord],[data-code],[data-copy],[data-r],[data-note],[data-owned],[data-own],[data-own-clear],[data-step],[data-wake],[data-pivot],[data-ctab],[data-cfac],[data-ctier],[data-comp-clear],[data-comp-more],#live-mode-tabs [data-live-mode],[data-popular-mode]');
  if (!t) return;
  const d = t.dataset;
  if (d.card) { e.preventDefault(); openCard(d.card, d.cardKind); }
  else if (d.lord) openLord(d.lord);
  else if (d.code) {
    const c = F[d.code].code;
    const ok = await copy(c.key);
    toast(ok ? '阵容码已复制：游戏大厅「阵容」→「收藏阵容」→「导入阵容」' : `复制失败，阵容码：${c.key}`);
  } else if (d.copy) {
    const ok = await copy(d.copy);
    const copied = 'retired' in d ? '旧阵容码已复制：含下架牌，可能无法导入' : '阵容码已复制：游戏大厅「阵容」→「收藏阵容」→「导入阵容」';
    toast(ok ? copied : `复制失败，阵容码：${d.copy}`);
    if (ok && t.tagName === 'BUTTON') {
      const old = t.textContent;
      t.textContent = '已复制';
      setTimeout(() => { if (t.isConnected) t.textContent = old; }, 1500);
    }
  } else if (d.r && t.tagName !== 'A') { e.preventDefault(); go(`/r/${d.r}`); }
  else if ('note' in d) openNote();
  else if ('owned' in d) openOwned();
  else if (d.own) {
    const own = new Set(owned());
    own.has(d.own) ? own.delete(d.own) : own.add(d.own);
    store.set('owned', [...own]);
    ownDirty = true;
    t.classList.toggle('on'); t.setAttribute('aria-pressed', own.has(d.own));
  } else if ('ownClear' in d) {
    store.set('owned', []);
    ownDirty = true;
    $$('[data-own]').forEach((b) => { b.classList.remove('on'); b.setAttribute('aria-pressed', false); });
  } else if (d.step != null) playStep(d.step, { focus: true });
  else if ('wake' in d) toggleWake();
  else if (d.pivot) openPivot(d.pivot);
  else if (d.ctab) { cq.tab = d.ctab; cq.tier = 0; $$('#ctab button').forEach((b) => b.classList.toggle('on', b.dataset.ctab === cq.tab)); $('#cfac').hidden = cq.tab !== 'heroes'; $$('#ctier button').forEach((b) => b.classList.toggle('on', +b.dataset.ctier === 0)); cardsFill(); }
  else if (d.cfac) { cq.fac = d.cfac; $$('#cfac button').forEach((b) => b.classList.toggle('on', b.dataset.cfac === cq.fac)); cardsFill(); }
  else if (d.ctier != null) { cq.tier = +d.ctier; $$('#ctier button').forEach((b) => b.classList.toggle('on', +b.dataset.ctier === cq.tier)); cardsFill(); }
  else if ('compClear' in d) { $('#comp-search').value = ''; $('#comp-lord').value = ''; compsFill(); $('#comp-search').focus(); }
  else if (d.compMore) {
    const archive = compsCache?.archives[d.compMore];
    if (!archive) return;
    const nextIndex = archive.limit;
    const moveFocus = document.activeElement === t;
    archive.limit += ARCHIVE_PAGE_SIZE;
    compsFill();
    if (moveFocus) archive.grid.children[nextIndex]?.focus();
  }
  else if (d.liveMode) {
    liveMode = d.liveMode;
    const url = new URL(location.href);
    url.searchParams.set('mode', liveMode);
    if (url.hash.startsWith('#cp-live-') && !url.hash.startsWith(`#cp-live-${liveMode}-`)) url.hash = '';
    history.replaceState(history.state, '', url);
    $$('#live-mode-tabs button').forEach((button) => {
      const active = button.dataset.liveMode === liveMode;
      button.classList.toggle('on', active);
      button.setAttribute('aria-pressed', String(active));
    });
    compsFill();
  }
  else if (d.popularMode) refreshLivePopular(d.popularMode);
});
let ownDirty = false;
sheet.addEventListener('close', () => {
  // 改了「我的棋手」后刷新当前页（开局推荐会变）
  if (!ownDirty) return;
  ownDirty = false;
  lastKey = '';
  render({ keepScroll: true, step: true });
});
document.addEventListener('input', (e) => { if (e.target.id === 'cq') { cq.q = e.target.value; cardsFill(); } else if (e.target.id === 'comp-search') compsFill(); });
document.addEventListener('change', (e) => {
  if (e.target.matches('.ban input[name="ban"]')) {
    const ban = e.target.value;
    history.replaceState(null, '', '/?ban=' + encodeURIComponent(ban));
    showAnswer(ban, { quiet: e.target.matches(':focus-visible') });
  } else if (e.target.id === 'comp-lord') compsFill();
});
document.addEventListener('click', (e) => {
  // A repeat click has no change event. The .on class tracks the rendered answer.
  if (e.detail > 0 && e.target.matches?.('.ban.on input[name="ban"]:checked')) {
    scrollHomeAnswer($('#ans'));
  }
});
document.addEventListener('keydown', (e) => {
  const id = playId();
  if (!id || sheet.open || e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target.isContentEditable || e.target.closest?.('button,a,input,textarea,select,summary,[role="button"],[role="link"]')) return;
  const delta = e.key === 'ArrowRight' || e.key === ' ' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!delta) return;
  const { step } = playState(R[id], new URLSearchParams(location.search));
  if (parsePlayStep(step + delta) === null) return;
  e.preventDefault();
  playStep(step + delta, { focus: true });
});
let playSwipe = null;
document.addEventListener('touchstart', (e) => {
  const route = playId();
  const touch = e.touches[0];
  playSwipe = route && !sheet.open && e.touches.length === 1 && !e.target.closest('.dots,.prail')
    ? { route, x: touch.clientX, y: touch.clientY } : null;
}, { passive: true });
document.addEventListener('touchcancel', () => { playSwipe = null; }, { passive: true });
document.addEventListener('touchend', (e) => {
  const start = playSwipe;
  playSwipe = null;
  const end = e.changedTouches[0];
  if (!start || !end || sheet.open || playId() !== start.route) return;
  const dx = end.clientX - start.x, dy = end.clientY - start.y;
  if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.6) {
    const { step } = playState(R[start.route], new URLSearchParams(location.search));
    playStep(step + (dx < 0 ? 1 : -1));
  }
}, { passive: true });
addEventListener('scroll', () => $('#bar').classList.toggle('scrolled', scrollY > 8), { passive: true });
// 浏览器前进/后退
addEventListener('popstate', () => { if (CARDS) render(); });

// ---------- 启动 ----------
// 数据里的图片路径都写成 assets/…；深路径（/r/lvbu）下相对路径会解析错，统一补成根目录。
function fixAssets(o, seen = new Set()) {
  if (!o || typeof o !== 'object' || seen.has(o)) return;
  seen.add(o);
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === 'string') { if (v.startsWith('assets/')) o[k] = '/' + v; }
    else if (v && typeof v === 'object') fixAssets(v, seen);
  }
}

let bootPending = false;
async function boot() {
  if (bootPending || CARDS) return;
  bootPending = true;
  // 旧哈希链接（#/r/xxx）换成新地址，分享出去的旧链接继续可用
  if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1));
  const groups = ['talents', 'equipment', 'effects', 'heroes'];
  let cards;
  try {
    const response = await fetch('/data/cards.json', { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error(`卡池 HTTP ${response.status}`);
    cards = await response.json();
    if (![...groups, 'lords'].every((key) => Array.isArray(cards?.[key]))) throw new Error('卡池格式无效');
  } catch {
    if (!$('#cards-load-error', view)) {
      view.insertAdjacentHTML('afterbegin', '<p class="wrap" id="cards-load-error" role="status">站点交互暂时无法载入。 <button class="link" type="button" data-cards-retry>重试</button></p>');
    }
    return;
  } finally {
    bootPending = false;
  }
  for (const data of [cards, FACTS]) fixAssets(data);
  for (const key of groups) for (const card of cards[key]) BY[card.name] = { ...card, _k: key };
  CARDS = cards;
  // 高清卡图仅用于详情抽屉，不影响开局选择和路线渲染。
  void fetch('/data/art.json', { signal: AbortSignal.timeout(12000) }).then((r) => r.json()).then((art) => {
    if (!art?.card) return;
    fixAssets(art.card);
    ART = art.card;
  }).catch(() => {});
  if (document.fonts?.ready) await Promise.race([document.fonts.ready, new Promise((ok) => setTimeout(ok, 120))]);
  render();
}
void boot();
