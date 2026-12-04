// Canonical variant identity and diffs for the currently displayed base roster.
const idOf = (value) => String(value?.id ?? value);

export function lineupKeyOf(ids) {
  if (!Array.isArray(ids)) throw new TypeError('lineup ids must be an array');
  return [ids.length, ...ids.map(idOf).sort()].join('|');
}

export function deriveVariantDiff(baseIds, lineupIds) {
  if (!Array.isArray(baseIds) || !Array.isArray(lineupIds)) throw new TypeError('roster ids must be arrays');
  const base = baseIds.map(idOf);
  const lineup = lineupIds.map(idOf);
  if (new Set(base).size !== base.length) throw new Error('base roster contains duplicate ids');
  if (new Set(lineup).size !== lineup.length) throw new Error('variant roster contains duplicate ids');
  const baseSet = new Set(base);
  const lineupSet = new Set(lineup);
  return {
    added: lineup.filter((id) => !baseSet.has(id)),
    removed: base.filter((id) => !lineupSet.has(id)),
  };
}
