import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDatawxqSnapshot } from './datawxq-snapshot.mjs';

const cards = {
  meta: { snapshot: '20261224' },
  heroes: [
    { id: 1061, name: '小乔' },
    { id: 1231, name: '吕布' },
    { id: 1271, name: '甄姬' },
    { id: 1281, name: '曹操' },
    { id: 1411, name: '貂蝉' },
    { id: 1841, name: '蔡文姬' },
    { id: 1901, name: '诸葛亮' },
  ],
  lords: [
    { id: 33, name: '白歌' },
    { id: 43, name: '嬴律' },
  ],
  equipment: [
    { id: 641016, name: '贤者的庇护' },
    { id: 643402, name: '法源之杯' },
    { id: 643802, name: '贤者之书' },
  ],
  talents: [
    { id: 636507, name: '始祖熊灵', rel: [{ name: '始祖熊灵', text: '召唤' }] },
  ],
};

const baseHeroes = cards.heroes.slice(0, 6).map((h) => ({ id: String(h.id), name: h.name }));
const baseKey = '6|1061|1231|1271|1281|1411|1841';

const fixtures = () => ({
  cards,
  shapeMeta: { 'rankings/commanders?time=7&version=v261217&gameType=170': {} },
  metaCommanders: {
    capturedAt: '2026-12-24T12:37:08.840Z',
    filters: { game: '巅峰赛', time: '最近 7 天' },
    commanders: [
      { id: '33', name: '白歌', count: 18731, avgPlacement: 3.452, firstRate: 0.293, top3Rate: 0.491 },
      { id: '43', name: '嬴律', count: 57248, avgPlacement: 3.3226, firstRate: 0.1605, top3Rate: 0.5606 },
    ],
  },
  metaLineups: {
    capturedAt: '2026-12-24T12:36:57.713Z',
    filters: { game: '巅峰赛', time: '最近 7 天', minimumCount: '最小 50 场', sort: '登场率' },
    total: 26,
    sampleCount: 252426,
    rawResponses: [{ data: { statisticsScope: 'allPlayers' } }],
    lineups: [
      {
        lineupKey: baseKey,
        count: 13496,
        variantCount: 2,
        appearanceRate: 0.3213,
        firstRate: 0.2222,
        top3Rate: 0.387,
        avgPlacement: 3.836,
        heroes: baseHeroes,
        commanders: [
          { id: '43', name: '嬴律', count: 334 },
          { id: '33', name: '白歌', count: 7989 },
        ],
        recommendedUnits: [
          {
            heroId: '1411',
            recommendationType: 'three_item',
            itemIds: ['641016', '643402', '643802', '42101'],
            threeItemRate: 0.7963,
            awakenedRate: 0.9278,
            avgLevel: 313.5,
          },
        ],
      },
    ],
  },
  statsLineups: {
    capturedAt: '2026-12-24T12:32:31.897Z',
    filters: { game: '万象大赛', time: '最近 3 天', minimumCount: '最小 100 场', sortBy: '登场率' },
    total: 36,
    sampleCount: 153528,
    lineups: [
      {
        lineupKey: baseKey,
        count: 4200,
        variantCount: 5,
        appearanceRate: 0.15,
        firstRate: 0.18,
        top3Rate: 0.45,
        avgPlacement: 3.6,
        heroes: baseHeroes,
        commanders: [{ id: '33', name: '白歌', count: 2500 }],
        recommendedUnits: [],
      },
    ],
  },
  variantsDetail: {
    capturedAt: '2026-12-24T12:35:05.672Z',
    filters: { game: '巅峰赛', time: '最近 7 天', minimumCount: '最小 50 场' },
    lineups: [
      {
        lineupKey: baseKey,
        count: 13515,
        heroes: baseHeroes,
        variants: [
          {
            lineupKey: '6|1061|1271|1281|1411|1841|1901',
            count: 1662,
            appearanceRate: 0.123,
            avgPlacement: 4.4555,
            heroes: [...baseHeroes.filter((h) => h.id !== '1231'), { id: '1901', name: '诸葛亮' }],
            addedHeroes: [{ id: '1901' }],
            removedHeroes: [{ id: '1231' }],
          },
          {
            lineupKey: '6|1061|1271|1281|1411|1841|31191',
            count: 200,
            appearanceRate: 0.015,
            avgPlacement: 3.1,
            heroes: [...baseHeroes.filter((h) => h.id !== '1231'), { id: '31191', name: '始祖熊灵' }],
            addedHeroes: [{ id: '31191' }],
            removedHeroes: [{ id: '1231' }],
          },
        ],
      },
    ],
  },
});

test('builds validated commanders, peak/grandPrix lineups, gear, and official-talent variants without mixing modes', () => {
  const snap = buildDatawxqSnapshot(fixtures());
  assert.equal(snap.meta.version, 'v261217');
  assert.deepEqual(snap.commanders.map((c) => c.name), ['嬴律', '白歌']);
  assert.equal(snap.peak.length, 1);
  assert.equal(snap.grandPrix.length, 1);
  // Peak inherits matching peak variants; grandPrix keeps vars=null (never borrows peak variants).
  assert.equal(snap.peak[0].vars.length, 2);
  assert.deepEqual(snap.peak[0].vars[1].add, ['始祖熊灵']);
  assert.equal(snap.grandPrix[0].vars, null);
  // Unmapped internal item ID 42101 is omitted cleanly; mapped items remain intact.
  assert.deepEqual(snap.peak[0].gear[0].items, ['贤者的庇护', '法源之杯', '贤者之书']);
  assert.deepEqual(snap.peak[0].commanders.map((c) => c.name), ['白歌', '嬴律']);
});

test('refreshes peak data while preserving an unchanged prior Grand Prix snapshot when both inputs are peak', () => {
  const previousSnapshot = buildDatawxqSnapshot(fixtures());
  const next = fixtures();
  next.metaCommanders.capturedAt = '2026-12-29T10:27:49.158Z';
  next.metaCommanders.filters.minimumCount = '最小 50 场';
  next.metaCommanders.filters.commanderMinimumCount = '不限场次';
  next.metaCommanders.commanders[0].count = 19000;
  next.metaLineups.capturedAt = '2026-12-29T10:27:14.615Z';
  next.metaLineups.total = next.metaLineups.lineups.length;
  next.metaLineups.sampleCount = 263190;
  next.metaLineups.lineups[0].count = 14000;
  next.metaLineups.lineups[0].avgPlacement = 3.7;
  next.statsLineups = structuredClone(next.metaLineups);
  next.statsLineups.capturedAt = '2026-12-29T10:07:49.491Z';
  next.statsLineups.filters = { ...next.statsLineups.filters, sort: undefined, sortBy: '登场率' };

  const refreshed = buildDatawxqSnapshot({
    ...next,
    previousSnapshot,
    version: 'v261226',
  });

  assert.equal(refreshed.meta.version, 'v261226');
  assert.equal(refreshed.meta.commanders.snapshotDate, '2026-12-29');
  assert.equal(refreshed.meta.commanders.minimumCount, null);
  assert.equal(refreshed.commanders[0].count, 57248);
  assert.equal(refreshed.commanders[1].count, 19000);
  assert.equal(refreshed.meta.peak.snapshotDate, '2026-12-29');
  assert.equal(refreshed.meta.peak.sampleCount, 263190);
  assert.equal(refreshed.peak[0].count, 14000);
  assert.equal(refreshed.peak[0].avg, 3.7);
  assert.deepEqual(refreshed.meta.grandPrix, previousSnapshot.meta.grandPrix);
  assert.deepEqual(refreshed.grandPrix, previousSnapshot.grandPrix);
});

test('preserve mode rejects a mismatched peak duplicate or invalid prior Grand Prix snapshot', () => {
  const previousSnapshot = buildDatawxqSnapshot(fixtures());
  const mismatched = fixtures();
  mismatched.metaLineups.total = mismatched.statsLineups.total = 1;
  mismatched.statsLineups.filters.game = '巅峰赛';
  assert.throws(
    () => buildDatawxqSnapshot({ ...mismatched, previousSnapshot }),
    /不是同一份完整巅峰赛快照/,
  );

  const invalidPrevious = {
    ...previousSnapshot,
    meta: {
      ...previousSnapshot.meta,
      grandPrix: { ...previousSnapshot.meta.grandPrix, mode: '巅峰赛' },
    },
  };
  const duplicatePeak = fixtures();
  duplicatePeak.metaLineups.total = duplicatePeak.metaLineups.lineups.length;
  duplicatePeak.statsLineups = structuredClone(duplicatePeak.metaLineups);
  assert.throws(
    () => buildDatawxqSnapshot({ ...duplicatePeak, previousSnapshot: invalidPrevious }),
    /缺少有效的万象大赛元数据/,
  );
});

test('preserve mode requires peak commanders and complete peak snapshots with totals and samples', () => {
  const previousSnapshot = buildDatawxqSnapshot(fixtures());
  const next = fixtures();
  next.metaLineups.total = 2;
  next.statsLineups = structuredClone(next.metaLineups);
  assert.throws(() => buildDatawxqSnapshot({ ...next, previousSnapshot }), /未包含完整阵容分页/);

  for (const input of [next.metaLineups, next.statsLineups]) {
    input.total = input.lineups.length;
    delete input.sampleCount;
  }
  assert.throws(() => buildDatawxqSnapshot({ ...next, previousSnapshot }), /缺少有效样本数/);

  next.metaLineups.sampleCount = next.statsLineups.sampleCount = 263190;
  next.metaCommanders.filters.game = '万象大赛';
  assert.throws(() => buildDatawxqSnapshot({ ...next, previousSnapshot }), /meta_commanders.json 应为巅峰赛/);
});

test('rejects unknown heroes, mismatched lineup keys, invalid rates, and mismatched variant diffs', () => {
  const badHero = fixtures();
  badHero.metaLineups.lineups[0].heroes = [...baseHeroes.slice(0, 5), { id: '999999', name: '假英雄' }];
  assert.throws(() => buildDatawxqSnapshot(badHero), /非现役英雄/);

  const badRate = fixtures();
  badRate.metaCommanders.commanders[0].firstRate = 0.8;
  badRate.metaCommanders.commanders[0].top3Rate = 0.5;
  assert.throws(() => buildDatawxqSnapshot(badRate), /胜率字段无效/);

  const badDiff = fixtures();
  badDiff.variantsDetail.lineups[0].variants[0].removedHeroes = [{ id: '1061' }];
  assert.throws(() => buildDatawxqSnapshot(badDiff), /换人差异/);

  const swappedMode = fixtures();
  swappedMode.statsLineups.filters.game = '巅峰赛';
  assert.throws(() => buildDatawxqSnapshot(swappedMode), /应为万象大赛/);
});
