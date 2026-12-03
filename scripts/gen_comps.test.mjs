import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteFile } from './lib/atomic-write.mjs';
import { readPreviousComps } from './lib/comps-history.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEN = path.join(ROOT, 'scripts', 'gen_comps.mjs');
const FIXTURES = path.join(ROOT, 'scripts', 'fixtures');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-gen-comps-'));
let pass = 0;
let fail = 0;
const ok = (name, condition, detail) => {
  if (condition) {
    pass++;
    console.log(`PASS ${name}`);
  } else {
    fail++;
    console.error(`FAIL ${name}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
  }
};
const runGenerator = (outFile) => spawnSync(process.execPath, [GEN, '--in', FIXTURES, '--out', outFile], {
  cwd: ROOT,
  encoding: 'utf8',
});
const leftovers = (dir) => fs.readdirSync(dir).filter((name) => name.endsWith('.tmp'));

try {
  ok('不存在旧输出时允许首次生成', readPreviousComps(path.join(tmpRoot, 'missing.json')) === null);
  let readError;
  try {
    readPreviousComps(path.join(tmpRoot, 'denied.json'), () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); });
  } catch (e) { readError = e; }
  ok('非 ENOENT 读取错误 fail closed', /EACCES|denied/.test(readError?.message));

  const firstDir = path.join(tmpRoot, 'first');
  const firstFile = path.join(firstDir, 'comps.json');
  fs.mkdirSync(firstDir);
  const first = runGenerator(firstFile);
  ok('首次生成成功', first.status === 0, first.stderr);
  const generated = JSON.parse(fs.readFileSync(firstFile, 'utf8'));
  ok('首次生成包含全部 fixture 阵容', generated.records.length === 3 && generated.count === 3);
  ok('首次生成没有临时文件残留', leftovers(firstDir).length === 0, leftovers(firstDir));

  const carryDir = path.join(tmpRoot, 'carry');
  const carryFile = path.join(carryDir, 'comps.json');
  fs.mkdirSync(carryDir);
  const prior = structuredClone(generated);
  const record = prior.records.find((r) => r.primaryColumn === 'general');
  record.stats = {
    appearanceRate: 12,
    avgPlacement: 2.5,
    firstRate: 0.3,
    top3Rate: 0.7,
    count: 1234,
    variantCount: 2,
    source: 'datawxq.com',
  };
  record.variants = [{ lineupKey: 'fixture-variant', count: 7 }];
  prior.statsSnapshot = { source: 'datawxq.com', recordsFilled: 1 };
  prior.variantsSnapshot = { source: 'datawxq.com', variantsTotal: 7 };
  fs.writeFileSync(carryFile, JSON.stringify(prior), 'utf8');
  const replace = runGenerator(carryFile);
  ok('存在旧文件时成功原子替换', replace.status === 0, replace.stderr);
  const carried = JSON.parse(fs.readFileSync(carryFile, 'utf8'));
  const carriedRecord = carried.records.find((r) => r.primaryColumn === 'general');
  ok('stats 与 variants 按 rosterKey 继承', carriedRecord.stats.count === 1234 && carriedRecord.variants[0].lineupKey === 'fixture-variant');
  // 快照元数据的 source / fetchedAt 原样继承，但 recordsFilled / recordsWithVariants / variantsTotal
  // 必须按当前 records 重算——扩容后继承来的 stats/variants 会落到更多记录上，沿用旧计数就与数据不自洽。
  const carriedWithStats = carried.records.filter((r) => r.stats && r.stats.source === 'datawxq.com').length;
  const carriedWithVars = carried.records.filter((r) => Array.isArray(r.variants));
  ok('两个抓取快照元数据按当前 records 重算',
    carried.statsSnapshot.recordsFilled === carriedWithStats &&
    carried.variantsSnapshot.recordsWithVariants === carriedWithVars.length &&
    carried.variantsSnapshot.variantsTotal === carriedWithVars.reduce((n, r) => n + r.variants.length, 0) &&
    carried.statsSnapshot.recordsFilled === 1 &&
    carried.variantsSnapshot.variantsTotal === 1);
  ok('替换后 JSON 完整且无临时文件', carried.records.length === 3 && leftovers(carryDir).length === 0, leftovers(carryDir));

  for (const [label, contents] of [['损坏 JSON', '{'], ['records 结构无效', JSON.stringify({ records: {} })]]) {
    const dir = path.join(tmpRoot, label);
    const file = path.join(dir, 'comps.json');
    fs.mkdirSync(dir);
    fs.writeFileSync(file, contents, 'utf8');
    const before = fs.readFileSync(file);
    const result = runGenerator(file);
    ok(`${label}时非零退出`, result.status !== 0 && /拒绝覆盖/.test(result.stderr), result.stderr);
    ok(`${label}时原文件逐字节不变且不留临时文件`, fs.readFileSync(file).equals(before) && leftovers(dir).length === 0, leftovers(dir));
  }

  for (const [label, failAt] of [['写入失败', 'write'], ['重命名失败', 'rename']]) {
    const dir = path.join(tmpRoot, label);
    const target = path.join(dir, 'comps.json');
    fs.mkdirSync(dir);
    fs.writeFileSync(target, 'original', 'utf8');
    const before = fs.readFileSync(target);
    const io = {
      randomUUID: () => 'test-id',
      pid: 42,
      ...(failAt === 'write' ? { writeFileSync: (tmp) => { fs.writeFileSync(tmp, 'partial'); throw new Error('write failed'); } } : {}),
      ...(failAt === 'rename' ? { renameSync: () => { throw new Error('rename failed'); } } : {}),
    };
    assert.throws(() => atomicWriteFile(target, 'replacement', io), new RegExp(`${failAt} failed`));
    ok(`${label}保留旧目标且清理临时文件`, fs.readFileSync(target).equals(before) && leftovers(dir).length === 0, leftovers(dir));
  }
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

console.log(`RESULT pass=${pass} fail=${fail}`);
if (fail) process.exitCode = 1;
