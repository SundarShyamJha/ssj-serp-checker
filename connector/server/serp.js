// SSJ Serp Checker: search planning and report building for the connector.
// Regions, URLs and reports come from shared/ (the extension uses the same files);
// this file adds reassembling the page reader's numbered parts.

'use strict';

const S = require('./shared/search');
const R = require('./shared/report');
const { SerpError } = S;
const unpack = R.unpack;

const PART_RE = /^\s*SERP\|([a-z0-9]+)\|(\d+)\/(\d+)\|/;
const MAX_PARTS = 60;

/** Groups "SERP|id|n/total|..." parts by page id, checks none are missing, and unpacks each page. */
function assembleParts(parts) {
  const pages = new Map();
  const order = [];
  parts.forEach((raw, i) => {
    let s = String(raw == null ? '' : raw).trim();
    // Some tools hand the text back as a quoted JSON string: undo that first.
    if (s.startsWith('"')) {
      try {
        const v = JSON.parse(s);
        if (typeof v === 'string') s = v.trim();
      } catch (e) {
        /* leave as is */
      }
    }
    const m = PART_RE.exec(s);
    if (!m) throw new SerpError(`Part ${i + 1} does not start with "SERP|". Pass each page reader output exactly as returned.`, 'BAD_RESULT');
    const [, id, n, total] = m;
    if (Number(total) < 1 || Number(total) > MAX_PARTS || Number(n) < 1 || Number(n) > Number(total)) {
      throw new SerpError(`Part ${i + 1} has an impossible part number (${n}/${total}).`, 'BAD_RESULT');
    }
    s = s.slice(m[0].length);
    const nl = s.indexOf('\n');
    if (nl >= 0) s = s.slice(0, nl); // drop the "[N more parts...]" hint on part 1
    // Newer readers end every part with |END, so a part cut short is caught below.
    const ended = s.endsWith('|END');
    if (ended) s = s.slice(0, -4);
    if (!pages.has(id)) {
      pages.set(id, { total: Number(total), chunks: new Map(), ended: new Map() });
      order.push(id);
    }
    pages.get(id).chunks.set(Number(n), s);
    pages.get(id).ended.set(Number(n), ended);
  });
  const missing = [];
  const runs = [];
  for (const id of order) {
    const pg = pages.get(id);
    const lost = [];
    for (let n = 1; n <= pg.total; n++) if (!pg.chunks.has(n)) lost.push(n);
    if (lost.length) {
      missing.push(`page ${id}: part(s) ${lost.join(', ')} of ${pg.total}`);
      continue;
    }
    const flags = [...pg.ended.entries()];
    if (flags.some(([, e]) => e)) {
      const cut = flags.filter(([, e]) => !e).map(([k]) => k);
      if (cut.length) {
        throw new SerpError(`Part(s) ${cut.join(', ')} of page ${id} look cut off (end marker missing). Run window.__sundarSerpPart(n) again in that tab for each, then rebuild the report.`, 'TRUNCATED_PART');
      }
    }
    const joined = Array.from({ length: pg.total }, (_, k) => pg.chunks.get(k + 1)).join('');
    let packed;
    try {
      packed = JSON.parse(joined);
    } catch (e) {
      throw new SerpError(`The parts for page ${id} do not join into valid data. One part was probably changed while copying; run the page reader again on that page.`, 'BAD_RESULT');
    }
    runs.push(unpack(packed));
  }
  if (missing.length) {
    throw new SerpError(
      `Some parts are missing: ${missing.join('; ')}. In that results tab, run window.__sundarSerpPart(n) for each missing n and call build_serp_report again with all parts.`,
      'MISSING_PARTS'
    );
  }
  return runs;
}

/** All page readings from parts and/or whole results, as run objects. */
function collectRuns({ parts, results }) {
  const hasParts = Array.isArray(parts) && parts.length;
  const hasResults = Array.isArray(results) && results.length;
  return [...(hasParts ? assembleParts(parts) : []), ...(hasResults ? results.map(R.toRun) : [])];
}

function render(runs, { sections, format, region_label, checked_on, link_lists } = {}) {
  const summaries = R.summarise(runs, { sections });
  if (format === 'csv') return R.renderCsv(summaries, { checked_on });
  if (format === 'links') {
    const groups = R.renderLinks(summaries);
    if (!groups.length) return 'No links were found.';
    return groups.map((g) => `**"${g.keyword}" · ${g.label}** (${g.links.length})\n\`\`\`text\n${R.linksText(g.links)}\n\`\`\``).join('\n\n');
  }
  return R.renderMarkdown(summaries, { region_label, checked_on, link_lists });
}

function buildReport({ parts, results, sections, format, region_label, checked_on, link_lists }) {
  const runs = collectRuns({ parts, results });
  if (!runs.length) throw new SerpError('Pass every page reader output (all "SERP|..." parts) as a list in "parts".', 'BAD_INPUT');
  return render(runs, { sections, format, region_label, checked_on, link_lists });
}

const parseRun = R.toRun;

module.exports = {
  SerpError,
  SECTION_NAMES: S.SECTION_NAMES,
  resolveRegion: S.resolveRegion,
  buildSearchUrl: S.buildSearchUrl,
  planSearches: S.planSearches,
  normaliseSections: S.normaliseSections,
  countryListText: S.countryListText,
  buildReport,
  render,
  collectRuns,
  parseRun,
  assembleParts,
  unpack,
};
