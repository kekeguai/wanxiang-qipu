// Build the S2 panel separately from the immutable historical lineup dataset.
import { deriveVariantDiff, lineupKeyOf } from './variant-roster.mjs';

const fail = (test, context) => { if (!test) throw new Error('S2: ' + context); };
const isoDateTime = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s) && Number.isFinite(Date.parse(s));
const keyFormat = (s) => {
  if (typeof s !== 'string' || !/^\d+(\|[1-9]\d*)+$/.test(s)) return false;
  const ids = s.split('|').slice(1);
  return new Set(ids).size === ids.length && lineupKeyOf(ids) === s;
};
const unique = (a) => Array.isArray(a) && new Set(a).size === a.length;
const ratio = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
const rank = (v) => Number.isFinite(v) && v >= 1 && v <= 6;
const positiveInt = (v) => Number.isSafeInteger(v) && v > 0;
const idsToNames = (ids, names) => ids.map((id) => names.get(id));
const insufficientSampleMessage = '该阵容的数据样本过少，请调整时间或最小场次';
const officialFeed = /^https:\/\/game\.gtimg\.cn\/images\/amside\/ide_timer\/(?:598252_oslineupbyrecommend|600264_oslineupbyhot)_pro_[1-9]\d*\.js$/;

// 官方天赋数据提供特殊变阵卡的确切 ID：红豆之托关联王维，始祖熊灵天赋关联始祖熊灵。
// cards.json 的相关卡只留名字，不能凭同名接受任意 ID。
const officialTalentVariants = new Map([
  ['1381', { name: '王维', talentId: '636224' }],
  ['31191', { name: '始祖熊灵', talentId: '636507' }],
]);

// 只列出已从实际 S2 详情请求确认过的版本，不从版本号格式推断赛季。
const verifiedS2Versions = new Set(['v261210', 'v261217']);

export function buildS2Comps(snapshot, cards) {
  const m = snapshot?.meta;
  fail(m?.season === 'S2' && m.source === 'datawxq.com' && m.statsScope === 'allPlayers' && m.gameType === '2' && m.windowDays === 7 && m.groupingMode === 'rosterSimilarity', '缺少已核对的 S2 详情口径');
  fail(verifiedS2Versions.has(m.version), '未核实的 S2 详情版本：' + (m.version ?? '缺失'));
  fail(/^\d{8}$/.test(m.cardSnapshot) && /^\d{8}$/.test(cards?.meta?.snapshot) && m.cardSnapshot <= cards.meta.snapshot, '官方卡池快照日期不符');
  const { discoveryKeys, matchedKeys } = m;
  fail(unique(discoveryKeys) && discoveryKeys.length > 0 && discoveryKeys.every(keyFormat), '没有完整的候选发现键');
  const discovered = new Set(discoveryKeys);
  fail(unique(matchedKeys) && matchedKeys.length > 0 && matchedKeys.every((k) => discovered.has(k)), '官网交集未按有效阵容键保存');
  if (m.discoveryPageCount !== undefined || m.discoveryMinimumCount !== undefined || m.discoveryTotal !== undefined) {
    const pages = m.discoveryPages;
    fail(positiveInt(m.discoveryPageCount) && positiveInt(m.discoveryMinimumCount) &&
      positiveInt(m.discoveryPageSize) && m.discoveryTotal === discoveryKeys.length &&
      m.discoveryPageCount === Math.ceil(m.discoveryTotal / m.discoveryPageSize) &&
      Array.isArray(pages) && pages.length === m.discoveryPageCount &&
      pages.every((p, i) => p?.page === i + 1 && p.returnedTotal === m.discoveryTotal &&
        positiveInt(p.returnedCount) && isoDateTime(p.observedAt)) &&
      pages.reduce((n, p) => n + p.returnedCount, 0) === m.discoveryTotal, '统计候选分页覆盖不完整或不一致');
  }
  if (m.officialFeedPages !== undefined || m.officialFeedRecords !== undefined) {
    fail(positiveInt(m.officialFeedPages) && positiveInt(m.officialFeedPageSize) &&
      positiveInt(m.officialFeedRecords) && m.officialFeedRecords === m.officialFeedPages * m.officialFeedPageSize,
      '官方阵容分页元数据不完整或不一致');
  }
  // 明确记录详情返回不同阵容的键；不能把未请求的阵容算作无变阵或已忽略。
  const excluded = m.excluded ?? [];
  const excludedKeys = new Set();
  fail(Array.isArray(excluded), '详情排除表无效');
  const matchedSet = new Set(matchedKeys);
  if (m.unmatchedKeys !== undefined) {
    const unmatchedKeys = m.unmatchedKeys;
    const unmatchedSet = new Set(unmatchedKeys);
    fail(unique(unmatchedKeys) && unmatchedKeys.every((k) => discovered.has(k) && !matchedSet.has(k)) &&
      unmatchedSet.size + matchedSet.size === discovered.size, '未匹配候选与官方交集不互斥或不完整');
  }
  for (const x of excluded) {
    const validEvidence = x?.reason === 'response-roster-mismatch'
      ? keyFormat(x.returnedKey) && x.returnedKey !== x.rosterKey && isoDateTime(x.observedAt)
      : x?.reason === 'insufficient-sample'
        ? x.status === 200 && x.code === 42000 && x.message === insufficientSampleMessage && isoDateTime(x.observedAt) &&
          x.query?.version === m.version && x.query.gameType === m.gameType && x.query.time === m.windowDays &&
          x.query.groupingMode === m.groupingMode && positiveInt(x.query.minimumCount) &&
          x.query.minimumCount === m.discoveryMinimumCount && x.query.lineupKey === x.rosterKey
        : false;
    fail(x && typeof x === 'object' && matchedSet.has(x.rosterKey) && !excludedKeys.has(x.rosterKey) && validEvidence, '没有可靠的详情阵容排除证据');
    excludedKeys.add(x.rosterKey);
  }
  fail(Array.isArray(snapshot.rows) && snapshot.rows.length > 0 && snapshot.rows.length + excluded.length === matchedKeys.length, '缺少交集里的阵容详情');

  const heroes = new Map(cards.heroes.map((h) => [String(h.id), h.name]));
  const lords = new Map(cards.lords.map((l) => [String(l.id), l.name]));
  // 只在官方天赋的关联卡中出现的英雄可以作变阵，但不能作主阵容角色。
  const talents = new Map(cards.talents.map((t) => [String(t.id), t]));
  const specials = snapshot.specialVariantHeroes ?? [];
  const variantNames = new Map(heroes), seenSpecials = new Set();
  fail(Array.isArray(specials), '特殊变阵卡表无效');
  for (const card of specials) {
    const { id, name, talentId } = card;
    const proof = officialTalentVariants.get(id);
    fail(proof?.name === name && proof?.talentId === talentId && !seenSpecials.has(id) &&
      typeof name === 'string' && talents.get(talentId)?.rel?.some((c) => c.name === name) &&
      (!heroes.has(id) || heroes.get(id) === name), '特殊变阵卡缺少官方关联卡证据');
    seenSpecials.add(id);
    variantNames.set(id, name);
  }
  const knownIds = (ids, dict) => unique(ids) && ids.every((id) => typeof id === 'string' && dict.has(id));
  const seen = new Set(), codes = new Set();
  const records = snapshot.rows.map((row) => {
    const { query: q, stats: s, official: o, heroIds: ids, observedAt: fetchedAt, variants } = row;
    const key = row.rosterKey;
    const at = (message) => key + ': ' + message;
    fail(matchedSet.has(key) && !excludedKeys.has(key) && !seen.has(key), at('不在官网交集、已被排除或重复'));
    seen.add(key);
    fail(q?.version === m.version && q.gameType === m.gameType && q.time === m.windowDays && q.groupingMode === m.groupingMode && q.lineupKey === key && s?.statisticsScope === m.statsScope && s.groupingMode === m.groupingMode, at('排行、版本、时间窗或口径混用'));
    fail(s.rosterKey === key && s.lineupKey === key, at('详情返回的阵容键不是请求键'));
    fail(isoDateTime(fetchedAt), at('详情没有有效采集时间'));
    fail(knownIds(ids, heroes) && ids.length > 0 && lineupKeyOf(ids) === key, at('主阵容 ID 与官方卡池或键不一致'));
    fail(o?.rosterKey === key && /^[1-9]\d{0,19}$/.test(o.lineupCode) && !codes.has(o.lineupCode) && knownIds(o.lordIds, lords) && o.lordIds.length > 0 && officialFeed.test(o.source), at('缺少同键的官方社区记录'));
    codes.add(o.lineupCode);
    const verified = Date.parse(o.lastModified);
    fail(Number.isFinite(verified) && verified <= Date.parse(fetchedAt) && new Date(verified).toISOString().slice(0, 10).replaceAll('-', '') >= m.cardSnapshot, at('没有新版官网快照的来源时间'));
    fail(positiveInt(s.count) && rank(s.avgPlacement) && ratio(s.appearanceRate) && ratio(s.firstRate) && ratio(s.top3Rate) && s.firstRate <= s.top3Rate, at('统计缺失或无效'));
    fail(Array.isArray(variants) && variants.length === s.variantCount, at('详情变阵不完整'));

    const vv = new Set();
    const vars = variants.map((v) => {
      fail(knownIds(v.heroIds, variantNames) && v.heroIds.length > 0 && !vv.has(v.lineupKey) && lineupKeyOf(v.heroIds) === v.lineupKey, at('变阵的英雄 ID 或键不一致'));
      vv.add(v.lineupKey);
      const diff = deriveVariantDiff(ids, v.heroIds);
      fail(diff.added.length + diff.removed.length > 0, at('变阵没有换人'));
      fail(knownIds(v.addedIds, variantNames) && lineupKeyOf(v.addedIds) === lineupKeyOf(diff.added) && knownIds(v.removedIds, variantNames) && lineupKeyOf(v.removedIds) === lineupKeyOf(diff.removed), at('变阵差异不等于两套阵容的实际换人'));
      fail(positiveInt(v.count) && v.count <= s.count && ratio(v.appearanceRate) && rank(v.avgPlacement), at('变阵的场次或比率无效'));
      return { add: idsToNames(diff.added, variantNames), rem: idsToNames(diff.removed, variantNames), n: v.count, ar: v.appearanceRate, m: v.avgPlacement };
    });
    const names = idsToNames(ids, heroes);
    return { code: o.lineupCode, name: names.slice(0, 3).join(' · '), rosterKey: key, heroes: names, lords: idsToNames(o.lordIds, lords), st: { a: s.appearanceRate, m: s.avgPlacement, f: s.firstRate, t: s.top3Rate, n: s.count }, vars, fetchedAt };
  });
  records.sort((a, b) => b.st.n - a.st.n || a.rosterKey.localeCompare(b.rosterKey, 'en'));
  const dates = records.map((r) => r.fetchedAt).sort();
  return { meta: { season: m.season, version: m.version, source: m.source, statsScope: m.statsScope, windowDays: m.windowDays, discoveryCount: discoveryKeys.length, discoveryScope: m.discoveryScope ?? null, discoveryMinimumCount: m.discoveryMinimumCount ?? null, discoveryPageCount: m.discoveryPageCount ?? null, discoveryTotal: m.discoveryTotal ?? null, officialFeedPages: m.officialFeedPages ?? null, officialFeedRecords: m.officialFeedRecords ?? null, officialMatchCount: matchedKeys.length, excludedCount: excluded.length, matchedCount: records.length, variantsTotal: records.reduce((n, r) => n + r.vars.length, 0), sampledFrom: dates[0], statsFetchedAt: dates.at(-1) }, records };
}
