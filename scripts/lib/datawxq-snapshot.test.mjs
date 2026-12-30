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

function dualModeFixtures() {
  const input = fixtures();
  const { statsLineups, variantsDetail, metaCommanders } = input;
  const grandPrixStats = structuredClone(statsLineups);
  grandPrixStats.capturedAt = '2026-12-30T04:30:38.242Z';
  grandPrixStats.filters = { ...input.metaLineups.filters, game: '万象大赛', version: 'v2.1.1' };
  grandPrixStats.total = grandPrixStats.lineups.length;
  grandPrixStats.lineups[0].variantCount = 1;
  const grandPrixMeta = structuredClone(grandPrixStats);
  grandPrixMeta.capturedAt = '2026-12-30T04:35:30.645Z';
  const grandPrixVariants = structuredClone(variantsDetail);
  grandPrixVariants.capturedAt = '2026-12-30T04:40:42.366Z';
  grandPrixVariants.filters = { ...grandPrixStats.filters };
  grandPrixVariants.lineups[0].count = grandPrixStats.lineups[0].count;
  grandPrixVariants.lineups[0].variants = grandPrixVariants.lineups[0].variants.slice(0, 1);
  grandPrixVariants.lineups[0].variants[0].count = 903;
  grandPrixVariants.lineups[0].variantCount = 1;

  const grandPrixCommanders = structuredClone(metaCommanders);
  grandPrixCommanders.capturedAt = '2026-12-30T04:36:29.680Z';
  grandPrixCommanders.filters = {
    game: '万象大赛', gameType: '2', time: '最近 7 天', timeParam: '7',
    commanderMinimumCount: '不限场次', version: 'v261226',
  };
  grandPrixCommanders.request = { query: { gameType: '2', time: '7', version: 'v261226' } };
  grandPrixCommanders.commanders[0].count += 100;

  input.metaLineups.total = input.metaLineups.lineups.length;
  input.metaLineups.filters.version = 'v2.1.1';
  variantsDetail.filters.version = 'v2.1.1';
  variantsDetail.lineups[0].count = input.metaLineups.lineups[0].count;
  input.statsLineups = structuredClone(input.metaLineups);
  const coverage = { total: 1, requested: 1, loaded: 1, missing: [] };
  Object.assign(variantsDetail, coverage);
  Object.assign(grandPrixVariants, structuredClone(coverage));
  input.grandPrixCapture = {
    metaLineups: grandPrixMeta,
    statsLineups: grandPrixStats,
    variantsDetail: grandPrixVariants,
    metaCommanders: grandPrixCommanders,
  };
  return input;
}

test('builds validated commanders, peak/grandPrix lineups, gear, and official-talent variants without mixing modes', () => {
  const snap = buildDatawxqSnapshot(fixtures());
  assert.equal(snap.meta.version, 'v261217');
  assert.equal(snap.meta.commanders.cardCountAtImport, cards.lords.length);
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

test('unrestricted Peak imports require every unique official lord and retain the import-time pool size', () => {
  const input = fixtures();
  assert.equal(input.metaCommanders.commanders.length, cards.lords.length);
  const unknownLord = structuredClone(input);
  unknownLord.metaCommanders.commanders[1].id = '999';
  assert.throws(() => buildDatawxqSnapshot(unknownLord), /出现未知棋手 ID/);
  const duplicateLord = structuredClone(input);
  duplicateLord.metaCommanders.commanders[1].id = duplicateLord.metaCommanders.commanders[0].id;
  assert.throws(() => buildDatawxqSnapshot(duplicateLord), /存在重复棋手 ID/);

  const incomplete = structuredClone(input);
  incomplete.metaCommanders.commanders.pop();
  assert.throws(
    () => buildDatawxqSnapshot(incomplete),
    new RegExp(`不限场次棋手榜只覆盖 ${cards.lords.length - 1}/${cards.lords.length} 位官方棋手`),
  );

  const filtered = structuredClone(input);
  filtered.metaCommanders.filters.minimumCount = '最小 100 场';
  filtered.metaCommanders.commanders.pop();
  const filteredSnapshot = buildDatawxqSnapshot(filtered);
  assert.equal(filteredSnapshot.commanders.length, cards.lords.length - 1);
  assert.equal(filteredSnapshot.meta.commanders.cardCountAtImport, cards.lords.length);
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

test('imports independent Peak and Grand Prix details even when both modes have the same roster key', () => {
  const input = dualModeFixtures();
  const snapshot = buildDatawxqSnapshot(input);
  assert.equal(snapshot.peak[0].key, snapshot.grandPrix[0].key);
  assert.deepEqual(snapshot.peak[0].vars.map((v) => v.n), [1662, 200]);
  assert.deepEqual(snapshot.grandPrix[0].vars.map((v) => v.n), [903]);
  assert.equal(snapshot.meta.peak.variantsTotal, 2);
  assert.equal(snapshot.meta.grandPrix.variantsTotal, 1);
  assert.equal(snapshot.meta.grandPrix.sampleCount, input.grandPrixCapture.statsLineups.sampleCount);
  assert.equal(snapshot.meta.grandPrix.capturedAt, input.grandPrixCapture.statsLineups.capturedAt);
  assert.equal(snapshot.meta.grandPrix.variantsCapturedAt, input.grandPrixCapture.variantsDetail.capturedAt);
  assert.equal(snapshot.meta.grandPrix.filterVersion, 'v2.1.1');
  assert.equal(snapshot.meta.commanders.mode, '巅峰赛');
  assert.equal(snapshot.meta.grandPrixCommanders.mode, '万象大赛');
  assert.equal(snapshot.meta.grandPrixCommanders.version, 'v261226');
  assert.equal(snapshot.meta.commanders.cardCountAtImport, cards.lords.length);
  assert.equal(snapshot.meta.grandPrixCommanders.cardCountAtImport, undefined);
  assert.equal(snapshot.meta.grandPrixCommanders.minimumCount, null);
  assert.equal(snapshot.grandPrixCommanders[1].count, snapshot.commanders[1].count + 100);
});

test('dual-mode import rejects missing, mixed, partial and inconsistent lineup files', () => {
  const cases = [
    [(input) => { input.grandPrixCapture.metaLineups = undefined; }, /meta_lineups-万象大赛.json 未包含完整阵容分页/],
    [(input) => { input.grandPrixCapture.statsLineups = undefined; }, /stats_lineups-万象大赛.json 未包含完整阵容分页/],
    [(input) => { input.grandPrixCapture.statsLineups = input.statsLineups; }, /stats_lineups-万象大赛.json 应为万象大赛/],
    [(input) => { input.statsLineups = input.grandPrixCapture.statsLineups; }, /stats_lineups.json 应为巅峰赛/],
    [(input) => { input.grandPrixCapture.statsLineups.total += 1; }, /未包含完整阵容分页/],
    [(input) => { delete input.grandPrixCapture.statsLineups.sampleCount; }, /缺少有效样本数/],
    [(input) => { input.grandPrixCapture.metaLineups.sampleCount += 1; }, /不是同一份完整快照/],
    [(input) => { input.grandPrixCapture.metaLineups.lineups[0].avgPlacement += 0.1; }, /不是同一份完整快照/],
    [(input) => { input.grandPrixCapture.metaLineups.filters.version = 'v9.9.9'; }, /阵容文件版本筛选不一致/],
    [(input) => { input.grandPrixCapture.metaLineups.rawResponses = [{ data: { statisticsScope: 'topPlayers' } }]; }, /统计范围应为全服/],
    [(input) => { input.metaLineups.rawResponses[0].data.statisticsScope = 'topPlayers'; }, /统计范围应为全服/],
    [(input) => { input.previousSnapshot = {}; }, /不能同时使用/],
  ];
  for (const [breakInput, error] of cases) {
    const input = dualModeFixtures();
    breakInput(input);
    assert.throws(() => buildDatawxqSnapshot(input), error);
  }
});

test('dual-mode import rejects missing, swapped, mismatched and truncated variant details', () => {
  const cases = [
    [(input) => { delete input.variantsDetail; }, /巅峰赛 缺少变阵详情文件/],
    [(input) => { delete input.grandPrixCapture.variantsDetail; }, /万象大赛 缺少变阵详情文件/],
    [(input) => { input.grandPrixCapture.variantsDetail = input.variantsDetail; }, /万象大赛 变阵详情模式/],
    [(input) => { input.variantsDetail = input.grandPrixCapture.variantsDetail; }, /巅峰赛 变阵详情模式/],
    [(input) => { input.grandPrixCapture.variantsDetail.filters.time = '最近 3 天'; }, /变阵详情模式、时间窗或最低场次/],
    [(input) => { input.grandPrixCapture.variantsDetail.filters.minimumCount = '最小 10 场'; }, /变阵详情模式、时间窗或最低场次/],
    [(input) => { input.grandPrixCapture.variantsDetail.filters.version = 'v9.9.9'; }, /变阵与阵容榜版本筛选不一致/],
    [(input) => { input.variantsDetail.filters.version = 'v9.9.9'; }, /巅峰赛变阵与阵容榜版本筛选不一致/],
    [(input) => { input.grandPrixCapture.variantsDetail.missing.push(baseKey); }, /变阵详情未覆盖全部请求/],
    [(input) => { input.grandPrixCapture.variantsDetail.lineups = []; }, /变阵详情未覆盖全部请求/],
    [(input) => { input.grandPrixCapture.variantsDetail.lineups[0].lineupKey = 'unknown'; }, /变阵详情含阵容榜未收录的阵容/],
    [(input) => { input.grandPrixCapture.variantsDetail.lineups[0].count += 1; }, /万象大赛 变阵详情 .* 父阵容场次与阵容榜不一致/],
    [(input) => { input.variantsDetail.lineups[0].count -= 1; }, /巅峰赛 变阵详情 .* 父阵容场次与阵容榜不一致/],
    [(input) => { input.grandPrixCapture.variantsDetail.lineups[0].variants = []; }, /变阵详情 .* 条数与声明不符/],
  ];
  for (const [breakInput, error] of cases) {
    const input = dualModeFixtures();
    breakInput(input);
    assert.throws(() => buildDatawxqSnapshot(input), error);
  }
});

test('requires a valid Grand Prix commander export in dual-mode import', () => {
  const input = dualModeFixtures();
  const cases = [
    [(cmd) => { cmd.filters.game = '巅峰赛'; }, /棋手榜模式应为万象大赛/],
    [(cmd) => { cmd.filters.gameType = '170'; }, /棋手榜筛选 gameType 应为 2/],
    [(cmd) => { cmd.filters.timeParam = '3'; }, /棋手榜筛选时间窗不一致/],
    [(cmd) => { cmd.request.query.gameType = '170'; }, /棋手榜请求 gameType 应为 2/],
    [(cmd) => { cmd.request.query.time = '3'; }, /棋手榜请求时间窗与页面筛选不一致/],
    [(cmd) => { cmd.request.query.version = 'v261217'; }, /棋手榜请求版本与页面筛选不一致/],
    [(cmd) => { cmd.commanders.pop(); }, /棋手榜未覆盖当前棋手卡池/],
  ];
  for (const [breakInput, error] of cases) {
    const bad = dualModeFixtures();
    breakInput(bad.grandPrixCapture.metaCommanders);
    assert.throws(() => buildDatawxqSnapshot(bad), error);
  }

  delete input.grandPrixCapture.metaCommanders;
  assert.throws(() => buildDatawxqSnapshot(input), /缺少有效的 meta_commanders-万象大赛/);
});

test('preserves the prior Grand Prix commander snapshot after the card pool adds a lord', () => {
  const input = dualModeFixtures();
  const previousSnapshot = buildDatawxqSnapshot(input);
  delete input.grandPrixCapture;
  input.cards = { ...input.cards, lords: [...input.cards.lords, { id: 45, name: '新棋手' }] };
  input.metaCommanders.commanders.push({ id: '45', name: '新棋手', count: 300, avgPlacement: 3.5, firstRate: 0.1, top3Rate: 0.5 });
  const preserved = buildDatawxqSnapshot({ ...input, previousSnapshot });
  assert.equal(preserved.commanders.length, 3);
  assert.deepEqual(preserved.meta.grandPrixCommanders, previousSnapshot.meta.grandPrixCommanders);
  assert.deepEqual(preserved.grandPrixCommanders, previousSnapshot.grandPrixCommanders);
  assert.throws(() => buildDatawxqSnapshot({
    ...input,
    previousSnapshot: { ...previousSnapshot, grandPrixCommanders: undefined },
  }), /沿用的万象大赛棋手榜数量无效/);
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
