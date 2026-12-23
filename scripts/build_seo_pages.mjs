// 给每个可索引路由生成独立的静态 HTML。
//
// 为什么需要：站点是 SPA，vercel.json / Caddyfile 把非静态路径都回退到 index.html。
// index.html 里写死了 <link rel="canonical" href="https://wxq.007.al/">，
// 于是 /comps、/routes、/r/<id> 在 Google 首抓时全都声明「我是首页的备用页」，
// 被 Search Console 判成「备用网页（有适当的规范标记）」而不收录。
// app.js 运行时会改 canonical，但那要等 JS 执行，首抓看不到。
//
// 这个脚本按 site/dist/data/seo.js 生成 <route>/index.html，各带自己的 canonical /
// title / description / og:*，并重写 sitemap.xml。
//
//   node scripts/build_seo_pages.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'site', 'dist');
const load = (p) => import(pathToFileURL(p).href);
const { SITE, SEO, PAGES, routeSeo, playSeo } = await load(path.join(DIST, 'data', 'seo.js'));
const { ROUTES } = await load(path.join(DIST, 'data', 'plan.js'));
const comps = JSON.parse(readFileSync(path.join(DIST, 'data', 'comps.json'), 'utf8'));
const cards = JSON.parse(readFileSync(path.join(DIST, 'data', 'cards.json'), 'utf8'));
const { PUBLIC_SOURCES } = await load(path.join(DIST, 'data', 'public-sources.js'));
const statsDate = String(comps.currentSeason?.meta?.statsFetchedAt || comps.meta?.statsFetchedAt || '').slice(0, 10);
const cardSnapshot = String(cards.meta?.snapshot || '');
const cardsDate = /^\d{8}$/.test(cardSnapshot) ? cardSnapshot.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3') : '';
if (!/^\d{4}-\d{2}-\d{2}$/.test(statsDate) || !cardsDate) {
  console.error('数据元数据缺少有效更新日期');
  process.exit(1);
}
const publicDate = String(PUBLIC_SOURCES.meta?.whatsYour?.snapshotDate || '');
if (!/^\d{4}-\d{2}-\d{2}$/.test(publicDate)) {
  console.error('公开来源快照缺少有效日期');
  process.exit(1);
}
const updateText = `更新于 公开数据 ${publicDate} · 卡池 ${cardsDate}`;
const brandLabel = `公开数据 ${publicDate}`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let template = readFileSync(path.join(DIST, 'index.html'), 'utf8');
const footerDate = /更新于 [^<]*/;
if (!footerDate.test(template)) {
  console.error('index.html 缺少页脚更新日期');
  process.exit(1);
}
template = template.replace(footerDate, updateText);

const brand = /(<a class="brand" href="\/">万象棋谱<small>)[^<]*(<\/small><\/a>)/;
if (!brand.test(template)) {
  console.error('index.html 缺少品牌版本副标题');
  process.exit(1);
}
template = template.replace(brand, `$1${brandLabel}$2`);
writeFileSync(path.join(DIST, 'index.html'), template, 'utf8');

// 模板里必须是首页自指的 canonical，否则说明有人在 index.html 里写错了。
if (!template.includes('<link rel="canonical" href="' + SITE + '/">')) {
  console.error('index.html 的 canonical 不是 ' + SITE + '/，先修模板再生成');
  process.exit(1);
}

// 按 SEO 元组生成一份 HTML（在模板上替换 head 里的 7 个字段）。
function pageHtml(url, [title, desc], { noindex = false, preloadComps = true } = {}) {
  let html = template;
  if (!preloadComps) html = html.replace(/<link rel="preload" href="\/data\/comps\.json"[^>]*>\r?\n/, '');
  const sub = (re, value) => {
    if (!re.test(html)) { console.error('模板缺字段: ' + re); process.exit(1); }
    html = html.replace(re, (m) => m.replace(/(content|href)="[^"]*"/, (attr) => attr.replace(/"[^"]*"$/, '"' + esc(value) + '"')));
  };
  html = html.replace(/<title>[\s\S]*?<\/title>/, '<title>' + esc(title) + '</title>');
  sub(/<meta name="description" content="[^"]*">/, desc);
  sub(/<link rel="canonical" href="[^"]*">/, url);
  sub(/<meta property="og:title" content="[^"]*">/, title);
  sub(/<meta property="og:description" content="[^"]*">/, desc);
  sub(/<meta property="og:url" content="[^"]*">/, url);
  sub(/<meta name="twitter:title" content="[^"]*">/, title);
  sub(/<meta name="twitter:description" content="[^"]*">/, desc);
  if (noindex) html = html.replace('</head>', '<meta name="robots" content="noindex">\n</head>');
  return html;
}

const written = [];
const write = (rel, html) => {
  const dir = path.dirname(path.join(DIST, rel));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(DIST, rel), html, 'utf8');
  written.push(rel);
};

// 1) 五个固定页
const COMPS_PAGES = new Set(['routes', 'comps', 'rules']);
for (const p of PAGES) {
  const meta = SEO[p.key];
  if (!meta) { console.error(`seo.js 里没有 ${p.key}`); process.exit(1); }
  write(path.join(p.path.slice(1), 'index.html'), pageHtml(SITE + p.path, meta, { preloadComps: COMPS_PAGES.has(p.key) }));
}

// 2) 路线详情与对局页（id 来自 plan.js，新增路线会自动带上）
for (const r of ROUTES) {
  write(path.join('r', r.id, 'index.html'), pageHtml(`${SITE}/r/${r.id}`, routeSeo(r.name), { preloadComps: true }));
  write(path.join('play', r.id, 'index.html'), pageHtml(
    `${SITE}/play/${r.id}`,
    playSeo(r.name),
    { preloadComps: false },
  ));
}

// 3) 404：不索引、不带 canonical，交给 Vercel 的 404.html 约定（返回 404 状态码）
write('404.html', pageHtml(SITE + '/', SEO.miss, { noindex: true, preloadComps: false }).replace(/ ?<link rel="canonical"[^>]*>/, ''));

// 4) sitemap：只列规范地址，不列 404
const urls = [
  { loc: `${SITE}/`, priority: '1.0' },
  ...PAGES.map((p) => ({ loc: SITE + p.path, priority: p.priority })),
  ...ROUTES.map((r) => ({ loc: `${SITE}/r/${r.id}`, priority: '0.7' })),
  ...ROUTES.map((r) => ({ loc: `${SITE}/play/${r.id}`, priority: '0.5' })),
];
const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n'
  + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + urls.map((u) => `  <url>\n    <loc>${esc(u.loc)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>${u.priority}</priority>\n  </url>\n`).join('')
  + '</urlset>\n';
writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap, 'utf8');

// 5) 同步 vercel.json 的 rewrites：显式列出每个路由，不用捕获组（$1 回填在静态部署上不保证可用）。
//    未列到的路径不匹配任何 rewrite，落到 404.html，由 Vercel 返回 404。
const vercelPath = path.join(ROOT, 'vercel.json');
if (existsSync(vercelPath)) {
  const vercel = JSON.parse(readFileSync(vercelPath, 'utf8'));
  const rewrites = [
    ...PAGES.map((x) => ({ source: x.path, destination: x.path + '/index.html' })),
    ...ROUTES.flatMap((r) => [
      { source: '/r/' + r.id, destination: '/r/' + r.id + '/index.html' },
      { source: '/play/' + r.id, destination: '/play/' + r.id + '/index.html' },
    ]),
  ];
  const next = JSON.stringify({ ...vercel, rewrites }, null, 2) + '\n';
  if (readFileSync(vercelPath, 'utf8') !== next) {
    writeFileSync(vercelPath, next, 'utf8');
    console.log('vercel.json rewrites 同步为 ' + rewrites.length + ' 条');
  }
}

console.log(`生成 ${written.length} 个静态页 + sitemap.xml（${urls.length} 个地址）`);
for (const w of written) console.log('  ' + w);
