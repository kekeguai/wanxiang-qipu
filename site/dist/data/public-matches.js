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

function matchingLineupRecords(lineup, records) {
  const heroes = [...new Set(lineup.heroes || [])];
  if (!heroes.length) return [];
  return records.filter((record) => {
    if (!compatibleLords(lineup.lords, record.lords)) return false;
    const roster = new Set(record.heroes || []);
    return roster.size === heroes.length && heroes.every((hero) => roster.has(hero));
  });
}

function lineupSnapshotStats(lineup, records) {
  const matches = matchingLineupRecords(lineup, records).filter((record) => record.st != null);
  if (!matches.length || matches.some(({ st }) => !Number.isFinite(st.n) || !Number.isFinite(st.m))) return null;
  const first = matches[0];
  const fields = Object.keys(first.st);
  const consistent = matches.every((record) => record.rosterKey === first.rosterKey &&
    Object.keys(record.st).length === fields.length &&
    fields.every((field) => Object.hasOwn(record.st, field) && Object.is(record.st[field], first.st[field])));
  if (!consistent) return null;
  return {
    games: first.st.n,
    average: first.st.m,
    win: Number.isFinite(first.st.f) ? first.st.f : null,
    top3: Number.isFinite(first.st.t) ? first.st.t : null,
  };
}

export function publicLineupStats(lineup, { historyRecords = [], s2Records = [] } = {}) {
  return {
    history: lineupSnapshotStats(lineup, historyRecords),
    s2: lineupSnapshotStats(lineup, s2Records),
  };
}

// records follow caller priority. retiredHeroes accepts a Set or an array of hero names.
export function publicLineupActions(lineup, { records = [], routes = [], retiredHeroes = [] } = {}) {
  const heroes = [...new Set(lineup.heroes || [])];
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

  const matches = matchingLineupRecords(lineup, records).filter((record) => /^\d+$/.test(String(record.code ?? '')));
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
