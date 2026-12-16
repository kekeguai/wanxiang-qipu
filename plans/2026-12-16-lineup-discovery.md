# Searchable lineup library — competitor-informed improvement

## Primary goal
A player who remembers a lineup name, hero, or chessmaster can quickly find matching S2 and historical lineups without confusing those two data scopes.

## Phase 0 — Documentation and competitor discovery
**How this serves the primary goal:** It grounds the change in the real library and a comparable player workflow, while preserving the site's metric definitions.

### Repository evidence
- The app is a dependency-free static ES-module site. Keep templates escaped with esc() and use delegated DOM events; do not add a framework, backend, or external request. See CLAUDE.md:19-25 and the existing card catalog search in site/dist/app.js:680-709, 1052-1105.
- site/dist/app.js:873-899 renders 11 validated S2 lineups separately from the 496-record historical library; S2 main-lineup rate and within-group variant share are distinct.
- A comp record has name, heroes, lords, st, vars; historical st may be null and missing metrics must remain missing, not become zero. See data/comps.json and README.md:112-122.
- Existing browser verification covers lineup stats, variants, copying, route links, and mobile widths in scripts/verify-ui.mjs:296-397, but not lineup discovery controls.

### Comparable-site observations (checked 2026-12-16)
| Site | Observed pattern | Relevance |
|---|---|---|
| [Tactics.tools Team Compositions](https://tactics.tools/team-compositions/all) | Current-patch comp list with filters and fields such as average place/play rate; can expand subcomps. | Makes it easier to narrow a large meta list; its TFT statistics are not interchangeable with this project's stats. |
| [TFTAcademy comp guide](https://tftacademy.com/tierlist/comps/set-19-jazz-vayne) | Curated comp guide exposes patch and last-updated context. | Keep scope/date caveats visible; do not imply the older route averages describe current builds. |
| [WXHub / same-brand lineup library](https://whatsyour.fun/comps) | Search by lineup/hero/chessmaster and filter by chessmaster, hero, and playstyle. The page identifies itself as WXHub, so it is treated as a related product reference, not an independent competitor. | Directly validates lineup discovery as a useful flow; this checkout's /comps renders 496 historical records plus current S2 records with no search/filter. |

### Allowed implementation surface
- site/dist/app.js: add a client-side search across lineup name, hero names, and chessmaster names; add a chessmaster filter and clear/no-results state. Reuse esc(), static COMPS records, existing cpCard/cpRank markup, delegated input/change events, and the card-search event pattern.
- site/dist/app.css: style the controls using existing app color/spacing tokens and responsive breakpoints.
- scripts/verify-ui.mjs: independently compute expected matches from the data fixture and test combined search/filter, clear, no-results, and preservation of S2/history boundaries.
- Regenerate site/dist/release.json only with scripts/make_release.py; never hand-edit the generated manifest.

### Anti-pattern guards
- Do not change stats, comp ranking, route recommendation, lineup membership, S2 capture scope, historical dates, or the distinction between lineup appearance rate and variant group share.
- Do not add faction/playstyle filters where historical records lack a dependable canonical field; do not infer that a missing stat is zero.
- Do not fetch data from the game or any data provider; the search is over the already-loaded static snapshot.
- Do not merge or deploy until the user explicitly asks; prepare a reviewable PR and verify it.

## Phase 1 — Implement lineup discovery controls
**How this serves the primary goal:** A player can move from a remembered hero/coach to the matching S2 or archived lineup without scanning hundreds of cards.

### What to implement
- Add one accessible search input for lineup name, hero, or chessmaster and a chessmaster select built from the already-loaded lineup records.
- Apply both filters to S2 lineup cards, historical lineup cards, and historical top-ten rows; show live counts by season/archive and a no-match message; provide a clear action.
- Keep the S2 and historical sections, date notes, metrics, copy IDs, variant details, and route links exactly as they are when unfiltered.

### Documentation/code references
- Copy the delegated input handler shape from site/dist/app.js:1102-1105; use the existing card search as the filtering precedent at site/dist/app.js:680-709.
- Add filterable data attributes in the existing cpCard and cpRank renderers: site/dist/app.js:790-840.

### Verification checklist
- Type a hero and confirm independently expected S2 and historical card matches are the only visible records.
- Select a chessmaster and verify results; combine it with text search.
- Clear filters and confirm all 11 S2 and 496 historical cards return.
- Search a nonexistent term and verify the accessible no-results state, with S2/history labels never merged.
- Confirm every historical stats/variant/code/route assertion still passes and mobile has no horizontal overflow.

### Anti-pattern guards
- Search must not alter any stats, sort order, external links, or route/main-number semantics.
- Every data-derived string inserted into markup must go through esc().
- Keep filters ephemeral in the current page; do not add URL/storage persistence or expensive libraries.

## Phase 2 — Full verification and reviewable delivery
**How this serves the primary goal:** It proves the new lookup works in the real static UI and that existing data/trust boundaries remain unchanged.

### Verification
- Run node scripts/verify-site.mjs, the real Chrome node scripts/verify-ui.mjs (use the installed Chrome path when needed), and node copilot/test/run.mjs --replay via npm test.
- Run py -X utf8 -I -S scripts/make_release.py then py -X utf8 -I -S scripts/verify_release.py; check git diff --check.
- Compare protected data sources (data/comps.json, data/s2-comps.json, data/plan.js, generated facts/cards) against the base commit; verify only UI/tests/release metadata and the comparison plan changed.
- Review the final diff and open a PR. Do not merge or deploy without explicit approval.

### Anti-pattern guards
- No manual edits to release.json; no build that rewrites lineup/facts/cards data; no unsupported claims that the sample represents a full leaderboard.

## Explicit non-goals
- No new match data or game-provider integration.
- No recommendation scoring, route tier changes, lineup simulator, comp authoring, pagination, or virtual scrolling.
- No cloning competitor visuals, copy, datasets, or source code.
- No production deployment in this request without approval.
