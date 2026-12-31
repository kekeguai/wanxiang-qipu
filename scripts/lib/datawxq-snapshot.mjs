// 校验并构建 datawxq 实测快照（分模式棋手榜、阵容统计、主核推荐三神装与变阵详情）。
// 所有英雄、棋手、装备 ID 均严格对照 site/dist/data/cards.json 校验；未映射的内部装备 ID 静默跳过，绝不编造名字。
// 特殊变阵英雄 ID（仅在官方天赋关联卡中出现）沿用 s2-comps.mjs 的官方天赋证据表。
import { deriveVariantDiff, lineupKeyOf } from './variant-roster.mjs';

const fail = (ok, message) => {
  if (!ok) throw new Error(`datawxq 快照校验失败：${message}`);
};

const isoDateTime = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().replace(/\.000Z$/, 'Z') === value.replace(/\.000Z$/, 'Z');

const positiveInt = (value) => Number.isSafeInteger(value) && value > 0;
const ratio = (value) => Number.isFinite(value) && value >= 0 && value <= 1;
const placement = (value) => Number.isFinite(value) && value >= 1 && value <= 6;
const round = (value, digits = 4) => Number(value.toFixed(digits));
const patchVersion = (value) => typeof value === 'string' && /^v\d{6}$/.test(value);
const COMMANDER_GAME_TYPE = { 巅峰赛: '170', 万象大赛: '2' };
const DAY_MS = 24 * 60 * 60 * 1000;

// 与 scripts/lib/s2-comps.mjs 共享同一套官方天赋关联卡证据，只允许出现在变阵中，不能出现在主阵容中。
const OFFICIAL_TALENT_VARIANTS = new Map([
  ['1381', { name: '王维', talentId: '636224' }],
  ['31191', { name: '始祖熊灵', talentId: '636507' }],
]);

const TIME_DAYS = {
  '最近 24 小时': 1,
  '最近 2 天': 2,
  '最近 3 天': 3,
  '最近 5 天': 5,
  '最近 7 天': 7,
};

function parseWindowDays(label) {
  const days = TIME_DAYS[String(label || '').trim()];
  fail(positiveInt(days), `无法识别时间范围：${label}`);
  return days;
}

function parseMinimumCount(label) {
  const match = String(label || '').match(/(\d+)/);
  fail(!!match, `无法识别最小场次：${label}`);
  const value = Number(match[1]);
  fail(positiveInt(value), `最小场次无效：${label}`);
  return value;
}

function buildDictionaries(cards) {
  const heroes = new Map((cards.heroes || []).map((h) => [String(h.id), h.name]));
  const lords = new Map((cards.lords || []).map((l) => [String(l.id), l.name]));
  const equipment = new Map((cards.equipment || []).map((e) => [String(e.id), e.name]));
  const talents = new Map((cards.talents || []).map((t) => [String(t.id), t]));
  const variantHeroes = new Map(heroes);
  for (const [id, proof] of OFFICIAL_TALENT_VARIANTS) {
    const talent = talents.get(proof.talentId);
    if (talent?.rel?.some((card) => card.name === proof.name)) {
      variantHeroes.set(id, proof.name);
    }
  }
  return { heroes, lords, equipment, variantHeroes };
}

function resolveVersion(shapeMeta, explicitVersion, ...commanders) {
  fail(explicitVersion == null || patchVersion(explicitVersion), `版本号格式无效：${explicitVersion}`);
  const versions = new Set(commanders.map((result) => result.meta.version).filter(Boolean));
  fail(versions.size <= 1, '巅峰赛与万象大赛棋手榜版本不一致');
  const [capturedVersion] = versions;
  fail(!explicitVersion || !capturedVersion || explicitVersion === capturedVersion, '指定版本与棋手榜导出版本不一致');
  if (capturedVersion || explicitVersion) return capturedVersion || explicitVersion;
  // 兼容初次导入的旧格式。新采集批次使用各自棋手榜的版本证明。
  if (shapeMeta && typeof shapeMeta === 'object') {
    for (const key of Object.keys(shapeMeta)) {
      const match = key.match(/[?&]version=(v\d{6})\b/);
      if (match) return match[1];
    }
  }
  return null;
}

function commanderVersion(payload, mode, windowDays) {
  const { gameType, timeParam, version: filterVersion } = payload.filters || {};
  const query = payload.request?.query;
  const expectedGameType = COMMANDER_GAME_TYPE[mode];
  if (expectedGameType) {
    fail(gameType == null || String(gameType) === expectedGameType, `${mode}棋手榜筛选 gameType 应为 ${expectedGameType}`);
    fail(timeParam == null || String(timeParam) === String(windowDays), `${mode}棋手榜筛选时间窗不一致`);
    if (query != null) {
      fail(String(query.gameType) === expectedGameType, `${mode}棋手榜请求 gameType 应为 ${expectedGameType}`);
      fail(String(query.time) === String(windowDays), `${mode}棋手榜请求时间窗与页面筛选不一致`);
    }
  }
  const versions = [filterVersion, query?.version].filter((value) => value != null && value !== 'default');
  fail(versions.every(patchVersion), `${mode}棋手榜版本号无效`);
  fail(versions.length < 2 || versions[0] === versions[1], `${mode}棋手榜请求版本与页面筛选不一致`);
  return versions[0];
}

function normalizeCommanders(payload, dict) {
  fail(payload && typeof payload === 'object', '缺少 meta_commanders.json');
  fail(isoDateTime(payload.capturedAt), '棋手榜缺少有效 capturedAt');
  const mode = String(payload.filters?.game || '').trim();
  fail(mode === '巅峰赛' || mode === '万象大赛' || mode === '钻石狂潮', `棋手榜模式无效：${mode}`);
  const windowDays = parseWindowDays(payload.filters?.time);
  const version = commanderVersion(payload, mode, windowDays);
  // The commanders endpoint may omit low-sample lords. Preserve its threshold
  // so downstream validation can distinguish a filtered list from corruption.
  const minimumLabel = payload.filters?.commanderMinimumCount ?? payload.filters?.minimumCount;
  const minimumCount = minimumLabel == null || minimumLabel === '不限场次'
    ? null
    : parseMinimumCount(minimumLabel);
  const rows = payload.commanders;
  fail(Array.isArray(rows) && rows.length > 0, '棋手榜数据为空');

  const seen = new Set();
  const commanders = rows.map((row) => {
    const id = String(row?.id ?? '');
    const officialName = dict.lords.get(id);
    fail(!!officialName, `棋手榜出现未知棋手 ID：${id} (${row?.name || ''})`);
    fail(!seen.has(id), `棋手榜存在重复棋手 ID：${id}`);
    seen.add(id);
    fail(positiveInt(row.count), `棋手 ${officialName} 场次无效：${row.count}`);
    fail(placement(row.avgPlacement), `棋手 ${officialName} 平均名次越界：${row.avgPlacement}`);
    fail(ratio(row.firstRate) && ratio(row.top3Rate) && row.firstRate <= row.top3Rate, `棋手 ${officialName} 胜率字段无效`);
    return {
      id,
      name: officialName,
      count: row.count,
      avg: round(row.avgPlacement, 4),
      first: round(row.firstRate, 4),
      top3: round(row.top3Rate, 4),
    };
  });
  commanders.sort((a, b) => a.avg - b.avg || b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  return {
    meta: {
      mode,
      windowDays,
      minimumCount,
      capturedAt: payload.capturedAt,
      snapshotDate: payload.capturedAt.slice(0, 10),
      count: commanders.length,
      totalGames: commanders.reduce((sum, item) => sum + item.count, 0),
      ...(version && { version }),
    },
    commanders,
  };
}

function normalizeGrandPrixCommanders(payload, dict) {
  fail(payload && typeof payload === 'object', '缺少有效的 meta_commanders-万象大赛.json');
  fail(String(payload.filters?.game || '').trim() === '万象大赛', '万象大赛棋手榜模式应为万象大赛');
  const result = normalizeCommanders(payload, dict);
  fail(result.meta.minimumCount !== null || result.commanders.length === dict.lords.size, '万象大赛不限场次棋手榜未覆盖当前棋手卡池');
  return result;
}

function normalizeGear(recommendedUnits, heroIdSet, dict) {
  if (!Array.isArray(recommendedUnits)) return [];
  const out = [];
  for (const unit of recommendedUnits) {
    if (!unit || unit.recommendationType === 'none') continue;
    const heroId = String(unit.heroId ?? '');
    const hero = dict.heroes.get(heroId);
    if (!hero || !heroIdSet.has(heroId)) continue;
    const items = [];
    for (const rawId of unit.itemIds || []) {
      const name = dict.equipment.get(String(rawId));
      if (name && !items.includes(name)) items.push(name);
    }
    if (!items.length) continue;
    out.push({
      hero,
      items,
      threeItemRate: ratio(unit.threeItemRate) ? round(unit.threeItemRate, 4) : null,
      awakenedRate: ratio(unit.awakenedRate) ? round(unit.awakenedRate, 4) : null,
      avgLevel: Number.isFinite(unit.avgLevel) && unit.avgLevel > 0 ? Math.round(unit.avgLevel) : null,
    });
    if (out.length >= 2) break;
  }
  return out;
}

function normalizeVariants(detailLineup, parentIds, dict) {
  fail(Array.isArray(detailLineup.variants), `${detailLineup.lineupKey} 缺少 variants 数组`);
  fail(positiveInt(detailLineup.count), `${detailLineup.lineupKey} 详情场次无效`);
  const seen = new Set();
  const vars = [];
  for (const variant of detailLineup.variants) {
    const heroIds = (variant.heroes || []).map((h) => String(h?.id ?? ''));
    fail(heroIds.length > 0 && new Set(heroIds).size === heroIds.length, `${detailLineup.lineupKey} 变阵英雄 ID 重复或为空`);
    fail(heroIds.every((id) => dict.variantHeroes.has(id)), `${detailLineup.lineupKey} 变阵出现未收录英雄 ID：${heroIds.find((id) => !dict.variantHeroes.has(id))}`);
    const vKey = lineupKeyOf(heroIds);
    fail(vKey === variant.lineupKey, `${detailLineup.lineupKey} 变阵键不匹配：${variant.lineupKey}`);
    fail(!seen.has(vKey), `${detailLineup.lineupKey} 变阵键重复：${vKey}`);
    seen.add(vKey);

    const diff = deriveVariantDiff(parentIds, heroIds);
    fail(diff.added.length + diff.removed.length > 0, `${detailLineup.lineupKey} 变阵 ${vKey} 无换人`);
    const reportedAdd = (variant.addedHeroes || []).map((h) => String(h?.id ?? ''));
    const reportedRem = (variant.removedHeroes || []).map((h) => String(h?.id ?? ''));
    fail(
      lineupKeyOf(reportedAdd) === lineupKeyOf(diff.added) &&
      lineupKeyOf(reportedRem) === lineupKeyOf(diff.removed),
      `${detailLineup.lineupKey} 变阵 ${vKey} 换人差异与英雄集合不一致`,
    );
    fail(positiveInt(variant.count) && variant.count <= detailLineup.count, `${detailLineup.lineupKey} 变阵 ${vKey} 场次异常`);
    fail(ratio(variant.appearanceRate) && placement(variant.avgPlacement), `${detailLineup.lineupKey} 变阵 ${vKey} 统计值越界`);
    vars.push({
      add: diff.added.map((id) => dict.variantHeroes.get(id)),
      rem: diff.removed.map((id) => dict.variantHeroes.get(id)),
      n: variant.count,
      ar: round(variant.appearanceRate, 4),
      m: round(variant.avgPlacement, 2),
    });
  }
  vars.sort((a, b) => b.n - a.n || a.m - b.m);
  return vars;
}

function requireVariantCoverage(variantsPayload, lineupPayload, mode) {
  const { lineups, total, requested, loaded, missing } = variantsPayload;
  fail(
    Array.isArray(lineups) && positiveInt(requested) && lineups.length === requested &&
    Array.isArray(missing) && missing.length === 0,
    `${mode} 变阵详情未覆盖全部请求的阵容`,
  );
  // loaded 是采集详情时页面加载的阵容数，可以小于榜单总数。
  fail(total === lineupPayload.total && positiveInt(loaded) && loaded >= requested && loaded <= total, `${mode} 变阵详情总数或加载范围与阵容榜不一致`);
  const lineupByKey = new Map(lineupPayload.lineups.map((row) => [row?.lineupKey, row]));
  for (const detail of lineups) {
    const rankRow = lineupByKey.get(detail?.lineupKey);
    fail(rankRow && detail, `${mode} 变阵详情含阵容榜未收录的阵容`);
    fail(detail.count === rankRow.count, `${mode} 变阵详情 ${detail.lineupKey} 父阵容场次与阵容榜不一致`);
    fail(detail.variantCount == null || detail.variantCount === detail.variants?.length, `${mode} 变阵详情 ${detail.lineupKey} 条数与声明不符`);
    fail(rankRow.variantCount == null || rankRow.variantCount === detail.variants?.length, `${mode} 变阵详情 ${detail.lineupKey} 条数与阵容榜不一致`);
  }
}

function captureScopes(payload) {
  const responses = payload?.rawResponses ?? [];
  fail(Array.isArray(responses), '阵容榜原始响应结构无效');
  return responses.map((entry) => entry?.data?.statisticsScope).filter((scope) => scope != null);
}

function normalizeLineupSet(payload, dict, variantsPayload = null, requireVariants = false) {
  fail(payload && typeof payload === 'object', '缺少阵容统计文件');
  fail(isoDateTime(payload.capturedAt), '阵容统计缺少有效 capturedAt');
  const mode = String(payload.filters?.game || '').trim();
  fail(mode === '巅峰赛' || mode === '万象大赛' || mode === '钻石狂潮', `阵容模式无效：${mode}`);
  const windowDays = parseWindowDays(payload.filters?.time);
  const minimumCount = parseMinimumCount(payload.filters?.minimumCount);
  const rows = payload.lineups;
  fail(Array.isArray(rows) && rows.length > 0, `${mode} 阵容列表为空`);

  const scopes = captureScopes(payload);
  fail(scopes.every((scope) => scope === scopes[0]), `${mode} 阵容榜包含不同的统计范围`);
  const statsScope = scopes[0] ?? 'allPlayers';

  const variantByKey = new Map();
  let variantsCapturedAt = null;
  fail(!requireVariants || variantsPayload, `${mode} 缺少变阵详情文件`);
  if (variantsPayload) {
    const vMode = String(variantsPayload.filters?.game || '').trim();
    const vDays = parseWindowDays(variantsPayload.filters?.time);
    const vMin = parseMinimumCount(variantsPayload.filters?.minimumCount);
    const matches = vMode === mode && vDays === windowDays && vMin === minimumCount;
    if (requireVariants) {
      fail(matches, `${mode} 变阵详情模式、时间窗或最低场次与阵容榜不一致`);
      requireVariantCoverage(variantsPayload, payload, mode);
    }
    if (matches) {
      fail(isoDateTime(variantsPayload.capturedAt), '变阵详情缺少有效 capturedAt');
      variantsCapturedAt = variantsPayload.capturedAt;
      for (const detail of variantsPayload.lineups || []) {
        fail(!variantByKey.has(detail.lineupKey), `变阵详情重复 lineupKey：${detail.lineupKey}`);
        variantByKey.set(detail.lineupKey, detail);
      }
    }
  }

  const seen = new Set();
  const lineups = rows.map((row) => {
    const heroIds = (row.heroes || []).map((h) => String(h?.id ?? ''));
    fail(heroIds.length > 0 && new Set(heroIds).size === heroIds.length, `${mode} 阵容英雄 ID 重复或为空`);
    fail(heroIds.every((id) => dict.heroes.has(id)), `${mode} 阵容出现非现役英雄 ID：${heroIds.find((id) => !dict.heroes.has(id))}`);
    const key = lineupKeyOf(heroIds);
    fail(key === row.lineupKey, `${mode} 阵容键与英雄集合不一致：${row.lineupKey}`);
    fail(!seen.has(key), `${mode} 阵容键重复：${key}`);
    seen.add(key);

    fail(positiveInt(row.count), `${key} 场次无效：${row.count}`);
    fail(placement(row.avgPlacement), `${key} 平均名次越界：${row.avgPlacement}`);
    fail(ratio(row.appearanceRate) && ratio(row.firstRate) && ratio(row.top3Rate) && row.firstRate <= row.top3Rate, `${key} 胜率或登场率越界`);

    const commanders = [];
    const seenCmds = new Set();
    for (const cmd of row.commanders || []) {
      const id = String(cmd?.id ?? '');
      const name = dict.lords.get(id);
      fail(!!name, `${key} 出现未知棋手 ID：${id}`);
      if (seenCmds.has(id) || !positiveInt(cmd.count)) continue;
      seenCmds.add(id);
      commanders.push({ name, count: cmd.count });
    }
    commanders.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-Hans-CN'));

    const heroes = heroIds.map((id) => dict.heroes.get(id));
    const gear = normalizeGear(row.recommendedUnits, new Set(heroIds), dict);
    const detail = variantByKey.get(key) || null;
    const vars = detail ? normalizeVariants(detail, heroIds, dict) : null;

    return {
      key,
      name: heroes.slice(0, 3).join(' · '),
      heroes,
      count: row.count,
      avg: round(row.avgPlacement, 2),
      first: round(row.firstRate, 4),
      top3: round(row.top3Rate, 4),
      appear: round(row.appearanceRate, 4),
      variantCount: Number.isInteger(row.variantCount) && row.variantCount >= 0 ? row.variantCount : null,
      commanders: commanders.slice(0, 4),
      gear,
      vars,
    };
  });
  lineups.sort((a, b) => b.count - a.count || a.avg - b.avg || a.key.localeCompare(b.key, 'en'));

  const variantsLineups = lineups.filter((l) => Array.isArray(l.vars));
  return {
    meta: {
      mode,
      windowDays,
      minimumCount,
      statsScope,
      total: positiveInt(payload.total) ? payload.total : lineups.length,
      collectedCount: lineups.length,
      sampleCount: positiveInt(payload.sampleCount) ? payload.sampleCount : null,
      capturedAt: payload.capturedAt,
      snapshotDate: payload.capturedAt.slice(0, 10),
      variantsLineupCount: variantsLineups.length,
      variantsTotal: variantsLineups.reduce((sum, l) => sum + l.vars.length, 0),
      variantsCapturedAt,
    },
    lineups,
  };
}

function requireCompleteLineupCapture(payload, file, mode) {
  fail(
    positiveInt(payload?.total) && Array.isArray(payload.lineups) && payload.lineups.length === payload.total,
    `${file} 未包含完整阵容分页`,
  );
  fail(positiveInt(payload.sampleCount), `${file} 缺少有效样本数`);
  const actualMode = String(payload.filters?.game || '').trim();
  fail(actualMode === mode, `${file} 应为${mode}，实际为 ${actualMode}`);
  fail(captureScopes(payload).every((scope) => scope === 'allPlayers'), `${file} 统计范围应为全服（allPlayers）`);
}

function sameLineupCapture(a, b) {
  const sharedFields = ['mode', 'windowDays', 'minimumCount', 'statsScope', 'total', 'sampleCount'];
  return sharedFields.every((field) => a.meta[field] === b.meta[field]) &&
    JSON.stringify(a.lineups) === JSON.stringify(b.lineups);
}

function lineupFilterVersion(payload) {
  const version = payload?.filters?.version;
  return typeof version === 'string' && (/^v\d+\.\d+\.\d+$/.test(version) || patchVersion(version)) ? version : null;
}

function requireConsistentLineupFilterVersion(mode, metaLineups, statsLineups, variantsDetail) {
  const metaVersion = lineupFilterVersion(metaLineups);
  const statsVersion = lineupFilterVersion(statsLineups);
  fail(metaVersion && statsVersion, `${mode}阵容文件缺少有效的筛选版本`);
  fail(metaVersion === statsVersion, `${mode}阵容文件版本筛选不一致`);
  const variantVersion = lineupFilterVersion(variantsDetail);
  fail(variantVersion, `${mode}变阵详情缺少有效的筛选版本`);
  fail(metaVersion === variantVersion, `${mode}变阵与阵容榜版本筛选不一致`);
  return metaVersion;
}

function requireOverlappingWindows(mode, windowDays, ...dates) {
  const instants = dates.map((value) => Date.parse(value));
  fail(Math.max(...instants) - Math.min(...instants) < windowDays * DAY_MS, `${mode}相关文件的采集时间窗不重合`);
}

function buildCompleteLineups(mode, capture, dict) {
  const { metaLineups, statsLineups, variantsDetail } = capture;
  const peak = mode === '巅峰赛';
  const suffix = peak ? '' : '-万象大赛';
  requireCompleteLineupCapture(metaLineups, `meta_lineups${suffix}.json`, mode);
  requireCompleteLineupCapture(statsLineups, `stats_lineups${suffix}.json`, mode);
  // stats_lineups 有时是同一榜单的精简导出，由匹配的 meta_lineups 补充范围证明。
  fail(captureScopes(metaLineups).length || captureScopes(statsLineups).length, `${mode}阵容文件缺少全服（allPlayers）统计范围证明`);
  fail(variantsDetail, `${mode} 缺少变阵详情文件`);
  fail(captureScopes(variantsDetail).every((scope) => scope === 'allPlayers'), `${mode}变阵详情的统计范围应为全服（allPlayers）`);
  const filterVersion = requireConsistentLineupFilterVersion(mode, metaLineups, statsLineups, variantsDetail);

  const primary = peak ? metaLineups : statsLineups;
  const secondary = peak ? statsLineups : metaLineups;
  const current = normalizeLineupSet(primary, dict, variantsDetail, true);
  const reference = normalizeLineupSet(secondary, dict, variantsDetail);
  const matchError = peak ? 'stats_lineups.json 与 meta_lineups.json 不是同一份完整巅峰赛快照' : '万象大赛阵容文件不是同一份完整快照';
  fail(sameLineupCapture(reference, current), matchError);
  requireOverlappingWindows(mode, current.meta.windowDays, primary.capturedAt, secondary.capturedAt, variantsDetail.capturedAt);
  current.meta.filterVersion = filterVersion;
  return current;
}

function requireMatchingCommanderCapture(commanders, lineups) {
  const { mode, windowDays, version, capturedAt } = commanders.meta;
  fail(patchVersion(version), `${mode}棋手榜缺少导出版本`);
  fail(windowDays === lineups.meta.windowDays, `${mode}棋手榜与阵容榜时间窗不一致`);
  requireOverlappingWindows(mode, windowDays, capturedAt, lineups.meta.capturedAt, lineups.meta.variantsCapturedAt);
}

function requireNoDateRegression(previous, current, label, field = 'capturedAt') {
  const prior = previous?.[field];
  if (prior == null) return;
  const next = current?.[field];
  fail(isoDateTime(prior), `现有${label}快照时间无效`);
  fail(isoDateTime(next) && Date.parse(next) >= Date.parse(prior), `${label}快照时间不能回退（现有 ${prior}，本次 ${next ?? '缺失'}）`);
}

function requireNoVersionRegression(previous, current, label) {
  if (!patchVersion(previous) || !patchVersion(current)) return;
  fail(current >= previous, `${label}版本不能回退（现有 ${previous}，本次 ${current}）`);
}

function requireVariantContinuity(previousMeta, previousLineups, { meta, lineups }) {
  const scopeFields = ['mode', 'windowDays', 'minimumCount', 'statsScope'];
  if (!Array.isArray(previousLineups) || !scopeFields.every((field) => previousMeta?.[field] === meta[field])) return;

  const coveredKeys = (rows) => new Set(rows.filter((row) => Array.isArray(row.vars)).map((row) => row.key));
  const priorKeys = coveredKeys(previousLineups);
  if (!priorKeys.size) return;
  const currentKeys = coveredKeys(lineups);
  if (Date.parse(previousMeta.capturedAt) === Date.parse(meta.capturedAt)) {
    const missing = [...priorKeys].filter((key) => !currentKeys.has(key));
    fail(!missing.length, `${meta.mode}同一榜单快照缺少 ${missing.length} 套已收录的变阵详情`);
    return;
  }

  // 相同口径滚动更新时，榜单阵容可以变化，变阵详情覆盖至少保持在榜单容量允许的原有水平。
  const minimumCoverage = Math.min(priorKeys.size, lineups.length);
  fail(currentKeys.size >= minimumCoverage, `${meta.mode}变阵详情覆盖不足（本次 ${currentKeys.size} 套，至少需要 ${minimumCoverage} 套）`);
}

function preserveGrandPrix(snapshot, dict) {
  const heroNames = new Set(dict.heroes.values());
  const lordNames = new Set(dict.lords.values());
  const equipmentNames = new Set(dict.equipment.values());
  const variantHeroNames = new Set(dict.variantHeroes.values());
  const meta = snapshot?.meta?.grandPrix;
  const lineups = snapshot?.grandPrix;
  fail(meta?.mode === '万象大赛', '要沿用的历史快照缺少有效的万象大赛元数据');
  fail(isoDateTime(meta.capturedAt), '要沿用的万象大赛快照缺少有效 capturedAt');
  fail(meta.snapshotDate === meta.capturedAt.slice(0, 10), '要沿用的万象大赛快照日期不匹配');
  fail(positiveInt(meta.windowDays) && positiveInt(meta.minimumCount), '要沿用的万象大赛窗口或场次门槛无效');
  fail(positiveInt(meta.total) && positiveInt(meta.sampleCount), '要沿用的万象大赛总量或样本数无效');
  fail(Array.isArray(lineups) && lineups.length > 0, '要沿用的万象大赛阵容为空');
  fail(meta.collectedCount === lineups.length && meta.total >= lineups.length, '要沿用的万象大赛已采集数量与阵容数不一致');
  for (const row of lineups) {
    fail(typeof row?.key === 'string' && row.key.length > 0, '要沿用的万象大赛阵容键无效');
    const label = `要沿用的万象大赛阵容 ${row.key}`;
    fail(
      Array.isArray(row.heroes) && row.heroes.length > 0 && row.heroes.every((hero) => heroNames.has(hero)),
      `${label} 英雄列表无效`,
    );
    fail(
      positiveInt(row.count) && placement(row.avg) &&
      ratio(row.first) && ratio(row.top3) && row.first <= row.top3 && ratio(row.appear),
      `${label} 统计无效`,
    );
    fail(Array.isArray(row.commanders) && row.commanders.every((commander) => (
      commander && lordNames.has(commander.name) && positiveInt(commander.count)
    )), `${label} 棋手列表无效`);
    fail(Array.isArray(row.gear) && row.gear.every((gear) => (
      gear && row.heroes.includes(gear.hero) && Array.isArray(gear.items) && gear.items.length > 0 &&
      gear.items.every((item) => equipmentNames.has(item))
    )), `${label} 推荐装备无效`);
    if (row.vars === null) continue;
    fail(Array.isArray(row.vars) && row.vars.every((variant) => (
      variant && Array.isArray(variant.add) && Array.isArray(variant.rem) &&
      variant.add.length + variant.rem.length > 0 &&
      [...variant.add, ...variant.rem].every((hero) => variantHeroNames.has(hero)) &&
      positiveInt(variant.n) && placement(variant.m)
    )), `${label} 变阵列表无效`);
  }
  return { meta, lineups };
}

function preserveGrandPrixCommanders(snapshot, dict) {
  const meta = snapshot.meta?.grandPrixCommanders;
  const commanders = snapshot.grandPrixCommanders;
  if (meta === undefined && commanders === undefined) return null;
  fail(
    meta?.mode === '万象大赛' && isoDateTime(meta.capturedAt) && meta.snapshotDate === meta.capturedAt.slice(0, 10) &&
    positiveInt(meta.windowDays) && (meta.minimumCount === null || positiveInt(meta.minimumCount)) &&
    (meta.version === undefined || patchVersion(meta.version)),
    '要沿用的万象大赛棋手榜元数据无效',
  );
  fail(Array.isArray(commanders) && commanders.length > 0 && meta.count === commanders.length, '要沿用的万象大赛棋手榜数量无效');
  for (const row of commanders) {
    fail(
      row?.name && dict.lords.get(row.id) === row.name && positiveInt(row.count) && placement(row.avg) &&
      ratio(row.first) && ratio(row.top3) && row.first <= row.top3,
      '要沿用的万象大赛棋手榜记录无效',
    );
  }
  const ids = new Set(commanders.map((row) => row.id));
  fail(ids.size === commanders.length && meta.totalGames === commanders.reduce((sum, row) => sum + row.count, 0), '要沿用的万象大赛棋手榜总场次或 ID 无效');
  return { meta, commanders };
}

export function buildDatawxqSnapshot({
  metaCommanders,
  metaLineups,
  statsLineups,
  previousSnapshot = null,
  retainGrandPrix = previousSnapshot !== null,
  grandPrixCapture = null,
  variantsDetail = null,
  shapeMeta = null,
  cards,
  version = null,
}) {
  fail(cards && Array.isArray(cards.heroes) && Array.isArray(cards.lords) && Array.isArray(cards.equipment), '缺少有效的 cards.json');
  const dict = buildDictionaries(cards);
  const cmd = normalizeCommanders(metaCommanders, dict);
  if (cmd.meta.mode === '巅峰赛' && cmd.meta.minimumCount === null) {
    fail(
      cmd.commanders.length === dict.lords.size,
      `巅峰赛不限场次棋手榜只覆盖 ${cmd.commanders.length}/${dict.lords.size} 位官方棋手，不能记录为全量快照`,
    );
  }
  const includeGrandPrix = grandPrixCapture !== null;
  fail(!(includeGrandPrix && retainGrandPrix), '更新万象大赛与沿用历史万象大赛不能同时使用');
  fail(!retainGrandPrix || previousSnapshot, '沿用万象大赛需要现有快照');
  fail(!previousSnapshot || retainGrandPrix || includeGrandPrix, '更新现有快照需明确选择更新或沿用万象大赛');
  let peak;
  if (retainGrandPrix || includeGrandPrix) {
    fail(cmd.meta.mode === '巅峰赛', `meta_commanders.json 应为巅峰赛，实际为 ${cmd.meta.mode}`);
    peak = buildCompleteLineups('巅峰赛', { metaLineups, statsLineups, variantsDetail }, dict);
    requireMatchingCommanderCapture(cmd, peak);
  } else {
    peak = normalizeLineupSet(metaLineups, dict, variantsDetail);
    fail(peak.meta.mode === '巅峰赛', `meta_lineups.json 应为巅峰赛，实际为 ${peak.meta.mode}`);
  }

  let grandPrix;
  let grandPrixCommanders = null;
  if (includeGrandPrix) {
    grandPrix = buildCompleteLineups('万象大赛', grandPrixCapture, dict);
    grandPrixCommanders = normalizeGrandPrixCommanders(grandPrixCapture.metaCommanders, dict);
    requireMatchingCommanderCapture(grandPrixCommanders, grandPrix);
  } else if (retainGrandPrix) {
    grandPrix = preserveGrandPrix(previousSnapshot, dict);
    grandPrixCommanders = preserveGrandPrixCommanders(previousSnapshot, dict);
  } else {
    const currentGrandPrix = normalizeLineupSet(statsLineups, dict, variantsDetail);
    fail(currentGrandPrix.meta.mode === '万象大赛', `stats_lineups.json 应为万象大赛，实际为 ${currentGrandPrix.meta.mode}`);
    grandPrix = currentGrandPrix;
  }

  const capturedCommanders = includeGrandPrix ? [cmd, grandPrixCommanders] : [cmd];
  const resolvedVersion = resolveVersion(shapeMeta, version, ...capturedCommanders);
  const previousMeta = previousSnapshot?.meta;
  requireNoVersionRegression(previousMeta?.commanders?.version, cmd.meta.version, '巅峰赛棋手榜');
  requireNoVersionRegression(previousMeta?.version, resolvedVersion, '实测快照');
  requireNoDateRegression(previousMeta?.commanders, cmd.meta, '巅峰赛棋手榜');
  requireNoDateRegression(previousMeta?.peak, peak.meta, '巅峰赛阵容榜');
  requireNoDateRegression(previousMeta?.peak, peak.meta, '巅峰赛变阵', 'variantsCapturedAt');
  requireVariantContinuity(previousMeta?.peak, previousSnapshot?.peak, peak);
  if (includeGrandPrix) {
    requireNoVersionRegression(previousMeta?.grandPrixCommanders?.version, grandPrixCommanders.meta.version, '万象大赛棋手榜');
    requireNoDateRegression(previousMeta?.grandPrixCommanders, grandPrixCommanders.meta, '万象大赛棋手榜');
    requireNoDateRegression(previousMeta?.grandPrix, grandPrix.meta, '万象大赛阵容榜');
    requireNoDateRegression(previousMeta?.grandPrix, grandPrix.meta, '万象大赛变阵', 'variantsCapturedAt');
    requireVariantContinuity(previousMeta?.grandPrix, previousSnapshot?.grandPrix, grandPrix);
  }

  return {
    meta: {
      version: resolvedVersion,
      cardSnapshot: String(cards.meta?.snapshot || ''),
      commanders: { ...cmd.meta, ...(cmd.meta.mode === '巅峰赛' && { cardCountAtImport: dict.lords.size }) },
      peak: peak.meta,
      grandPrix: grandPrix.meta,
      ...(grandPrixCommanders && { grandPrixCommanders: grandPrixCommanders.meta }),
    },
    commanders: cmd.commanders,
    peak: peak.lineups,
    grandPrix: grandPrix.lineups,
    ...(grandPrixCommanders && { grandPrixCommanders: grandPrixCommanders.commanders }),
  };
}
