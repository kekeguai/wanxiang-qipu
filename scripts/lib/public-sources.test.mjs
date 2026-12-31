import assert from 'node:assert/strict';
import test from 'node:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fetchPublicHtml, parseWhatsYourCombinations, parseWhatsYourLineups, parseWxqWikiLineups, PUBLIC_SOURCE_URLS } from './public-sources.mjs';

function rankingDocument(content, count, segment = 'king-1000') {
  const windows = {
    [segment]: {
      '3': [{ sampleShare: 100 }],
      '7': Array.from({ length: count }, () => ({ sampleShare: 1 })),
    },
  };
  const payload = JSON.stringify({ windows });
  const hydration = `self.__next_f.push(${JSON.stringify([1, payload])})`;
  return `<!DOCTYPE html><html><head></head><body><main>${content}</main><script>${hydration}</script></body></html>`;
}

const combinationsContent = [
  '<p>数据快照 2026-12-20 · 基于第三方对局统计样本 · 巅峰赛 段位 · 近 7 日（2026-12-13 ~ 2026-12-19）· 48,656 场对局 / 290,897 份样本（覆盖率 83.7%）。</p>',
  '<button class="border-amber-400/50 bg-amber-400/10">王者1000-4999</button>',
  '<button class="border-border">王者5000+</button>',
  '<button class="border-amber-400/50">近7日</button>',
  '<table><tbody>',
  '<tr><td><span>1</span></td><td><a href="/rankings/lords/xiangxiang">香香</a><span>×</span><a href="/rankings/lineups/opening">大河开团射</a></td><td>大河流域</td><td>4.3%</td><td>18.2%</td><td>69.5%</td><td>2.84</td></tr>',
  '<tr><td><span>2</span></td><td><a href="/rankings/lords/yinlv">嬴律</a><span>×</span><a href="/rankings/lineups/coin">古币木兰</a></td><td>河洛</td><td>1.1%</td><td>17.4%</td><td>54.3%</td><td>3.38</td></tr>',
  '</tbody></table>',
].join('');
const combinationsFixture = rankingDocument(combinationsContent, 2);

test('reads visible combination metrics and source scope without fabricating row sample counts', () => {
  const result = parseWhatsYourCombinations(combinationsFixture, { capturedAt: '2026-12-22T05:00:00.000Z' });
  assert.deepEqual(result.meta, {
    sourceUrl: 'https://whatsyour.fun/rankings/combinations',
    capturedAt: '2026-12-22T05:00:00.000Z',
    snapshotDate: '2026-12-20',
    startDate: '2026-12-13',
    endDate: '2026-12-19',
    windowDays: 7,
    mode: '巅峰赛',
    segment: '王者1000-4999',
    gameCount: 48656,
    sampleCount: 290897,
    coveragePct: 83.7,
    combinationCount: 2,
  });
  assert.deepEqual(result.combinations[0], {
    rank: 1, lord: '香香', lineup: '大河开团射', faction: '大河流域',
    sharePct: 4.3, firstPct: 18.2, top3Pct: 69.5, avg: 2.84,
  });
  assert.equal('games' in result.combinations[0], false);
});

const lineupRankingsContent = [
  '<p>数据快照 2026-12-20 · 巅峰赛 · 近 7 日（2026-12-13 ~ 2026-12-19）· 48,656 场对局。</p>',
  '<button class="border-amber-400/50">王者5000+</button>',
  '<section class="rounded-xl border border-border bg-card p-4">',
  '<header><span>1</span><a href="/rankings/lineups/opening">大河开团射</a><span>大河流域 / 无阵营</span><a href="/lineups/123456">查看站位与运营</a></header>',
  '<div><a title="公孙离" href="/cards/1991">公孙离</a><a title="虞姬" href="/cards/1741">虞姬</a></div>',
  '<dl><dt>登场份额</dt><dd>5.1%</dd><dt>登顶率</dt><dd>16.4%</dd><dt>前三率</dt><dd>66.6%</dd></dl>',
  '</section>',
].join('');
const lineupRankingsFixture = rankingDocument(lineupRankingsContent, 1, 'king-5000');

test('reads visible lineup composition and public rates', () => {
  const result = parseWhatsYourLineups(lineupRankingsFixture);
  assert.equal(result.meta.snapshotDate, '2026-12-20');
  assert.equal(result.meta.segment, '王者5000+');
  assert.equal(result.lineups.length, 1);
  assert.deepEqual(result.lineups[0], {
    rank: 1,
    name: '大河开团射',
    faction: '大河流域 / 无阵营',
    heroes: ['公孙离', '虞姬'],
    sharePct: 5.1,
    firstPct: 16.4,
    top3Pct: 66.6,
    url: 'https://whatsyour.fun/lineups/123456',
  });
});

const wikiLineupsFixture = [
  '<span class="count">5108</span>',
  '<a class="lineup-card" href="/lineup/10003" data-key="10003">',
  '<h3>无限复活木兰</h3><div class="faces"><img title="李白(觉醒)" alt="李白"><span class="tag">木兰</span><span class="tag gold">近期飙升</span></div>',
  '<div class="meta"><span>棋手：嬴律 / 瑶妹</span><span>使用 602.2w</span><span>评分 9.4</span><span>赞 5459</span><span>河洛/古币/牺牲</span></div>',
  '</a>',
  '<a class="lineup-card" href="/lineup/77178608937411622" data-key="77178608937411622">',
  '<h3>香香大河开团射</h3><div class="faces"><img title="公孙离(觉醒)" alt="公孙离"><img title="虞姬(觉醒)" alt="虞姬"></div>',
  '<div class="meta"><span>棋手：嬴律 / 香香 / 瑶妹</span><span>使用 266.3w</span><span>评分 9.5</span><span>赞 633</span><span>大河/图腾/开团</span></div>',
  '</a>',
  ...Array.from({ length: 48 }, (_, index) => {
    const uses = (200 - index).toFixed(1);
    const key = `filler-${index + 3}`;
    return `<a class="lineup-card" href="/lineup/${key}" data-key="${key}"><h3>测试阵容 ${index + 3}</h3><img title="英雄${index + 3}"><div class="meta"><span>棋手：测试棋手</span><span>使用 ${uses}w</span></div></a>`;
  }),
].join('');
const wikiLineups60Fixture = [
  wikiLineupsFixture,
  ...Array.from({ length: 10 }, (_, offset) => {
    const index = offset + 51;
    return `<a class="lineup-card" href="/lineup/${index}" data-key="${index}"><h3>后排阵容 ${index}</h3><img title="英雄${index}"><div class="meta"><span>棋手：测试棋手</span><span>使用 ${100 - offset}.0w</span></div></a>`;
  }),
].join('');
const wikiTierFixture = [
  '<title>王者万象棋阵容强度榜（2026-12-19）</title>',
  '<h1>阵容强度榜 · 2026 年 12 月 20 日</h1>',
  '<p>只统计当前仍在官方营地推荐榜 / 热门榜 / 入门榜上的 509 套阵容。</p>',
  '<p>107 套有评分，402 套暂无人评分。</p>',
].join('');

test('reads visible wiki community metrics and records absent scores as null', () => {
  const result = parseWxqWikiLineups(wikiLineupsFixture, { tierHtml: wikiTierFixture });
  assert.deepEqual(result.meta, {
    sourceUrl: 'https://wxqwiki.com/lineups',
    tierSourceUrl: 'https://wxqwiki.com/tier',
    capturedAt: result.meta.capturedAt,
    snapshotDate: '2026-12-19',
    visibleDate: '2026-12-20',
    lineupCount: 5108,
    listedLineupCount: 509,
    ratedLineupCount: 107,
    unratedLineupCount: 402,
    renderedLineupCount: 50,
    collectedLineupCount: 50,
    collectionScope: '公开阵容库页面按使用量展示的前 50 张卡片',
  });
  assert.deepEqual(result.lineups[0], {
    key: '10003',
    name: '无限复活木兰',
    lords: ['嬴律', '瑶妹'],
    heroes: ['李白', '木兰'],
    uses: 6022000,
    score: 9.4,
    likes: 5459,
    tags: ['河洛/古币/牺牲'],
    url: 'https://wxqwiki.com/lineup/10003',
  });
  assert.deepEqual(result.lineups[1].heroes, ['公孙离', '虞姬']);
  const noScore = parseWxqWikiLineups(wikiLineupsFixture.replace('<span>评分 9.5</span>', ''), { tierHtml: wikiTierFixture });
  assert.equal(noScore.lineups[1].score, null);
});

test('rejects incomplete public result pages instead of creating an empty snapshot', () => {
  assert.throws(() => parseWhatsYourCombinations('<p>服务暂不可用</p>'), /文档不完整/);
  assert.throws(() => parseWhatsYourLineups('<p>没有榜单</p>'), /文档不完整/);
  assert.throws(() => parseWxqWikiLineups('<html><p>目录暂不可用</p></html>'), /缺少公开总数/);
  const partialWikiPage = wikiLineupsFixture.replace(/<a class="lineup-card" href="\/lineup\/filler-3[\s\S]*$/, '');
  assert.throws(() => parseWxqWikiLineups(partialWikiPage, { tierHtml: wikiTierFixture }), /前 50 条完整性要求/);
  const wikiCardWithoutHeroes = wikiLineupsFixture.replace(
    '<div class="faces"><img title="李白(觉醒)" alt="李白"><span class="tag">木兰</span><span class="tag gold">近期飙升</span></div>',
    '<div class="faces"></div>',
  );
  assert.throws(() => parseWxqWikiLineups(wikiCardWithoutHeroes, { tierHtml: wikiTierFixture }), /缺少名称、适配棋手或阵容成员/);
  const wikiCardWithoutLord = wikiLineupsFixture.replace('棋手：嬴律 / 瑶妹', '棋手： /');
  assert.throws(() => parseWxqWikiLineups(wikiCardWithoutLord, { tierHtml: wikiTierFixture }), /缺少名称、适配棋手或阵容成员/);
  const unrecognizedVisibleCard = wikiLineups60Fixture.replace('class="lineup-card" href="/lineup/10003"', 'class="lineup-item" href="/lineup/10003"');
  assert.throws(() => parseWxqWikiLineups(unrecognizedVisibleCard, { tierHtml: wikiTierFixture }), /可见阵容详情链接 60 条与成功解析的卡片 59 条不一致/);
  assert.throws(() => parseWhatsYourCombinations(combinationsFixture, { sourceUrl: 'http://whatsyour.fun/rankings/combinations' }), /绝对 HTTPS/);
  assert.throws(() => parseWhatsYourLineups(lineupRankingsFixture, { sourceUrl: 'https://example.com/rankings/lineups' }), /同源/);
});

test('rejects nonempty ranking prefixes cut after a complete row or card', () => {
  const combinationPrefix = combinationsFixture.slice(0, combinationsFixture.indexOf('</tr>') + '</tr>'.length);
  const lineupPrefix = lineupRankingsFixture.slice(0, lineupRankingsFixture.indexOf('</section>') + '</section>'.length);
  assert.throws(() => parseWhatsYourCombinations(combinationPrefix), /文档不完整/);
  assert.throws(() => parseWhatsYourLineups(lineupPrefix), /文档不完整/);
  assert.throws(() => parseWhatsYourCombinations(combinationsFixture.replace('</tbody>', '')), /容器闭合异常/);
  assert.throws(() => parseWhatsYourLineups(lineupRankingsFixture.replace('</section>', '')), /容器闭合异常/);
});

test('checks selected SSR window counts when tail markup stops matching', () => {
  const rowMatches = [...combinationsContent.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/g)];
  const lastRow = rowMatches.at(-1)[0];
  const changedCombination = combinationsContent.replace(lastRow, lastRow.replaceAll('<tr>', '<article>').replaceAll('</tr>', '</article>'));
  assert.throws(() => parseWhatsYourCombinations(rankingDocument(changedCombination, 2)), /可见行数 1 与 SSR 声明 2 不一致/);

  const firstSection = lineupRankingsContent.match(/<section\b[^>]*>[\s\S]*?<\/section>/)[0];
  const lastSection = firstSection.replace('<span>1</span>', '<span>2</span>').replace('bg-card p-4', 'bg-card p-6');
  const changedLineups = lineupRankingsContent + lastSection;
  assert.throws(() => parseWhatsYourLineups(rankingDocument(changedLineups, 2, 'king-5000')), /可见行数 1 与 SSR 声明 2 不一致/);
  assert.throws(() => parseWhatsYourLineups(rankingDocument(lineupRankingsContent, 50, 'king-5000')), /可见行数 1 与 SSR 声明 50 不一致/);
});

test('fails closed when the current ranking SSR declaration is missing', () => {
  const missingDeclaration = combinationsFixture.replace(/<script>[\s\S]*?<\/script>/, '');
  assert.throws(() => parseWhatsYourCombinations(missingDeclaration), /缺少排行 SSR 声明/);
  const wrongWindow = combinationsFixture.replaceAll('\\"7\\"', '\\"8\\"');
  assert.throws(() => parseWhatsYourCombinations(wrongWindow), /缺少当前窗口的完整 SSR 排行声明/);
});

function publicUpdaterFixture(t, publishedDates = {}) {
  const scratchRoot = path.resolve(tmpdir());
  const root = mkdtempSync(path.join(scratchRoot, 'wxq-public-'));
  assert.equal(path.dirname(root), scratchRoot);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scripts = path.join(root, 'scripts');
  const modules = path.join(scripts, 'lib');
  const distData = path.join(root, 'site', 'dist', 'data');
  mkdirSync(modules, { recursive: true });
  mkdirSync(distData, { recursive: true });
  const updater = path.join(scripts, 'update_public_sources.mjs');
  copyFileSync(new URL('../update_public_sources.mjs', import.meta.url), updater);
  for (const file of ['public-sources.mjs', 'atomic-write.mjs']) {
    copyFileSync(new URL(file, import.meta.url), path.join(modules, file));
  }
  const output = path.join(distData, 'public-sources.js');
  const lineups = rankingDocument(lineupRankingsContent.replace('王者5000+', '王者1000-4999'), 1);
  const capturedAt = '2026-12-22T05:00:00.000Z';
  const combos = parseWhatsYourCombinations(combinationsFixture, { capturedAt });
  const ranked = parseWhatsYourLineups(lineups, { capturedAt });
  const wiki = parseWxqWikiLineups(wikiLineupsFixture, { capturedAt, tierHtml: wikiTierFixture });
  const previous = {
    capturedAt,
    meta: { whatsYour: { ...combos.meta, ...publishedDates }, wxqWiki: wiki.meta },
    whatsYour: { combinations: combos.combinations, lineups: ranked.lineups },
    wxqWiki: { lineups: wiki.lineups },
  };
  writeFileSync(output, 'export const PUBLIC_SOURCES = ' + JSON.stringify(previous) + ';\n');
  const readBytes = () => readFileSync(output);
  const readSnapshot = () => JSON.parse(readBytes().toString('utf8').match(/^export const PUBLIC_SOURCES = (.*);$/m)[1]);
  const run = (overrides = {}, keepLastGood = false) => {
    const pages = {
      [PUBLIC_SOURCE_URLS.whatsYourCombinations]: combinationsFixture,
      [PUBLIC_SOURCE_URLS.whatsYourLineups]: lineups,
      [PUBLIC_SOURCE_URLS.wxqWikiLineups]: wikiLineupsFixture,
      [PUBLIC_SOURCE_URLS.wxqWikiTier]: wikiTierFixture,
      ...overrides,
    };
    const script = [
      'process.argv.push("update_public_sources.mjs", ...' + JSON.stringify(keepLastGood ? ['--keep-last-good'] : []) + ');',
      'const pages = ' + JSON.stringify(pages) + ';',
      'globalThis.fetch = async (url) => {',
      '  const page = pages[String(url)];',
      '  return new Response(page ?? "temporarily unavailable", { status: page == null ? 503 : 200, headers: { "content-type": "text/html" } });',
      '};',
      'await import(' + JSON.stringify(pathToFileURL(updater).href) + ');',
    ].join('\n');
    return spawnSync(process.execPath, ['--input-type=module', '--eval', script], { encoding: 'utf8' });
  };
  return { previous, readBytes, readSnapshot, run };
}

test('keeps the existing output unchanged when an update receives a nonempty truncated page', (t) => {
  const { readBytes, run } = publicUpdaterFixture(t);
  const before = readBytes();
  const truncated = combinationsFixture.slice(0, combinationsFixture.indexOf('</tr>') + '</tr>'.length);
  const result = run({ [PUBLIC_SOURCE_URLS.whatsYourCombinations]: truncated });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /文档不完整/);
  assert.deepEqual(readBytes(), before);
});

test('keeps the existing output unchanged when a wiki lineup card is missing required fields', (t) => {
  const { readBytes, run } = publicUpdaterFixture(t);
  const before = readBytes();
  const malformedWiki = wikiLineupsFixture.replace(
    '<div class="faces"><img title="李白(觉醒)" alt="李白"><span class="tag">木兰</span><span class="tag gold">近期飙升</span></div>',
    '<div class="faces"></div>',
  );
  const result = run({ [PUBLIC_SOURCE_URLS.wxqWikiLineups]: malformedWiki });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /缺少名称、适配棋手或阵容成员/);
  assert.deepEqual(readBytes(), before);
});

test('can keep the last validated community snapshot while refreshing the paired public rankings', (t) => {
  const { previous, readBytes, readSnapshot, run } = publicUpdaterFixture(t, {
    snapshotDate: '2026-12-19', startDate: '2026-12-12', endDate: '2026-12-18',
  });
  const unavailable = { [PUBLIC_SOURCE_URLS.wxqWikiLineups]: null };
  const result = run(unavailable, true);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /万象棋知识库.*更新失败，沿用/);
  const after = readSnapshot();
  assert.deepEqual(after.meta.wxqWiki, previous.meta.wxqWiki);
  assert.deepEqual(after.wxqWiki, previous.wxqWiki);
  assert.equal(after.meta.whatsYour.snapshotDate, '2026-12-20');
  assert.equal(after.whatsYour.combinations.length, 2);
  assert.equal(after.whatsYour.lineups.length, 1);
  const changedBytes = readBytes();
  const repeated = run(unavailable, true);
  assert.equal(repeated.status, 0, repeated.stderr);
  assert.deepEqual(readBytes(), changedBytes);
});

test('rejects public snapshot or window date regressions and can still update the community snapshot', async (t) => {
  await t.test('older snapshot date', (subtest) => {
    const { readBytes, run } = publicUpdaterFixture(subtest, { snapshotDate: '2026-12-21' });
    const before = readBytes();
    const result = run();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /榜单日期回退/);
    assert.deepEqual(readBytes(), before);
  });
  await t.test('older window end', (subtest) => {
    const { previous, readSnapshot, run } = publicUpdaterFixture(subtest, {
      startDate: '2026-12-14', endDate: '2026-12-20',
    });
    const result = run({
      [PUBLIC_SOURCE_URLS.wxqWikiLineups]: wikiLineupsFixture.replace('无限复活木兰', '新版复活木兰'),
    }, true);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /whatsYour.fun.*更新失败，沿用.*榜单日期回退/);
    const after = readSnapshot();
    assert.deepEqual(after.meta.whatsYour, previous.meta.whatsYour);
    assert.deepEqual(after.whatsYour, previous.whatsYour);
    assert.equal(after.wxqWiki.lineups[0].name, '新版复活木兰');
  });
});

test('fetchPublicHtml retries transient transport errors with backoff and succeeds', async () => {
  const sleeps = [];
  let calls = 0;
  const html = await fetchPublicHtml('https://whatsyour.fun/rankings/lineups', {
    retryDelays: [2000, 5000],
    sleep: async (ms) => { sleeps.push(ms); },
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      if (calls === 2) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/html; charset=utf-8' }),
          text: async () => { throw new Error('socket closed'); },
        };
      }
      return new Response('<html><body>ok</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    },
  });
  assert.equal(html, '<html><body>ok</body></html>');
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [2000, 5000]);
});

test('fetchPublicHtml never retries HTTP error statuses or non-HTML responses', async () => {
  for (const response of [
    new Response('blocked', { status: 403, headers: { 'content-type': 'text/html' } }),
    new Response('rate limited', { status: 429, headers: { 'content-type': 'text/html' } }),
    new Response('server error', { status: 502, headers: { 'content-type': 'text/html' } }),
    new Response('{"ok":true}', { status: 200, headers: { 'content-type': 'application/json' } }),
  ]) {
    let calls = 0;
    const sleeps = [];
    await assert.rejects(
      () => fetchPublicHtml('https://whatsyour.fun/rankings/lineups', {
        sleep: async (ms) => { sleeps.push(ms); },
        fetchImpl: async () => { calls += 1; return response; },
      }),
      /公开页面/,
    );
    assert.equal(calls, 1);
    assert.deepEqual(sleeps, []);
  }
});

test('fetchPublicHtml fails after exhausting transient retry attempts', async () => {
  let calls = 0;
  const sleeps = [];
  await assert.rejects(
    () => fetchPublicHtml('https://wxqwiki.com/lineups', {
      attempts: 3,
      retryDelays: [100, 200],
      sleep: async (ms) => { sleeps.push(ms); },
      fetchImpl: async () => { calls += 1; throw new Error('TLS handshake timed out'); },
    }),
    /公开页面请求失败.*TLS handshake timed out/,
  );
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [100, 200]);
});
