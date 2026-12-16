import assert from 'node:assert/strict';
import test from 'node:test';
import { buildS2Comps } from './s2-comps.mjs';

const key = '2|10|20';
const variantKey = '2|10|1381';
const cards = {
  meta: { snapshot: '20261210' },
  heroes: [{ id: 10, name: '甲' }, { id: 20, name: '乙' }, { id: 30, name: '丙' }],
  lords: [{ id: 21, name: '镜' }],
  talents: [{ id: 636224, rel: [{ name: '王维' }] }, { id: 636507, rel: [{ name: '始祖熊灵' }] }],
};
function fixture() {
  return {
    meta: { season: 'S2', source: 'datawxq.com', version: 'v261210', statsScope: 'allPlayers', gameType: '2', windowDays: 7, groupingMode: 'rosterSimilarity', cardSnapshot: '20261210', discoveryKeys: [key, '2|10|30'], matchedKeys: [key] },
    specialVariantHeroes: [{ id: '1381', name: '王维', talentId: '636224' }],
    rows: [{
      rosterKey: key, observedAt: '2026-12-10T07:34:00.000Z', heroIds: ['10', '20'],
      query: { version: 'v261210', gameType: '2', time: 7, groupingMode: 'rosterSimilarity', lineupKey: key },
      official: { rosterKey: key, lineupCode: '12345', lordIds: ['21'], source: 'https://game.gtimg.cn/images/amside/ide_timer/598252_oslineupbyrecommend_pro_1.js', lastModified: 'Thu, 10 Dec 2026 07:31:01 GMT' },
      stats: { lineupKey: key, rosterKey: key, statisticsScope: 'allPlayers', groupingMode: 'rosterSimilarity', count: 60, avgPlacement: 2.2, appearanceRate: .09, firstRate: .2, top3Rate: .63, variantCount: 1 },
      variants: [{ lineupKey: variantKey, heroIds: ['10', '1381'], addedIds: ['1381'], removedIds: ['20'], count: 12, appearanceRate: .2, avgPlacement: 2.1 }],
    }],
  };
}

test('preserves scores, the short official code, and verified talent-only changes', () => {
  const input = fixture(), before = structuredClone(input);
  const site = buildS2Comps(input, cards);
  assert.equal(site.meta.discoveryCount, 2);
  assert.equal(site.meta.matchedCount, 1);
  assert.equal(site.meta.variantsTotal, 1);
  assert.deepEqual(site.records[0].st, { a: .09, m: 2.2, f: .2, t: .63, n: 60 });
  assert.equal(site.records[0].code, '12345');
  assert.deepEqual(site.records[0].vars, [{ add: ['王维'], rem: ['乙'], n: 12, ar: .2, m: 2.1 }]);
  assert.deepEqual(input, before);
});

test('rejects a detail response whose representative differs from the requested roster', () => {
  for (const field of ['rosterKey', 'lineupKey']) {
    const data = fixture();
    data.rows[0].stats[field] = '2|10|30';
    assert.throws(() => buildS2Comps(data, cards), /详情返回的阵容键不是请求键/);
  }
  const data = fixture();
  data.rows[0].heroIds[1] = '30';
  assert.throws(() => buildS2Comps(data, cards), /主阵容 ID/);
});

test('rejects mixed season, scope and time window', () => {
  for (const [target, field, value] of [['query', 'version', 'v261119'], ['stats', 'statisticsScope', 'topPlayers'], ['stats', 'groupingMode', 'other'], ['query', 'time', 14]]) {
    const data = fixture();
    data.rows[0][target][field] = value;
    assert.throws(() => buildS2Comps(data, cards), /口径混用/);
  }
});

test('rejects an entire batch with an unverified S2 version', () => {
  for (const version of ['v261119', 'v261211']) {
    const data = fixture();
    data.meta.version = version;
    for (const row of data.rows) row.query.version = version;
    assert.throws(() => buildS2Comps(data, cards), /未核实的 S2 详情版本/);
  }
});

test('accepts an official talent proof for the new special variant card', () => {
  const data = fixture();
  data.specialVariantHeroes = [{ id: '31191', name: '始祖熊灵', talentId: '636507' }];
  data.rows[0].variants[0] = { lineupKey: '2|10|31191', heroIds: ['10', '31191'], addedIds: ['31191'], removedIds: ['20'], count: 12, appearanceRate: .2, avgPlacement: 2.1 };
  const site = buildS2Comps(data, { ...cards, heroes: [{ id: 10, name: '甲' }, { id: 20, name: '乙' }, { id: 30, name: '丙' }] });
  assert.deepEqual(site.records[0].vars, [{ add: ['始祖熊灵'], rem: ['乙'], n: 12, ar: .2, m: 2.1 }]);
});

test('requires talent proof for variant-only IDs and never allows them in a base roster', () => {
  const noProof = fixture();
  noProof.specialVariantHeroes = [];
  assert.throws(() => buildS2Comps(noProof, cards), /变阵的英雄 ID/);
  const wrongId = fixture();
  wrongId.specialVariantHeroes[0].id = '999999';
  assert.throws(() => buildS2Comps(wrongId, cards), /特殊变阵卡缺少官方关联卡证据/);
  const base = fixture(), row = base.rows[0];
  base.meta.discoveryKeys[0] = base.meta.matchedKeys[0] = row.rosterKey = row.query.lineupKey = row.official.rosterKey = row.stats.rosterKey = row.stats.lineupKey = variantKey;
  row.heroIds = ['10', '1381'];
  assert.throws(() => buildS2Comps(base, cards), /主阵容 ID/);
});

test('rejects contradictory variants and incomplete matched coverage', () => {
  const noSwap = fixture();
  noSwap.rows[0].variants[0].removedIds = [];
  assert.throws(() => buildS2Comps(noSwap, cards), /变阵差异/);
  const truncated = fixture();
  truncated.rows[0].variants = [];
  assert.throws(() => buildS2Comps(truncated, cards), /变阵不完整/);
  const missing = fixture();
  missing.meta.matchedKeys.push('2|10|30');
  assert.throws(() => buildS2Comps(missing, cards), /缺少交集/);
});

test('excludes a documented roster mismatch, but not an unverified missing sample', () => {
  const d = fixture();
  d.meta.matchedKeys.push('2|10|30');
  d.meta.excluded = [{ rosterKey: '2|10|30', returnedKey: '3|10|20|30', reason: 'response-roster-mismatch', observedAt: '2026-12-10T07:35:00.000Z' }];
  const current = buildS2Comps(d, cards);
  assert.equal(current.meta.officialMatchCount, 2);
  assert.equal(current.meta.excludedCount, 1);
  assert.equal(current.meta.matchedCount, 1);
  d.meta.excluded[0].returnedKey = '2|10|30';
  assert.throws(() => buildS2Comps(d, cards), /没有可靠的详情阵容排除证据/);
});

test('preserves and validates multi-page discovery and official-feed scope', () => {
  const d = fixture();
  Object.assign(d.meta, {
    discoveryMinimumCount: 10, discoveryPageCount: 1, discoveryPageSize: 12, discoveryTotal: 2,
    discoveryPages: [{ page: 1, observedAt: '2026-12-10T07:30:00.000Z', returnedTotal: 2, returnedCount: 2 }],
    officialFeedPages: 25, officialFeedPageSize: 20, officialFeedRecords: 500,
  });
  const current = buildS2Comps(d, cards);
  assert.equal(current.meta.discoveryMinimumCount, 10);
  assert.equal(current.meta.discoveryScope, null);
  assert.equal(current.meta.discoveryPageCount, 1);
  assert.equal(current.meta.discoveryTotal, 2);
  assert.equal(current.meta.officialFeedPages, 25);
  assert.equal(current.meta.officialFeedRecords, 500);
  d.meta.discoveryTotal = 1;
  assert.throws(() => buildS2Comps(d, cards), /分页覆盖不完整或不一致/);
  d.meta.discoveryTotal = 2;
  d.meta.discoveryPages = [];
  assert.throws(() => buildS2Comps(d, cards), /分页覆盖不完整或不一致/);
});

test('requires unmatched keys to be the exact disjoint remainder', () => {
  const d = fixture();
  d.meta.unmatchedKeys = ['2|10|30'];
  assert.doesNotThrow(() => buildS2Comps(d, cards));
  d.meta.unmatchedKeys = [];
  assert.throws(() => buildS2Comps(d, cards), /未匹配候选与官方交集不互斥或不完整/);
  d.meta.unmatchedKeys = ['2|10|20'];
  assert.throws(() => buildS2Comps(d, cards), /未匹配候选与官方交集不互斥或不完整/);
});
