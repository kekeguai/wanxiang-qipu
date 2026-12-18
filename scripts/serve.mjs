// 本地预览：静态文件 + History 路由回退（和 vercel.json、deploy/Caddyfile 的规则一致）
// node scripts/serve.mjs [port]
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveInside } from './lib/path-containment.mjs';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/dist');
const PORT = +(process.argv[2] || process.env.PORT || 4173);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
};

createServer((req, res) => {
  let rel;
  try { rel = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end('bad request'); }
  const isFile = (p) => p && existsSync(p) && statSync(p).isFile();
  let file = resolveInside(DIST, rel.endsWith('/') ? rel + 'index.html' : rel);
  let status = 200;
  // 和 vercel.json / Caddyfile 一致：先找文件，再找 <path>/index.html，都没有就 404.html 配 404。
  if (!isFile(file) && !path.extname(rel)) file = resolveInside(DIST, path.join(rel, 'index.html'));
  if (!isFile(file)) { file = path.join(DIST, '404.html'); status = 404; }
  res.writeHead(status, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}/`));