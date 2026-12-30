function isSnapshotDate(value) {
  if (typeof value !== 'string' || !/^\d{8}$/.test(value)) return false;
  const day = value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

// Verification is responsible for checking each returned ID against the current pool.
export function checkPeakCommanderCoverage({
  cardSnapshot, currentSnapshot, count, cardCount, minimumCount, cardCountAtImport,
}) {
  if (!isSnapshotDate(cardSnapshot) || !isSnapshotDate(currentSnapshot)) {
    return { error: '实测数据或当前卡池缺少有效的快照日期，请核对 cardSnapshot 和 cards.json 的 meta.snapshot' };
  }
  if (cardSnapshot > currentSnapshot) {
    return { error: `实测卡池 ${cardSnapshot} 晚于当前卡池 ${currentSnapshot}，请更新卡池或重新导入对应的实测快照` };
  }

  const hasMinimumCount = Number.isSafeInteger(minimumCount) && minimumCount > 0;
  if (minimumCount !== null && minimumCount !== undefined && !hasMinimumCount) {
    return { error: '实测巅峰赛棋手最低场次口径无效' };
  }

  if (cardCountAtImport !== null && cardCountAtImport !== undefined) {
    if (!Number.isSafeInteger(cardCountAtImport) || cardCountAtImport <= 0) {
      return { error: '实测巅峰赛导入时记录的官方棋手数无效，请重新导入棋手快照' };
    }
    if (cardCount > cardCountAtImport) {
      if (count > cardCountAtImport) {
        return { error: `实测巅峰赛收录 ${count} 位棋手，超过导入时卡池记录的 ${cardCountAtImport} 位，请重新导入` };
      }
    } else if (cardCountAtImport !== cardCount) {
      return { error: `实测巅峰赛导入时记录 ${cardCountAtImport} 位棋手，与当前卡池 ${currentSnapshot} 的 ${cardCount} 位不符；请核对导入版本并重新导入` };
    }
  }

  if (count > cardCount) {
    return { error: `实测巅峰赛棋手数 ${count} 超过当前卡池 ${currentSnapshot} 的 ${cardCount} 位` };
  }
  if (hasMinimumCount || count === cardCount) return {};

  const hasImportCoverageProof = Number.isSafeInteger(cardCountAtImport) &&
    cardSnapshot < currentSnapshot && cardCountAtImport === count && cardCount > cardCountAtImport;
  if (hasImportCoverageProof) {
    return {
      notice: `实测巅峰赛快照使用卡池 ${cardSnapshot}，导入时已核验 ${count} 位棋手。当前卡池 ${currentSnapshot} 有 ${cardCount} 位棋手。需要最新全量棋手数据时，请重新导出并导入对应的实测快照。`,
    };
  }

  const proofDetail = cardSnapshot < currentSnapshot
    ? '旧快照缺少与导入时核验棋手数相符的覆盖证明'
    : '当前版本快照未覆盖全部棋手';
  return {
    error: `实测巅峰赛棋手数 ${count} 与卡池 ${currentSnapshot} 的 ${cardCount} 位不符，${proofDetail}。请重新导入完整快照，或确认查询使用了场次筛选。`,
  };
}
