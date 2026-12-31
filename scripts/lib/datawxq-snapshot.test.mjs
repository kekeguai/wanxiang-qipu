import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDatawxqSnapshot } from './datawxq-snapshot.mjs';
import { lineupKeyOf } from './variant-roster.mjs';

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
  grandPrixMeta.rawResponses = [{ data: { statisticsScope: 'allPlayers' } }];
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

  Object.assign(input.metaCommanders.filters, { gameType: '170', timeParam: '7', version: 'v261226' });
  input.metaCommanders.request = { query: { gameType: '170', time: '7', version: 'v261226' } };
  input.metaLineups.total = input.metaLineups.lineups.length;
  input.metaLineups.filters.version = 'v2.1.1';
  variantsDetail.filters.version = 'v2.1.1';
  variantsDetail.lineups[0].count = input.metaLineups.lineups[0].count;
  input.statsLineups = structuredClone(input.metaLineups);
  delete input.statsLineups.rawResponses;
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

function peakOnlyFixtures() {
  const input = dualModeFixtures();
  delete input.grandPrixCapture;
  return input;
}

function emptyVariantDetail(row) {
  return { lineupKey: row.lineupKey, count: row.count, variantCount: 0, variants: [] };
}

function peakVariantCoverageFixtures() {
  const input = dualModeFixtures();
  const base = input.metaLineups.lineups[0];
  const alternatives = [0, 1].map((index) => {
    const heroes = [...baseHeroes.filter((_, position) => position !== index), cards.heroes.at(-1)];
    return {
      ...base,
      heroes,
      lineupKey: lineupKeyOf(heroes.map(({ id }) => String(id))),
      count: base.count - index - 1,
      variantCount: 0,
    };
  });
  input.metaLineups.lineups.push(...alternatives);
  input.metaLineups.total = input.metaLineups.lineups.length;
  input.statsLineups = structuredClone(input.metaLineups);
  input.variantsDetail.lineups.push(emptyVariantDetail(alternatives[0]));
  Object.assign(input.variantsDetail, { total: 3, loaded: 3, requested: 2 });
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
  const next = peakOnlyFixtures();
  next.metaCommanders.capturedAt = '2026-12-29T10:27:49.158Z';
  next.metaCommanders.filters.minimumCount = '最小 50 场';
  next.metaCommanders.filters.commanderMinimumCount = '不限场次';
  next.metaCommanders.commanders[0].count = 19000;
  next.metaLineups.capturedAt = '2026-12-29T10:27:14.615Z';
  next.metaLineups.total = next.metaLineups.lineups.length;
  next.metaLineups.sampleCount = 263190;
  next.metaLineups.lineups[0].count = 14000;
  next.metaLineups.lineups[0].avgPlacement = 3.7;
  next.variantsDetail.capturedAt = '2026-12-29T16:51:30.506Z';
  next.variantsDetail.lineups[0].count = 14000;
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
  assert.equal(refreshed.meta.peak.variantsTotal, 2);
  assert.equal(refreshed.meta.peak.filterVersion, 'v2.1.1');
  assert.deepEqual(refreshed.meta.grandPrix, previousSnapshot.meta.grandPrix);
  assert.deepEqual(refreshed.grandPrix, previousSnapshot.grandPrix);
});

test('preserve mode rejects a mismatched peak duplicate or invalid prior Grand Prix snapshot', () => {
  const previousSnapshot = buildDatawxqSnapshot(fixtures());
  const mismatched = peakOnlyFixtures();
  mismatched.statsLineups.lineups[0].avgPlacement += 0.1;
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
  const duplicatePeak = peakOnlyFixtures();
  assert.throws(
    () => buildDatawxqSnapshot({ ...duplicatePeak, previousSnapshot: invalidPrevious }),
    /缺少有效的万象大赛元数据/,
  );
});

test('preserve mode rejects stale captures, unmatched filters, and incomplete Peak variant details', () => {
  const previousSnapshot = buildDatawxqSnapshot(dualModeFixtures());
  const cases = [
    [(input) => { input.metaLineups.capturedAt = '2026-12-23T12:36:57.713Z'; }, /巅峰赛阵容榜快照时间不能回退/],
    [(input) => { input.metaCommanders.capturedAt = '2026-12-23T12:37:08.840Z'; }, /巅峰赛棋手榜快照时间不能回退/],
    [(input) => { input.variantsDetail.capturedAt = '2026-12-23T12:35:05.672Z'; }, /巅峰赛变阵快照时间不能回退/],
    [(input) => { input.statsLineups.filters.version = 'v2.1.2'; }, /巅峰赛阵容文件版本筛选不一致/],
    [(input) => { delete input.variantsDetail; }, /巅峰赛 缺少变阵详情文件/],
    [(input) => { input.variantsDetail.missing.push(baseKey); }, /变阵详情未覆盖全部请求/],
    [(input) => { input.variantsDetail.lineups[0].variants.pop(); }, /条数与阵容榜不一致/],
  ];
  for (const [breakInput, error] of cases) {
    const input = peakOnlyFixtures();
    breakInput(input);
    assert.throws(() => buildDatawxqSnapshot({ ...input, previousSnapshot }), error);
  }
});

test('preserve mode keeps previously verified detail keys when refreshing the same Peak ranking', () => {
  const input = peakVariantCoverageFixtures();
  const previousSnapshot = buildDatawxqSnapshot(input);
  const { variantsDetail, metaLineups } = input;
  const [verified, verifiedEmpty] = variantsDetail.lineups;
  assert.deepEqual(previousSnapshot.peak.find(({ key }) => key === verifiedEmpty.lineupKey).vars, []);

  delete input.grandPrixCapture;
  variantsDetail.capturedAt = '2026-12-24T12:36:05.672Z';
  variantsDetail.lineups = [verified];
  variantsDetail.requested = 1;
  assert.throws(() => buildDatawxqSnapshot({ ...input, previousSnapshot }), /同一榜单快照缺少 1 套已收录的变阵详情/);
  variantsDetail.lineups.push(emptyVariantDetail(metaLineups.lineups.at(-1)));
  variantsDetail.requested = 2;
  assert.throws(() => buildDatawxqSnapshot({ ...input, previousSnapshot }), /同一榜单快照缺少 1 套已收录的变阵详情/);

  variantsDetail.lineups.push(verifiedEmpty);
  variantsDetail.requested = 3;
  assert.equal(buildDatawxqSnapshot({ ...input, previousSnapshot }).meta.peak.variantsLineupCount, 3);
});

test('rolled rankings keep comparable detail coverage within the number of available rosters', () => {
  const input = peakVariantCoverageFixtures();
  const previousSnapshot = buildDatawxqSnapshot(input);
  delete input.grandPrixCapture;
  const { variantsDetail, metaLineups, metaCommanders } = input;
  metaLineups.capturedAt = '2026-12-25T12:36:57.713Z';
  input.statsLineups.capturedAt = metaLineups.capturedAt;
  variantsDetail.capturedAt = '2026-12-25T12:37:05.672Z';
  variantsDetail.lineups.length = variantsDetail.requested = 1;
  assert.throws(() => buildDatawxqSnapshot({ ...input, previousSnapshot }), /变阵详情覆盖不足（本次 1 套，至少需要 2 套）/);

  variantsDetail.lineups.push(emptyVariantDetail(metaLineups.lineups.at(-1)));
  variantsDetail.requested = 2;
  assert.equal(buildDatawxqSnapshot({ ...input, previousSnapshot }).meta.peak.variantsLineupCount, 2);

  variantsDetail.lineups.length = variantsDetail.requested = 1;
  for (const capture of [metaLineups, input.statsLineups, variantsDetail, metaCommanders]) capture.filters.time = '最近 3 天';
  metaCommanders.filters.timeParam = metaCommanders.request.query.time = '3';
  assert.equal(buildDatawxqSnapshot({ ...input, previousSnapshot }).meta.peak.variantsLineupCount, 1);

  for (const capture of [metaLineups, input.statsLineups, variantsDetail, metaCommanders]) capture.filters.time = '最近 7 天';
  metaCommanders.filters.timeParam = metaCommanders.request.query.time = '7';
  for (const capture of [metaLineups, input.statsLineups, variantsDetail]) capture.lineups.length = capture.total = 1;
  variantsDetail.loaded = 1;
  assert.equal(buildDatawxqSnapshot({ ...input, previousSnapshot }).meta.peak.variantsLineupCount, 1);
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
  assert.equal(snapshot.meta.peak.filterVersion, 'v2.1.1');
  assert.equal(snapshot.meta.version, 'v261226');
  assert.equal(snapshot.meta.commanders.mode, '巅峰赛');
  assert.equal(snapshot.meta.commanders.version, 'v261226');
  assert.equal(snapshot.meta.grandPrixCommanders.mode, '万象大赛');
  assert.equal(snapshot.meta.grandPrixCommanders.version, 'v261226');
  assert.equal(snapshot.meta.commanders.cardCountAtImport, cards.lords.length);
  assert.equal(snapshot.meta.grandPrixCommanders.cardCountAtImport, undefined);
  assert.equal(snapshot.meta.grandPrixCommanders.minimumCount, null);
  assert.equal(snapshot.grandPrixCommanders[1].count, snapshot.commanders[1].count + 100);
});

test('strict imports require coherent commander version and window evidence', () => {
  const cases = [
    [(input) => { input.version = 'v261203'; }, /指定版本与棋手榜导出版本不一致/],
    [(input) => {
      input.metaCommanders.filters.version = input.metaCommanders.request.query.version = 'v261224';
    }, /巅峰赛与万象大赛棋手榜版本不一致/],
    [(input) => { input.metaCommanders.request.query.version = 'v261224'; }, /巅峰赛棋手榜请求版本与页面筛选不一致/],
    [(input) => {
      input.metaCommanders.filters.version = input.metaCommanders.request.query.version = 'default';
    }, /巅峰赛棋手榜缺少导出版本/],
    [(input) => {
      input.metaCommanders.filters.time = '最近 3 天';
      input.metaCommanders.filters.timeParam = input.metaCommanders.request.query.time = '3';
    }, /巅峰赛棋手榜与阵容榜时间窗不一致/],
    [(input) => { input.variantsDetail.capturedAt = '2026-12-01T12:35:05.672Z'; }, /巅峰赛相关文件的采集时间窗不重合/],
    [(input) => { input.variantsDetail.capturedAt = '2026-11-31T12:35:05.672Z'; }, /变阵详情缺少有效 capturedAt/],
  ];
  for (const [breakInput, error] of cases) {
    const input = dualModeFixtures();
    breakInput(input);
    assert.throws(() => buildDatawxqSnapshot(input), error);
  }
});

test('importing later captures cannot roll back known published commander versions', () => {
  const published = buildDatawxqSnapshot(dualModeFixtures());
  const next = peakOnlyFixtures();
  for (const capture of [next.metaCommanders, next.metaLineups, next.statsLineups, next.variantsDetail]) {
    capture.capturedAt = capture.capturedAt.replace('2026-12-24', '2026-12-25');
  }
  next.metaCommanders.filters.version = next.metaCommanders.request.query.version = 'v261224';
  assert.throws(() => buildDatawxqSnapshot({ ...next, previousSnapshot: published }), /巅峰赛棋手榜版本不能回退/);

  delete published.meta.commanders.version;
  assert.throws(() => buildDatawxqSnapshot({ ...next, previousSnapshot: published }), /实测快照版本不能回退/);

  published.meta.version = 'v5';
  assert.equal(buildDatawxqSnapshot({ ...next, previousSnapshot: published }).meta.version, 'v261224');
});

test('dual-mode update also checks each incoming mode against its published dates', () => {
  const previousSnapshot = buildDatawxqSnapshot(dualModeFixtures());
  const input = dualModeFixtures();
  const options = { ...input, previousSnapshot, retainGrandPrix: false };
  assert.deepEqual(buildDatawxqSnapshot(options), previousSnapshot);
  input.grandPrixCapture.statsLineups.capturedAt = '2026-12-29T04:30:38.242Z';
  assert.throws(() => buildDatawxqSnapshot(options), /万象大赛阵容榜快照时间不能回退/);
  assert.throws(() => buildDatawxqSnapshot({ ...peakOnlyFixtures(), previousSnapshot, retainGrandPrix: false }), /需明确选择更新或沿用万象大赛/);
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
    [(input) => { delete input.statsLineups.filters.version; }, /巅峰赛阵容文件缺少有效的筛选版本/],
    [(input) => { input.grandPrixCapture.metaLineups.rawResponses = [{ data: { statisticsScope: 'topPlayers' } }]; }, /统计范围应为全服/],
    [(input) => { delete input.grandPrixCapture.metaLineups.rawResponses; }, /万象大赛阵容文件缺少全服/],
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
