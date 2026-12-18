import path from 'node:path';

// Resolve a URL-derived path beneath a trusted root. A string startsWith check
// is insufficient because sibling directories can share the root prefix.
export function resolveInside(root, relativePath) {
  const base = path.resolve(root);
  const candidate = path.resolve(base, String(relativePath).replace(/^[\\/]+/, ''));
  const relative = path.relative(base, candidate);
  if (relative === '') return candidate;
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) return null;
  return candidate;
}
