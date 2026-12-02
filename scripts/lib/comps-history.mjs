import fs from 'node:fs';

export function readPreviousComps(filePath, readFileSync = fs.readFileSync) {
  let doc;
  try {
    doc = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error(`读不到或解析失败的现有输出: ${e.message}`, { cause: e });
  }

  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !Array.isArray(doc.records)) {
    throw new Error('结构无效的现有输出: 顶层必须是对象且 records 必须是数组');
  }
  for (const [i, record] of doc.records.entries()) {
    const heroes = record?.heroList;
    if (!record || typeof record !== 'object' || Array.isArray(record) || !Array.isArray(heroes) || heroes.length === 0 ||
        heroes.some((hero) => !hero || typeof hero !== 'object' || Array.isArray(hero) || !Number.isInteger(hero.id))) {
      throw new Error(`结构无效的现有输出: records[${i}].heroList 必须是含整数 id 的非空数组`);
    }
  }
  return doc;
}
