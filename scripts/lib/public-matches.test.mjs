import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeCombinations, bestRouteCombination, routeWikiLineups, routeLiveLineups,
  publicLineupActions, publicLineupStats, liveLineupStats, indexLineupRecords,
} from '../../site/dist/data/public-matches.js';
import { PUBLIC_SOURCES } from '../../site/dist/data/public-sources.js';
import { ROUTES } from '../../site/dist/data/plan.js';

const heroes = ['主核', '甲', '乙', '丙', '丁', '戊', '己'];
const route = { carry: '主核', lords: ['棋手'], board: heroes.map((h) => ({ h })) };
const combination = { rank: 1, lord: '棋手', lineup: '同名阵容', faction: '河洛', sharePct: 3, avg: 3.2 };
const lineup = { name: '同名阵容', faction: '河洛', heroes, url: 'https://whatsyour.fun/lineups/fixture' };
const wiki = { key: 'one', name: '社区阵容', lords: ['棋手'], heroes, uses: 100 };
const peakRow = {
  key: 'peak-roster', heroes, count: 200, avg: 3.25, first: 0.2, top3: 0.55,
  commanders: [{ name: '其他棋手', count: 140 }, { name: '棋手', count: 60 }],
};
const grandPrixRow = { ...peakRow, key: 'grand-prix-roster', count: 300, avg: 2.75, first: 0.25, top3: 0.65 };
const source = (combinations = [combination], lineups = [lineup], wikiLineups = [wiki]) => ({
  whatsYour: { combinations, lineups }, wxqWiki: { lineups: wikiLineups },
});

test('joins a compatible named family and preserves its own metrics and URL', () => {
  const rows = routeCombinations(route, source());
  assert.equal(rows.length, 1);
  assert.equal(rows[0].avg, 3.2);
  assert.equal(rows[0].lineupUrl, lineup.url);
  assert.equal(rows[0].similarity, 1);
  assert.deepEqual(rows[0].heroes, heroes);
  assert.equal('games' in rows[0], false);
  assert.deepEqual(bestRouteCombination(route, '棋手', source()), rows[0]);
  assert.equal(bestRouteCombination(route, '其他棋手', source()), null);
});

test('requires a nonempty faction subset and rejects same-name ambiguity', () => {
  assert.equal(routeCombinations(route, source([], [])).length, 0);
  assert.equal(routeCombinations(route, source([combination], [{ ...lineup, faction: '逐鹿' }])).length, 0);
  assert.equal(routeCombinations(route, source([{ ...combination, faction: '' }])).length, 0);
  const multifaction = { ...lineup, faction: '无阵营 / 河洛 / 大河流域' };
  assert.equal(routeCombinations(route, source([combination], [multifaction])).length, 1);
  assert.equal(routeCombinations(route, source([{ ...combination, faction: ' 河洛 / 大河流域 ' }], [multifaction])).length, 1);
  assert.equal(routeCombinations(route, source([{ ...combination, faction: '河洛 / 逐鹿' }], [multifaction])).length, 0);
  assert.equal(routeCombinations(route, source([combination], [lineup, multifaction])).length, 0);
  assert.equal(routeCombinations(route, source([combination], [{ ...lineup, name: '其他名字' }])).length, 0);
});

test('requires the carry, five distinct shared heroes and a compatible lord', () => {
  for (const incomplete of [[], heroes.slice(1), heroes.slice(0, 4), ['主核', '甲', '甲', '甲', '甲']]) {
    assert.equal(routeCombinations(route, source([combination], [{ ...lineup, heroes: incomplete }])).length, 0);
    assert.equal(routeWikiLineups(route, source([], [], [{ ...wiki, heroes: incomplete }])).length, 0);
  }
  assert.equal(routeCombinations(route, source([{ ...combination, lord: '其他棋手' }])).length, 0);
  assert.equal(routeWikiLineups(route, source([], [], [{ ...wiki, lords: ['其他棋手'] }])).length, 0);
  assert.equal(routeCombinations(route, source([combination], [{ ...lineup, heroes: heroes.slice(0, 5) }])).length, 1);
});

test('sorts structural similarity first, then share and stable source rank', () => {
  const looser = { ...lineup, name: '较宽阵容', heroes: [...heroes.slice(0, 5), '外援'] };
  const sources = source([
    { ...combination, rank: 1, lineup: looser.name, sharePct: 99 },
    { ...combination, rank: 4, sharePct: 2 },
    { ...combination, rank: 3, sharePct: 3 },
    { ...combination, rank: 2, sharePct: 3 },
  ], [lineup, looser]);
  assert.deepEqual(routeCombinations(route, sources).map((row) => row.rank), [2, 3, 4, 1]);
});

test('sorts community entries by similarity, then usage while retaining scores', () => {
  const sources = source([], [], [
    { ...wiki, key: 'looser', heroes: heroes.slice(0, 5), uses: 9999, score: 9.9 },
    { ...wiki, key: 'b', uses: 50, score: 9.5 },
    { ...wiki, key: 'a', uses: 100, score: 8.5 },
  ]);
  const rows = routeWikiLineups(route, sources);
  assert.deepEqual(rows.map((row) => row.key), ['a', 'b', 'looser']);
  assert.equal(rows[0].score, 8.5);
  assert.equal('avg' in rows[0], false);
});

test('route live lineups require the carry, five distinct shared heroes and an observed route lord', () => {
  const compatible = { ...peakRow, heroes: [...heroes.slice(0, 5), '外援'] };
  const rows = [
    { ...peakRow, heroes: heroes.slice(1) },
    { ...peakRow, heroes: [...heroes.slice(0, 4), '甲', '外援'] },
    { ...peakRow, commanders: [{ name: '其他棋手', count: 200 }] },
    { ...peakRow, commanders: [] },
    { ...peakRow, commanders: undefined },
    compatible,
  ];
  const matched = routeLiveLineups(route, rows);
  assert.equal(matched.length, 1);
  assert.equal(matched[0], compatible);
  assert.deepEqual(routeLiveLineups(route), []);
});

test('route live lineups sort each mode by count and preserve the input order for ties', () => {
  const tie = { ...peakRow, key: 'peak-tie' };
  const larger = { ...peakRow, key: 'peak-larger', heroes: heroes.slice(0, 5), count: 210 };
  const peak = Object.freeze([peakRow, tie, larger]);
  const grandPrixSmaller = { ...grandPrixRow, key: 'grand-prix-smaller', count: 190 };
  const grandPrix = Object.freeze([grandPrixSmaller, grandPrixRow]);
  assert.deepEqual(routeLiveLineups(route, peak), [larger, peakRow, tie]);
  assert.deepEqual(routeLiveLineups(route, grandPrix), [grandPrixRow, grandPrixSmaller]);
});

test('accepts a changing public snapshot without inventing a match', () => {
  const matched = ROUTES.flatMap((currentRoute) => routeCombinations(currentRoute, PUBLIC_SOURCES));
  assert.ok(matched.every((row) => row.lord && row.lineup && row.heroes.length >= 5));
  for (const currentRoute of ROUTES) {
    const rows = routeWikiLineups(currentRoute, PUBLIC_SOURCES);
    assert.ok(rows.every((row) => row.lords.some((lord) => currentRoute.lords.includes(lord))));
  }
  assert.deepEqual(routeCombinations(route, {}), []);
  assert.deepEqual(routeWikiLineups(route, {}), []);
});

const publicLineup = { ...lineup, lords: ['棋手'], key: 'unknown' };
const record = { code: '12345678901234567', heroes, lords: ['棋手'] };
const currentRoute = { ...route, id: 'fixture' };

test('public actions copy only a complete roster match in record priority order', () => {
  const records = [record, { ...record, code: '23456789012345678' }];
  const actions = publicLineupActions({ ...publicLineup, heroes: [...heroes].reverse() }, { records });
  assert.equal(actions.code, record.code);
  assert.equal(actions.retired, false);
  assert.equal(actions.guideUrl, publicLineup.url);
  assert.equal(actions.route, null);
  assert.equal(publicLineupActions({ ...publicLineup, heroes: [...heroes, heroes[0]] }, { records }).code, record.code);
});

test('public actions prioritize a real record identity including short preset codes', () => {
  const preset = { ...record, code: '10006', preset: true };
  const records = [record, preset];
  assert.equal(publicLineupActions({ ...publicLineup, key: preset.code }, { records }).code, preset.code);
  assert.equal(publicLineupActions({ ...publicLineup, url: `https://wxqwiki.com/lineup/${preset.code}/?view=full#guide` }, { records }).code, preset.code);
  assert.equal(publicLineupActions({ ...publicLineup, key: preset.code, heroes: heroes.slice(0, 5) }, { records }).code, null);
});

test('public actions never turn an unknown ID, slug or unverified code field into a code', () => {
  for (const entry of [
    { ...publicLineup, key: '10006' },
    { ...publicLineup, key: 'not-a-code', url: 'https://whatsyour.fun/lineups/not-a-code' },
    { ...publicLineup, url: 'https://wxqwiki.com/lineup/12345678901234567' },
    { ...publicLineup, code: '12345678901234567' },
    { ...publicLineup, code: 'not-a-code' },
  ]) {
    assert.equal(publicLineupActions(entry).code, null);
  }
  assert.equal(publicLineupActions(publicLineup, { records: [{ ...record, code: 'not-a-code' }] }).code, null);
});

test('public actions can link a similar route without copying a different roster code', () => {
  const entry = { ...publicLineup, heroes: [...heroes.slice(0, 5), '外援'] };
  const actions = publicLineupActions(entry, { records: [record], routes: [currentRoute] });
  assert.equal(actions.code, null);
  assert.equal(actions.route, currentRoute);
  assert.equal(actions.guideUrl, '/r/fixture');
});

test('public actions require compatible known lords and allow an unknown lord list', () => {
  const options = { records: [record], routes: [currentRoute] };
  const rejected = publicLineupActions({ ...publicLineup, key: record.code, lords: ['其他棋手'] }, options);
  assert.equal(rejected.code, null);
  assert.equal(rejected.route, null);
  assert.equal(rejected.guideUrl, publicLineup.url);
  for (const lords of [[], undefined]) {
    const actions = publicLineupActions({ ...publicLineup, lords }, options);
    assert.equal(actions.code, record.code);
    assert.equal(actions.route, currentRoute);
    assert.equal(publicLineupActions(publicLineup, { records: [{ ...record, lords }] }).code, record.code);
  }
});

test('public actions choose the closest route with the carry and five distinct shared heroes', () => {
  const looser = { ...currentRoute, id: 'looser', board: heroes.slice(0, 5).map((h) => ({ h })) };
  assert.equal(publicLineupActions(publicLineup, { routes: [looser, currentRoute] }).route, currentRoute);
  for (const incomplete of [heroes.slice(1), heroes.slice(0, 4), ['主核', '甲', '甲', '甲', '甲']]) {
    const actions = publicLineupActions({ ...publicLineup, heroes: incomplete }, { routes: [currentRoute] });
    assert.equal(actions.route, null);
    assert.equal(actions.guideUrl, publicLineup.url);
  }
  assert.equal(publicLineupActions({ ...publicLineup, heroes: heroes.slice(0, 5) }, { routes: [currentRoute] }).route, currentRoute);
});

test('public actions flag retired heroes and retain an old code with the source guide fallback', () => {
  for (const retiredHeroes of [['甲'], new Set(['甲'])]) {
    const actions = publicLineupActions(publicLineup, { records: [record], routes: [currentRoute], retiredHeroes });
    assert.deepEqual(actions, { code: record.code, retired: true, route: null, guideUrl: publicLineup.url });
  }
});

test('public actions retain the HTTPS guide for empty rosters and reject invalid source URLs', () => {
  const options = { records: [record, { ...record, heroes: [] }], routes: [currentRoute] };
  for (const emptyHeroes of [[], undefined]) {
    assert.deepEqual(publicLineupActions({ ...publicLineup, heroes: emptyHeroes }, options), {
      code: null, retired: false, route: null, guideUrl: publicLineup.url,
    });
  }
  for (const url of ['http://wxqwiki.com/lineup/1', 'javascript:alert(1)', '/relative-guide', '']) {
    assert.equal(publicLineupActions({ ...publicLineup, url }).guideUrl, null);
  }
});

const statsRecord = { ...record, rosterKey: 'fixture-roster', st: { n: 200, m: 3.25, f: 0.2, t: 0.55, a: 0.01, v: 2 } };
const snapshotStats = { games: 200, average: 3.25, win: 0.2, top3: 0.55 };
const withLords = (row) => ({ ...row, lords: row.commanders.map(({ name }) => name) });

test('live stats join the full roster and compatible lords independently for each mode', () => {
  const reordered = { ...publicLineup, heroes: [...heroes].reverse() };
  const peakRecord = withLords(peakRow);
  const grandPrixRecord = withLords(grandPrixRow);
  for (const prepare of [(records) => records, indexLineupRecords]) {
    assert.deepEqual(liveLineupStats(reordered, prepare([peakRecord])), snapshotStats);
    assert.deepEqual(liveLineupStats(reordered, prepare([grandPrixRecord])), {
      games: 300, average: 2.75, win: 0.25, top3: 0.65,
    });
    assert.deepEqual(liveLineupStats({ ...reordered, lords: [] }, prepare([peakRecord])), snapshotStats);
    assert.equal(liveLineupStats(reordered, prepare([peakRecord, grandPrixRecord])), null);
    assert.equal(liveLineupStats(reordered, prepare([peakRecord, peakRecord])), null);
  }
});

test('live stats reject similar or incomplete rosters and incompatible known lords', () => {
  for (const prepare of [(records) => records, indexLineupRecords]) {
    const records = prepare([withLords(peakRow)]);
    for (const entry of [
      { ...publicLineup, heroes: [...heroes.slice(0, -1), '外援'] },
      { ...publicLineup, heroes: heroes.slice(0, -1) },
      { ...publicLineup, heroes: [...heroes, '外援'] },
      { ...publicLineup, heroes: [] },
      { ...publicLineup, lords: ['未出现棋手'] },
    ]) {
      assert.equal(liveLineupStats(entry, records), null);
    }
  }
  assert.equal(liveLineupStats(publicLineup), null);
});

test('public stats join complete hero sets and compatible lords while preserving each snapshot', () => {
  const s2Record = { ...statsRecord, st: { n: 80, m: 2.75, f: 0.25, t: 0.65 } };
  const result = publicLineupStats({ ...publicLineup, heroes: [...heroes].reverse() }, {
    historyRecords: [statsRecord], s2Records: [s2Record],
  });
  assert.deepEqual(result, { history: snapshotStats, s2: { games: 80, average: 2.75, win: 0.25, top3: 0.65 } });
  assert.equal(statsRecord.st.n, 200);
  for (const lords of [[], undefined]) {
    assert.deepEqual(publicLineupStats({ ...publicLineup, lords }, { historyRecords: [statsRecord] }).history, snapshotStats);
  }
});

test('public stats collapse repeated roster records without adding their games or averaging again', () => {
  const duplicate = { ...statsRecord, code: '23456789012345678', st: { v: 2, t: 0.55, f: 0.2, m: 3.25, n: 200, a: 0.01 } };
  assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [statsRecord, duplicate, statsRecord] }), {
    history: snapshotStats, s2: null,
  });
});

test('public stats never join names, codes, URLs, partial rosters or incompatible lords', () => {
  for (const entry of [
    { ...publicLineup, lords: ['其他棋手'] },
    { ...publicLineup, heroes: [...heroes.slice(0, -1), '其他英雄'] },
    { ...publicLineup, heroes: heroes.slice(0, -1) },
    { ...publicLineup, heroes: [] },
    { ...publicLineup, heroes: undefined },
  ]) {
    assert.deepEqual(publicLineupStats({ ...entry, name: statsRecord.name, key: statsRecord.code, url: `https://wxqwiki.com/lineup/${statsRecord.code}` }, {
      historyRecords: [statsRecord], s2Records: [statsRecord],
    }), { history: null, s2: null });
  }
  assert.deepEqual(publicLineupStats(publicLineup), { history: null, s2: null });
  assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [record, { ...record, st: null }] }), { history: null, s2: null });
});

test('public stats reject conflicting rows within a roster and ambiguous roster keys', () => {
  for (const conflicting of [
    { ...statsRecord, st: { ...statsRecord.st, n: 201 } },
    { ...statsRecord, st: { ...statsRecord.st, m: 3.26 } },
    { ...statsRecord, st: { ...statsRecord.st, v: 3 } },
    { ...statsRecord, st: { n: 200, m: 3.25, f: 0.2, t: 0.55 } },
    { ...statsRecord, rosterKey: 'different-roster' },
  ]) {
    assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [statsRecord, conflicting] }), { history: null, s2: null });
  }
});

test('public stats require finite games and average and retain missing rates as null', () => {
  for (const st of [
    { ...statsRecord.st, n: NaN },
    { ...statsRecord.st, n: Infinity },
    { ...statsRecord.st, n: '200' },
    { ...statsRecord.st, m: undefined },
    { ...statsRecord.st, m: Infinity },
  ]) {
    assert.equal(publicLineupStats(publicLineup, { historyRecords: [{ ...statsRecord, st }] }).history, null);
    assert.equal(publicLineupStats(publicLineup, { historyRecords: [statsRecord, { ...statsRecord, st }] }).history, null);
  }
  assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [{ ...statsRecord, st: { n: 200, m: 3.25 } }] }).history, {
    games: 200, average: 3.25, win: null, top3: null,
  });
  assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [{ ...statsRecord, st: { n: 0, m: 0, f: 0, t: 0 } }] }).history, {
    games: 0, average: 0, win: 0, top3: 0,
  });
  assert.deepEqual(publicLineupStats(publicLineup, { historyRecords: [{ ...statsRecord, st: { n: 200, m: 3.25, f: NaN, t: Infinity } }] }).history, {
    games: 200, average: 3.25, win: null, top3: null,
  });
});

test('indexLineupRecords matches raw array behavior for public actions and stats', () => {
  const duplicate = { ...statsRecord, code: '23456789012345678' };
  const s2Record = { ...statsRecord, code: '10006', st: { n: 80, m: 2.75, f: 0.25, t: 0.65 } };
  const unrelated = { code: '99999999999999999', heroes: ['甲', '乙'], lords: ['棋手'], rosterKey: 'other', st: { n: 10, m: 4.1 } };
  const historyRecords = [statsRecord, duplicate, unrelated];
  const s2Records = [s2Record];
  const allRecords = [...s2Records, ...historyRecords];

  const indexedAll = indexLineupRecords(allRecords);
  const indexedHistory = indexLineupRecords(historyRecords);
  const indexedS2 = indexLineupRecords(s2Records);

  const probes = [
    publicLineup,
    { ...publicLineup, heroes: [...heroes].reverse(), key: duplicate.code },
    { ...publicLineup, heroes: [...heroes, heroes[0]], lords: [] },
    { ...publicLineup, lords: ['其他棋手'] },
    { ...publicLineup, heroes: heroes.slice(0, 5) },
    { ...publicLineup, heroes: [] },
  ];
  for (const probe of probes) {
    assert.deepEqual(
      publicLineupActions(probe, { records: indexedAll, routes: [currentRoute], retiredHeroes: new Set() }),
      publicLineupActions(probe, { records: allRecords, routes: [currentRoute], retiredHeroes: [] }),
    );
    assert.deepEqual(
      publicLineupStats(probe, { historyRecords: indexedHistory, s2Records: indexedS2 }),
      publicLineupStats(probe, { historyRecords, s2Records }),
    );
  }
  const conflicting = [{ ...statsRecord }, { ...statsRecord, st: { ...statsRecord.st, n: 201 } }];
  assert.deepEqual(
    publicLineupStats(publicLineup, { historyRecords: indexLineupRecords(conflicting) }),
    { history: null, s2: null },
  );
});
