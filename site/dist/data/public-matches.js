const RECORD_INDEX = Symbol('recordIndex');

function routeBoardSet(route) {
  return new Set(route.board.map((item) => item.h));
}

function routeSimilarity(route, heroes, board = routeBoardSet(route)) {
  const roster = new Set(heroes);
  if (!roster.has(route.carry)) return null;
  let overlap = 0;
  for (const hero of board) if (roster.has(hero)) overlap++;
  if (overlap < 5) return null;
  return overlap / (board.size + roster.size - overlap);
}

function factions(value) {
  return String(value || '').split('/').map((part) => part.trim()).filter(Boolean);
}

function compatibleLords(lords = [], otherLords = []) {
  return !lords.length || !otherLords.length || lords.some((lord) => otherLords.includes(lord));
}

function heroRosterKey(heroes) {
  if (!heroes?.length) return '';
  return [...new Set(heroes)].sort().join('\0');
}

export function indexLineupRecords(records = []) {
  const byKey = new Map();
  for (const record of records) {
    const key = heroRosterKey(record.heroes);
    if (!key) continue;
    const bucket = byKey.get(key);
    if (bucket) bucket.push(record);
    else byKey.set(key, [record]);
  }
  return { [RECORD_INDEX]: true, byKey };
}

function matchingLineupRecords(lineup, records) {
  const key = heroRosterKey(lineup.heroes);
  if (!key) return [];
  if (records && records[RECORD_INDEX]) {
    const bucket = records.byKey.get(key);
    if (!bucket) return [];
    return bucket.filter((record) => compatibleLords(lineup.lords, record.lords));
  }
  const heroes = [...new Set(lineup.heroes || [])];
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

// Pass records from a single mode, with commander names mapped to lords.
export function liveLineupStats(lineup, records = []) {
  const matches = matchingLineupRecords(lineup, records);
  if (matches.length !== 1) return null;
  const { count, avg, first, top3 } = matches[0];
  return { games: count, average: avg, win: first, top3 };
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
  const combinations = sources.whatsYour?.combinations || [];
  if (!lineups.length || !combinations.length) return rows;
  const routeLords = new Set(route.lords);
  const board = routeBoardSet(route);
  const lineupsByName = new Map();
  for (const lineup of lineups) {
    const entry = { lineup, factions: factions(lineup.faction) };
    const bucket = lineupsByName.get(lineup.name);
    if (bucket) bucket.push(entry);
    else lineupsByName.set(lineup.name, [entry]);
  }
  for (const combination of combinations) {
    if (!routeLords.has(combination.lord)) continue;
    const named = lineupsByName.get(combination.lineup);
    if (!named) continue;
    const combinationFactions = factions(combination.faction);
    if (!combinationFactions.length) continue;
    // The lineup page can list additional factions for the same named family.
    let matched = null;
    let count = 0;
    for (const candidate of named) {
      if (combinationFactions.every((faction) => candidate.factions.includes(faction))) {
        matched = candidate.lineup;
        count++;
        if (count > 1) break;
      }
    }
    if (count !== 1) continue;
    const similarity = routeSimilarity(route, matched.heroes, board);
    if (similarity === null) continue;
    rows.push({ ...combination, heroes: [...matched.heroes], lineupUrl: matched.url, similarity });
  }
  return rows.sort((a, b) => b.similarity - a.similarity || b.sharePct - a.sharePct || a.rank - b.rank);
}

export function bestRouteCombination(route, lord, sources) {
  return routeCombinations(route, sources).find((row) => row.lord === lord) || null;
}

export function routeLiveLineups(route, rows = []) {
  const routeLords = new Set(route.lords);
  const board = routeBoardSet(route);
  return rows.filter((row) => row.commanders?.some(({ name }) => routeLords.has(name)) &&
    routeSimilarity(route, row.heroes, board) !== null).sort((a, b) => b.count - a.count);
}

export function routeWikiLineups(route, sources) {
  const rows = [];
  const wikiLineups = sources.wxqWiki?.lineups || [];
  if (!wikiLineups.length) return rows;
  const routeLords = new Set(route.lords);
  const board = routeBoardSet(route);
  for (const lineup of wikiLineups) {
    if (!lineup.lords.some((lord) => routeLords.has(lord))) continue;
    const similarity = routeSimilarity(route, lineup.heroes, board);
    if (similarity === null) continue;
    rows.push({ ...lineup, similarity });
  }
  return rows.sort((a, b) => b.similarity - a.similarity || b.uses - a.uses || a.key.localeCompare(b.key));
}
