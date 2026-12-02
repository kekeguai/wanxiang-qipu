import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export function atomicWriteFile(filePath, data, io = {}) {
  const writeFileSync = io.writeFileSync || fs.writeFileSync;
  const renameSync = io.renameSync || fs.renameSync;
  const rmSync = io.rmSync || fs.rmSync;
  const id = io.randomUUID || randomUUID;
  const pid = io.pid ?? process.pid;
  const tmpPath = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${pid}.${id()}.tmp`);

  try {
    writeFileSync(tmpPath, data, { encoding: 'utf8', flag: 'wx' });
    renameSync(tmpPath, filePath);
  } catch (e) {
    try { rmSync(tmpPath, { force: true }); } catch { /* 保留原始写入或替换错误 */ }
    throw e;
  }
}
