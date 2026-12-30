import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPeakCommanderCoverage } from './datawxq-card-snapshot.mjs';

const fixture = {
  cardSnapshot: '20270101',
  currentSnapshot: '20270101',
  count: 2,
  cardCount: 2,
  minimumCount: null,
  cardCountAtImport: 2,
};

const check = (overrides = {}) => checkPeakCommanderCoverage({ ...fixture, ...overrides });

test('requires complete Peak commander coverage for the same card snapshot', () => {
  assert.deepEqual(check(), {});
  assert.match(check({ count: 1 }).error, /棋手数 1.*2 位不符/);
});

test('accepts a proven older Peak snapshot when the current pool adds lords', () => {
  const result = check({ currentSnapshot: '20270102', count: 2, cardCount: 3 });
  assert.equal(result.error, undefined);
  assert.match(result.notice, /20270101.*导入时已核验 2 位.*20270102.*3 位.*重新导出/);
});

test('rejects an older unrestricted undercount without complete import-time proof', () => {
  assert.match(check({ currentSnapshot: '20270102', cardCount: 3, cardCountAtImport: undefined }).error, /旧快照缺少.*覆盖证明/);
  assert.match(check({ currentSnapshot: '20270102', count: 1, cardCount: 3 }).error, /旧快照缺少.*覆盖证明/);
  assert.match(check({ currentSnapshot: '20270102', count: 1, cardCount: 3, cardCountAtImport: 2 }).error, /旧快照缺少.*覆盖证明/);
});

test('allows pre-existing metadata-free full and explicitly filtered snapshots', () => {
  assert.deepEqual(check({ cardCountAtImport: undefined }), {});
  assert.deepEqual(check({ currentSnapshot: '20270102', cardCount: 3, minimumCount: 100 }), {});
  assert.deepEqual(check({ currentSnapshot: '20270102', cardCount: 3, minimumCount: 100, cardCountAtImport: undefined }), {});
});

test('rejects import-time coverage metadata inconsistent with the recorded pool', () => {
  assert.match(check({ cardCountAtImport: 1 }).error, /超过导入时卡池记录的 1 位/);
  assert.match(check({ currentSnapshot: '20270102', count: 1, cardCount: 3, cardCountAtImport: 2 }).error, /旧快照缺少.*覆盖证明/);
  assert.match(check({ currentSnapshot: '20270102', count: 3, cardCount: 3, cardCountAtImport: 2 }).error, /超过导入时卡池记录的 2 位/);
  assert.match(check({ cardCountAtImport: 0 }).error, /导入时记录的官方棋手数无效/);
});

test('rejects oversized rosters and invalid or reversed official-card snapshot dates', () => {
  assert.match(check({ currentSnapshot: '20270102', count: 3, cardCount: 2 }).error, /超过当前卡池/);
  assert.match(check({ cardSnapshot: '20260230' }).error, /缺少有效的快照日期/);
  assert.match(check({ currentSnapshot: undefined }).error, /缺少有效的快照日期/);
  assert.match(check({ cardSnapshot: '20270102' }).error, /20270102 晚于当前卡池 20270101/);
});
