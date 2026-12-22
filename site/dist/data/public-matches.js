function routeSimilarity(route, heroes) {
  const roster = new Set(heroes);
  if (!roster.has(route.carry)) return null;
  const board = new Set(route.board.map((item) => item.h));
  const overlap = [...board].filter((hero) => roster.has(hero)).length;
  if (overlap < 5) return null;
  return overlap / (board.size + roster.size - overlap);
}

function factions(value) {
  return String(value || '').split('/').map((part) => part.trim()).filter(Boolean);
}

function compatibleLords(lords = [], otherLords = []) {
  return !lords.length || !otherLords.length || lords.some((lord) => otherLords.includes(lord));
}

// records follow caller priority. retiredHeroes accepts a Set or an array of hero names.
export function publicLineupActions(lineup, { records = [], routes = [], retiredHeroes = [] } = {}) {
  const heroes = [...new Set(lineup.heroes || [])];
  const roster = new Set(heroes);
  const lords = lineup.lords || [];
  const retiredRoster = retiredHeroes instanceof Set ? retiredHeroes : new Set(retiredHeroes);
  const retired = heroes.some((hero) => retiredRoster.has(hero));
  let sourceUrl = null;
  let sourceId = null;
  try {
    const url = new URL(lineup.url);
    if (url.protocol === 'https:') {
      sourceUrl = lineup.url;
      sourceId = url.pathname.split('/').filter(Boolean).at(-1);
    }
  } catch {}

  const matches = heroes.length ? records.filter((record) => {
    if (!/^\d+$/.test(String(record.code ?? '')) || !compatibleLords(lords, record.lords)) return false;
    const recordRoster = new Set(record.heroes || []);
    return recordRoster.size === roster.size && heroes.every((hero) => recordRoster.has(hero));
  }) : [];
  const record = matches.find((item) => String(item.code) === String(lineup.key) || String(item.code) === sourceId) || matches[0];

  let route = null;
  let similarity = 0;
  if (!retired) {
    for (const candidate of routes) {
      if (!compatibleLords(lords, candidate.lords)) continue;
      const score = routeSimilarity(candidate, heroes);
      if (score !== null && score > similarity) {
        route = candidate;
        similarity = score;
      }
    }
  }
  return {
    code: record ? String(record.code) : null,
    retired,
    route,
    guideUrl: route ? `/r/${route.id}` : sourceUrl,
  };
}

export function routeCombinations(route, sources) {
  const rows = [];
  const lineups = sources.whatsYour?.lineups || [];
  for (const combination of sources.whatsYour?.combinations || []) {
    if (!route.lords.includes(combination.lord)) continue;
    const combinationFactions = factions(combination.faction);
    if (!combinationFactions.length) continue;
    // The lineup page can list additional factions for the same named family.
    const candidates = lineups.filter((lineup) => lineup.name === combination.lineup &&
      combinationFactions.every((faction) => factions(lineup.faction).includes(faction)));
    if (candidates.length !== 1) continue;
    const lineup = candidates[0];
    const similarity = routeSimilarity(route, lineup.heroes);
    if (similarity === null) continue;
    rows.push({ ...combination, heroes: [...lineup.heroes], lineupUrl: lineup.url, similarity });
  }
  return rows.sort((a, b) => b.similarity - a.similarity || b.sharePct - a.sharePct || a.rank - b.rank);
}

export function bestRouteCombination(route, lord, sources) {
  return routeCombinations(route, sources).find((row) => row.lord === lord) || null;
}

export function routeWikiLineups(route, sources) {
  const rows = [];
  for (const lineup of sources.wxqWiki?.lineups || []) {
    if (!lineup.lords.some((lord) => route.lords.includes(lord))) continue;
    const similarity = routeSimilarity(route, lineup.heroes);
    if (similarity === null) continue;
    rows.push({ ...lineup, similarity });
  }
  return rows.sort((a, b) => b.similarity - a.similarity || b.uses - a.uses || a.key.localeCompare(b.key));
}
