import assert from 'node:assert/strict';
import test from 'node:test';
import { routeCombinations, bestRouteCombination, routeWikiLineups } from '../../site/dist/data/public-matches.js';
import { PUBLIC_SOURCES } from '../../site/dist/data/public-sources.js';
import { ROUTES } from '../../site/dist/data/plan.js';

const heroes = ['主核', '甲', '乙', '丙', '丁', '戊', '己'];
const route = { carry: '主核', lords: ['棋手'], board: heroes.map((h) => ({ h })) };
const combination = { rank: 1, lord: '棋手', lineup: '同名阵容', faction: '河洛', sharePct: 3, avg: 3.2 };
const lineup = { name: '同名阵容', faction: '河洛', heroes, url: 'https://whatsyour.fun/lineups/fixture' };
const wiki = { key: 'one', name: '社区阵容', lords: ['棋手'], heroes, uses: 100 };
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
