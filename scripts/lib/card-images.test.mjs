import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateCardImages } from './card-images.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wx-card-images-'));
try {
  const files = new Set(['h.webp', 'h-art.webp', 'e.webp', 'q.webp', 't.webp', 'l.webp', 'l-art.webp']);
  const cards = {
    heroes: [{ id: 1, name: '英雄', img: 'h.webp', art: 'h-art.webp' }],
    effects: [{ id: 2, name: '效果', img: 'e.webp' }],
    equipment: [{ id: 3, name: '装备', img: 'q.webp' }],
    talents: [{ id: 4, name: '天赋', img: 't.webp' }],
    lords: [{ id: 5, name: '棋手', img: 'l.webp', art: 'l-art.webp' }],
  };
  for (const file of files) fs.writeFileSync(path.join(root, file), 'fixture');
  const exists = (p) => files.has(p) && fs.existsSync(path.join(root, p));

  assert.deepEqual(validateCardImages(cards, exists), []);
  for (const [section, field] of [['heroes', 'img'], ['heroes', 'art'], ['effects', 'img'], ['equipment', 'img'], ['talents', 'img'], ['lords', 'img'], ['lords', 'art']]) {
    for (const value of ['', null, undefined]) {
      const broken = structuredClone(cards);
      if (value === undefined) delete broken[section][0][field];
      else broken[section][0][field] = value;
      assert.ok(validateCardImages(broken, exists).some((message) => message.includes(`${section}[0]`) && message.includes(`.${field}: 图片路径为空`)), `${section}.${field} must reject ${value}`);
    }
  }

  for (const [section, field] of [['heroes', 'img'], ['heroes', 'art'], ['effects', 'img'], ['equipment', 'img'], ['talents', 'img'], ['lords', 'img'], ['lords', 'art']]) {
    const missingFile = structuredClone(cards);
    missingFile[section][0][field] = 'missing.webp';
    assert.ok(validateCardImages(missingFile, exists).some((message) => message.includes(`${section}[0]`) && message.includes(`.${field}: 缺文件 missing.webp`)), `${section}.${field} must reject missing files`);
  }

  for (const section of ['heroes', 'effects', 'equipment', 'talents', 'lords']) {
    const broken = structuredClone(cards);
    broken[section] = null;
    assert.ok(validateCardImages(broken, exists).some((message) => message.startsWith(`${section}: 必须是数组`)));
  }
  console.log('PASS all card sections require valid image paths');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
