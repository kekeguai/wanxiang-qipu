import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'check_real_diff.mjs');
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-real-diff-'));

function git(cwd, ...args) {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

function write(root, relativePath, contents) {
  const file = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, 'utf8');
}

function digest(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

function writeRelease(root, release) {
  const names = ['index.html', 'r/fixture/index.html', 'app.js', 'data/cards.json', 'data/facts.js'];
  const files = Object.fromEntries(names.map((name) => [name, digest(fs.readFileSync(path.join(root, 'site/dist', name)))]));
  write(root, 'site/dist/release.json', JSON.stringify({ release, files }, null, 1));
}

function check(root) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'check_real_diff.mjs')], { cwd: root, encoding: 'utf8' });
}

test('check_real_diff ignores only daily card dates while preserving real card and HTML changes', (t) => {
  const root = path.join(TEMP, 'repo');
  fs.mkdirSync(root);
  fs.mkdirSync(path.join(root, 'scripts'));
  fs.copyFileSync(SCRIPT, path.join(root, 'scripts', 'check_real_diff.mjs'));

  const cards = { meta: { snapshot: '20261221', patch: '12/21' }, heroes: [{ name: '测试英雄', text: '基准文本' }] };
  const facts = { built: '2026-12-21', routes: { opening: { avg: 3.4 } } };
  const oldFooter = '<p>更新于 公开数据 2026-12-20 · 卡池 2026-12-21</p>';
  write(root, 'site/dist/data/cards.json', JSON.stringify(cards));
  const writeFacts = () => write(root, 'site/dist/data/facts.js', `// 生成：scripts/build_facts.mjs（勿手改）\nexport const FACTS = ${JSON.stringify(facts)};\n`);
  writeFacts();
  write(root, 'site/dist/index.html', `<main>首页</main>${oldFooter}`);
  write(root, 'site/dist/r/fixture/index.html', `<title>路线</title>${oldFooter}`);
  write(root, 'site/dist/app.js', 'export const unchanged = true;');
  writeRelease(root, '20261221-100000');
  git(root, 'init');
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.invalid');
  git(root, 'add', '.');
  git(root, 'commit', '-m', 'fixture baseline');

  cards.meta.snapshot = '20261222';
  cards.meta.patch = '12/22';
  facts.built = '2026-12-22';
  write(root, 'site/dist/data/cards.json', JSON.stringify(cards));
  writeFacts();
  const newFooter = '<p>更新于 公开数据 2026-12-20 · 卡池 2026-12-22</p>';
  write(root, 'site/dist/index.html', `<main>首页</main>${newFooter}`);
  write(root, 'site/dist/r/fixture/index.html', `<title>路线</title>${newFooter}`);
  writeRelease(root, '20261222-100000');

  const dateOnly = check(root);
  assert.equal(dateOnly.status, 0, dateOnly.stderr || dateOnly.stdout);

  cards.heroes[0].text = '新机制说明';
  write(root, 'site/dist/data/cards.json', JSON.stringify(cards));
  writeRelease(root, '20261222-100001');
  const cardChange = check(root);
  assert.equal(cardChange.status, 2, cardChange.stderr || cardChange.stdout);
  assert.match(cardChange.stdout, /site\/dist\/data\/cards\.json/);

  cards.heroes[0].text = '基准文本';
  write(root, 'site/dist/data/cards.json', JSON.stringify(cards));
  write(root, 'site/dist/r/fixture/index.html', `<title>新路线说明</title>${newFooter}`);
  writeRelease(root, '20261222-100002');
  const htmlChange = check(root);
  assert.equal(htmlChange.status, 2, htmlChange.stderr || htmlChange.stdout);
  assert.match(htmlChange.stdout, /site\/dist\/r\/fixture\/index\.html/);

  write(root, 'site/dist/r/fixture/index.html', `<title>路线</title>${newFooter}`);
  facts.routes.opening.avg = 3.2;
  writeFacts();
  writeRelease(root, '20261222-100003');
  const factsChange = check(root);
  assert.equal(factsChange.status, 2, factsChange.stderr || factsChange.stdout);
  assert.match(factsChange.stdout, /site\/dist\/data\/facts\.js/);

  const currentBuilt = facts.built;
  delete facts.built;
  writeFacts();
  const missingFactsDate = check(root);
  assert.equal(missingFactsDate.status, 1, missingFactsDate.stderr || missingFactsDate.stdout);
  assert.match(missingFactsDate.stderr, /缺少有效 built 日期/);

  facts.built = '2026-02-31';
  writeFacts();
  const invalidFactsDate = check(root);
  assert.equal(invalidFactsDate.status, 1, invalidFactsDate.stderr || invalidFactsDate.stdout);
  assert.match(invalidFactsDate.stderr, /缺少有效 built 日期/);
  facts.built = currentBuilt;
  writeFacts();

  fs.appendFileSync(path.join(root, 'site/dist/data/facts.js'), 'export const ignoredByOldPattern = true;\n');
  const malformedFacts = check(root);
  assert.equal(malformedFacts.status, 1, malformedFacts.stderr || malformedFacts.stdout);
  assert.match(malformedFacts.stderr, /不是可识别的生成文件/);

  t.after(() => fs.rmSync(TEMP, { recursive: true, force: true }));
});
