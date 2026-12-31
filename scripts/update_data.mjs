import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DIST = new URL('../site/dist/', import.meta.url);
const USAGE = '用法 npm run update:data -- [--in <本地快照目录>] [--preserve-grand-prix] [--skip-public]';
const PYTHON = process.env.WXQ_PYTHON || (process.platform === 'win32' ? 'py' : 'python3');
const PYTHON_ARGS = !process.env.WXQ_PYTHON && process.platform === 'win32' ? ['-3'] : [];

function run(label, command, args) {
  console.log(`\n${label}`);
  const { error, status, signal } = spawnSync(command, args, {
    cwd: ROOT,
    env: { ...process.env, PYTHONUTF8: process.env.PYTHONUTF8 || '1' },
    stdio: 'inherit',
    windowsHide: true,
  });
  if (error) throw new Error(`${label}无法启动（${command}）：${error.message}`);
  if (status !== 0) throw new Error(`${label}失败（${signal || `退出码 ${status}`}）`);
}

const node = (label, script, ...args) => run(label, process.execPath, ['scripts/' + script, ...args]);
const python = (label, ...args) => run(label, PYTHON, [...PYTHON_ARGS, ...args]);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function commanderVersion(dir, file) {
  const version = readJson(path.join(dir, file))?.filters?.version;
  if (typeof version !== 'string' || !/^v\d{6}$/.test(version)) {
    throw new Error(`${file} 缺少有效的棋手榜 filters.version（vYYMMDD）`);
  }
  return version;
}

function importArgs(input, preserveGrandPrix) {
  const dir = path.resolve(ROOT, input);
  const version = commanderVersion(dir, 'meta_commanders.json');
  if (!preserveGrandPrix) {
    const grandPrixVersion = commanderVersion(dir, 'meta_commanders-万象大赛.json');
    if (version !== grandPrixVersion) {
      throw new Error(`两份棋手榜卡池版本不一致（巅峰赛 ${version}，万象大赛 ${grandPrixVersion}）`);
    }
  }
  return ['--in', dir, '--version', version, preserveGrandPrix ? '--preserve-grand-prix' : '--include-grand-prix'];
}

async function update(values) {
  const preserveGrandPrix = values['preserve-grand-prix'];
  const localArgs = values.in ? importArgs(values.in, preserveGrandPrix) : null;
  python('检查 Python', '--version');
  if (localArgs) node('导入本地实测数据', 'import_datawxq.mjs', ...localArgs);
  if (values['skip-public']) {
    console.log('使用现有公开榜与社区榜快照');
  } else {
    node('刷新公开榜与社区榜', 'update_public_sources.mjs', '--keep-last-good');
  }

  node('生成路线数据', 'build_facts.mjs');
  node('生成阵容数据', 'build_comps_site.mjs');
  node('生成静态页面与 sitemap', 'build_seo_pages.mjs');
  node('同步 README', 'sync_readme.mjs');
  node('校验源数据', 'validate.mjs');
  node('校验站点数据与静态页面', 'verify-site.mjs');
  node('校验 README', 'sync_readme.mjs', '--check');
  python('生成发布清单和压缩包', 'scripts/make_release.py');
  python('校验发布清单', 'scripts/verify_release.py');

  const { LIVE_STATS } = await import(new URL('data/datawxq-snapshot.js', DIST));
  const { PUBLIC_SOURCES } = await import(new URL('data/public-sources.js', DIST));
  const cards = readJson(new URL('data/cards.json', DIST));
  const release = readJson(new URL('release.json', DIST));
  const { peak, grandPrix } = LIVE_STATS.meta;
  const { whatsYour, wxqWiki } = PUBLIC_SOURCES.meta;
  const peakStatus = localArgs ? '导入' : '沿用';
  const grandPrixStatus = localArgs && !preserveGrandPrix ? '导入' : '沿用';
  console.log(`\n发布校验通过 · ${release.release} · 卡池 ${cards.meta.snapshot}`);
  console.log(`巅峰赛 ${peakStatus} ${peak.snapshotDate} · ${peak.collectedCount} 套、${peak.variantsTotal} 条变阵`);
  console.log(`万象大赛 ${grandPrixStatus} ${grandPrix.snapshotDate} · ${grandPrix.collectedCount} 套、${grandPrix.variantsTotal} 条变阵`);
  console.log(`公开榜 ${whatsYour.snapshotDate} · ${whatsYour.combinationCount} 个组合、${whatsYour.lineupCount} 套阵容`);
  console.log(`社区榜采集日 ${wxqWiki.capturedAt.slice(0, 10)} · ${wxqWiki.collectedLineupCount}/${wxqWiki.lineupCount} 条`);
}

let values;
try {
  ({ values } = parseArgs({ options: {
    in: { type: 'string' },
    'preserve-grand-prix': { type: 'boolean' },
    'skip-public': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } }));
  if (values.in !== undefined && !values.in.trim()) throw new Error('--in 需要本地快照目录');
  if (values['preserve-grand-prix'] && !values.in) throw new Error('--preserve-grand-prix 需要同时提供 --in');
} catch (error) {
  console.error(error.message);
  console.error(USAGE);
  process.exitCode = 2;
}

if (!process.exitCode && values.help) {
  console.log(USAGE);
} else if (!process.exitCode) {
  try {
    await update(values);
  } catch (error) {
    console.error(`数据更新中止：${error.message}`);
    process.exitCode = 1;
  }
}
