// 热门回顾只用已匹配过的 S2 详情，不回填历史阵容或顶尖棋手榜单。
export function s2PopularLineups(comps) {
  const current = comps?.currentSeason;
  if (current?.meta?.season !== 'S2' || current.meta.statsScope !== 'allPlayers') return [];
  return (current.records ?? [])
    .filter((r) => Number.isFinite(r.st?.a))
    .sort((a, b) => b.st.a - a.st.a || b.st.n - a.st.n || a.rosterKey.localeCompare(b.rosterKey, 'en'))
    .slice(0, 6);
}

export const popularRate = (rate) => (rate * 100).toFixed(2) + '%';
