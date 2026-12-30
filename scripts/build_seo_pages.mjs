// 生成首个 HTTP 响应就有正文的页面，并同步 sitemap 与 Vercel 路由。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOINDEX, PAGES, SEO, SITE, SITE_NAME, pageSchema, playSeo, routeSeo } from '../site/dist/data/seo.js';
import { ROUTES, RULES, STAGES } from '../site/dist/data/plan.js';
import { PUBLIC_SOURCES } from '../site/dist/data/public-sources.js';
import { LIVE_STATS } from '../site/dist/data/datawxq-snapshot.js';
import { renderSeoContent } from './lib/seo-content.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'site/dist');
const args = process.argv.slice(2);
const check = args.length === 1 && args[0] === '--check';
if (args.length && !check) throw new Error('用法：node scripts/build_seo_pages.mjs [--check]');
const template = readFileSync(path.join(ROOT, 'site/page.template.html'), 'utf8').replace(/\r\n/g, '\n');
const cards = JSON.parse(readFileSync(path.join(DIST, 'data/cards.json'), 'utf8'));
const cardsDate = String(cards.meta?.snapshot || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const publicDate = PUBLIC_SOURCES.meta?.whatsYour?.snapshotDate || '';
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
if (!isDate(cardsDate) || !isDate(publicDate)) throw new Error('卡池或公开榜缺少有效快照日期');

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shareImage = SITE + '/assets/og.jpg';
const shareAlt = '王者万象棋攻略 · 万象棋谱';
const preloadCompsFor = new Set(['home', 'routes', 'comps', 'rules', 'route']);
const pages = [
  { key: 'home', path: '/' },
  ...PAGES,
  ...ROUTES.flatMap((route) => [
    { key: 'route', path: '/r/' + route.id, route },
    { key: 'play', path: '/play/' + route.id, route, noindex: true },
  ]),
  { key: 'miss', path: null, noindex: true },
];

function pageHtml({ key, path: pagePath, route, noindex }) {
  const [title, description] = key === 'route' ? routeSeo(route) : key === 'play' ? playSeo(route) : SEO[key];
  const url = pagePath && esc(SITE + pagePath);
  const schema = pageSchema(key, route);
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}">`,
    ...(url ? [`<link rel="canonical" href="${url}">`] : []),
    ...(noindex ? [`<meta name="robots" content="${NOINDEX}">`] : []),
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(SITE_NAME)}">`,
    '<meta property="og:locale" content="zh_CN">',
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    ...(url ? [`<meta property="og:url" content="${url}">`] : []),
    `<meta property="og:image" content="${shareImage}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    `<meta property="og:image:alt" content="${esc(shareAlt)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${shareImage}">`,
    `<meta name="twitter:image:alt" content="${esc(shareAlt)}">`,
  ];
  if (schema) {
    const json = JSON.stringify(schema).replace(/</g, '\\u003c');
    head.push(`<script id="page-schema" type="application/ld+json">${json}</script>`);
  }
  const body = renderSeoContent({ key, route, routes: ROUTES, stages: STAGES, rules: RULES, cards, publicSources: PUBLIC_SOURCES, liveStats: LIVE_STATS });
  const replacements = {
    '<!-- page-meta -->': head.join('\n'),
    '<!-- page-preloads -->\n': preloadCompsFor.has(key) ? '<link rel="preload" href="/data/comps.json" as="fetch" crossorigin>\n' : '',
    '<!-- page-content -->': body,
    '{{brand}}': esc('公开数据 ' + publicDate),
    '{{updated}}': esc(`更新于 公开数据 ${publicDate} · 卡池 ${cardsDate}`),
  };
  return template.replace(/<!-- page-meta -->|<!-- page-preloads -->\n|<!-- page-content -->|\{\{(?:brand|updated)\}\}/g, (marker) => replacements[marker])
    .replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
}

const files = new Map(pages.map((page) => {
  const rel = page.path === null ? '404.html' : page.path === '/' ? 'index.html' : page.path.slice(1) + '/index.html';
  return [path.join(DIST, rel), pageHtml(page)];
}));
const indexed = pages.filter((page) => !page.noindex);
files.set(path.join(DIST, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + indexed.map((page) => `  <url><loc>${esc(SITE + page.path)}</loc></url>\n`).join('')
  + '</urlset>\n');

// 使用显式重写，未知路由交给托管层返回 404。
const vercelPath = path.join(ROOT, 'vercel.json');
const vercel = JSON.parse(readFileSync(vercelPath, 'utf8'));
const rewrites = pages.filter((page) => page.path && page.path !== '/').map((page) => ({
  source: page.path,
  destination: page.path + '/index.html',
}));
files.set(vercelPath, JSON.stringify({ ...vercel, rewrites }, null, 2) + '\n');

const changes = [];
for (const [file, contents] of files) {
  if (existsSync(file) && readFileSync(file, 'utf8') === contents) continue;
  changes.push(path.relative(ROOT, file));
  if (!check) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents, 'utf8');
  }
}
if (check && changes.length) {
  console.error('静态 SEO 文件未同步，请运行 npm run build:seo\n' + changes.join('\n'));
  process.exitCode = 1;
} else {
  const status = check ? '与构建输出一致' : `更新 ${changes.length} 个文件`;
  console.log(`静态页面 ${pages.length} 个 · sitemap 收录候选 ${indexed.length} 个地址 · ${status}`);
}
