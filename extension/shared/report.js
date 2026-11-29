// SSJ Serp Checker: turns page reader results into a ranking summary, a Markdown report,
// CSV rows and copy-ready link lists. Shared by the connector (Node) and the extension
// (browser), so Claude's report and the extension's results screen always agree.
// No libraries.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./search'));
  else root.SSJReport = factory(root.SSJSearch);
})(typeof self !== 'undefined' ? self : this, function (S) {
  'use strict';
  const { SerpError, normaliseSections, TAB_LABEL } = S;

  const WARNING_TEXT = {
    bot_check: 'Google showed a "confirm you are not a robot" check on this page.',
    consent: 'Google showed a cookie consent screen on this page.',
    aio_empty: 'An AI Overview was shown but its cited links could not be read (it may have still been loading).',
    links_hidden: 'Google hid some result links behind its own redirect (it does this when the browser is signed out of Google); those rows show the domain only.',
    nothing_read: 'No results could be read from this page (still loading, or Google changed its layout).',
  };

  const JUNK = /^(More|Read more|See more|Show more|View all|See all|\d+\+? (comments?|answers?|posts?))$/i;

  const domainOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch (e) {
      return '';
    }
  };

  /** Expands the page reader's packed format into the run object the report uses. */
  function unpack(p) {
    if (!p || typeof p !== 'object') throw new SerpError('A page reader result was empty.', 'BAD_RESULT');
    const rows = (list, withBlock) =>
      (Array.isArray(list) ? list : [])
        .filter((r) => Array.isArray(r) && !JUNK.test(String(r[0] || '').trim()))
        .map((r, i) => {
          const [title, link, block] = r;
          const hidden = typeof link === 'string' && link.startsWith('~');
          const item = { position: i + 1, title: title || '', url: hidden ? '' : link || '', domain: hidden ? link.slice(1) : domainOf(link) };
          if (hidden) item.link_hidden = true;
          if (withBlock && block) item.block = block;
          return item;
        });
    return {
      reader_version: p.v,
      status: p.s,
      keyword: typeof p.k === 'string' ? p.k : String(p.k == null ? '' : p.k),
      vertical: p.t,
      page: p.p,
      country: p.gl,
      language: p.hl,
      ads_found: p.ads || 0,
      ai_overview: { present: !!p.ai, sources: rows(p.ais) },
      organic: rows(p.o),
      people_also_ask: (Array.isArray(p.q) ? p.q : []).filter((x) => typeof x === 'string' && x.trim()),
      videos: rows(p.vi, true),
      news: rows(p.nw, true),
      forums: rows(p.fo, true),
      warnings: (Array.isArray(p.w) ? p.w : []).map((c) => WARNING_TEXT[c] || c),
      signed_in: p.si === 1 || p.si === true ? true : p.si === 0 || p.si === false ? false : null,
      google_location: typeof p.loc === 'string' ? p.loc : '',
      not_personalised: !!p.np,
      via: p.src === 'ext' ? 'extension' : 'browser',
    };
  }

  /** Accepts a run object, a packed object, or a JSON string of either. */
  function toRun(r, i) {
    let v = r;
    if (typeof v === 'string') {
      let s = v.trim();
      const first = s.indexOf('{');
      const last = s.lastIndexOf('}');
      if (first > 0 || last < s.length - 1) s = s.slice(first, last + 1);
      try {
        v = JSON.parse(s);
        if (typeof v === 'string') v = JSON.parse(v);
      } catch (e) {
        throw new SerpError(`Result ${i + 1} is not the page reader's JSON. Pass exactly what the page reader returned.`, 'BAD_RESULT');
      }
    }
    if (!v || typeof v !== 'object') throw new SerpError(`Result ${i + 1} is empty.`, 'BAD_RESULT');
    if ('v' in v && 's' in v && !('status' in v)) return unpack(v);
    return v;
  }

  function mergeList(runs, key) {
    const out = [];
    const seen = new Set();
    for (const run of runs) {
      for (const item of run[key] || []) {
        const k = item.url || `hidden:${item.domain}:${item.title}`;
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(Object.assign({}, item, { position: out.length + 1 }));
      }
    }
    return out;
  }

  const VERTICAL_ORDER = { all: 0, web: 0, videos: 1, news: 2, forums: 3 };

  /** Groups runs by keyword and works out every section in ranking order. */
  function summarise(inputRuns, opts) {
    const o = opts || {};
    const secs = normaliseSections(o.sections);
    const wantAll = secs.includes('all');
    const want = (s) => wantAll || secs.includes(s);
    const runsIn = (inputRuns || []).map(toRun);
    // If the same page was read twice (a retry), keep only the latest reading.
    const latest = new Map();
    runsIn.forEach((r) => latest.set(`${String(r.keyword).toLowerCase()}|${r.vertical}|${r.page || 1}`, r));
    const byKeyword = new Map();
    for (const run of latest.values()) {
      const kw = run.keyword || '(keyword not read)';
      if (!byKeyword.has(kw)) byKeyword.set(kw, []);
      byKeyword.get(kw).push(run);
    }
    const out = [];
    for (const [kw, list] of byKeyword) {
      list.sort((a, b) => (VERTICAL_ORDER[a.vertical] ?? 9) - (VERTICAL_ORDER[b.vertical] ?? 9) || (a.page || 1) - (b.page || 1));
      const bad = list.filter((r) => r.status === 'bot_check' || r.status === 'consent');
      const good = list.filter((r) => r.status === 'ok' || r.status === 'no_results' || r.status === 'nothing_read');
      const main = good.filter((r) => r.vertical === 'all' || r.vertical === 'web');
      const country = (good[0] && good[0].country) || (list[0] && list[0].country) || '';
      const aiRuns = main.filter((r) => r.ai_overview);
      const s = {
        keyword: kw,
        country,
        sections: secs,
        stopped: bad.length ? { status: bad[0].status, count: bad.length } : null,
        pagesRead: good.map((r) => `${TAB_LABEL[r.vertical] || r.vertical} p${r.page || 1}`),
        mainRead: main.length > 0,
        ai: {
          wanted: want('ai_overview'),
          present: aiRuns.some((r) => r.ai_overview.present),
          sources: want('ai_overview') ? mergeList(aiRuns.map((r) => ({ s: r.ai_overview.sources })), 's') : [],
        },
        organic: want('organic') ? mergeList(main, 'organic') : [],
        organicWanted: want('organic'),
        paa: want('people_also_ask')
          ? [...new Set(main.flatMap((r) => r.people_also_ask || []))].filter((q) => String(q).trim().toLowerCase() !== String(kw).trim().toLowerCase())
          : [],
        ads: main.reduce((n, r) => n + (r.ads_found || 0), 0),
        warnings: [...new Set(list.flatMap((r) => r.warnings || []))],
        versions: [...new Set(list.map((r) => r.reader_version).filter(Boolean))],
        view: viewOf(list),
      };
      for (const v of ['videos', 'news', 'forums']) {
        const tabRuns = good.filter((r) => r.vertical === v);
        s[v] = {
          wanted: want(v),
          tabAsked: secs.includes(v),
          tabRead: tabRuns.length > 0,
          tab: want(v) ? mergeList(tabRuns, v) : [],
          block: want(v) ? mergeList(main, v) : [],
        };
      }
      out.push(s);
    }
    return out;
  }

  function viewOf(list) {
    const si = [...new Set(list.map((r) => r.signed_in))];
    const locs = [...new Set(list.map((r) => r.google_location).filter(Boolean))];
    const via = [...new Set(list.map((r) => r.via || 'browser'))];
    let signed = 'not recorded';
    if (si.length === 1 && si[0] === false) signed = 'signed out of Google';
    else if (si.length === 1 && si[0] === true) signed = 'signed in to Google, personal results off';
    else if (si.includes(true) && si.includes(false)) signed = 'mixed (some pages signed in)';
    return {
      signedIn: si.length === 1 ? si[0] : null,
      signedLabel: signed,
      location: locs.join(' / '),
      notPersonalised: list.some((r) => r.not_personalised),
      via: via.length === 1 ? via[0] : 'mixed',
    };
  }

  /** Copy-ready link lists for one keyword. "all" is the All tab's organic ranking. */
  function linkLists(s) {
    const pick = (rows) => rows.map((r) => ({ position: r.position, title: r.title, url: r.url, domain: r.domain, hidden: !!r.link_hidden }));
    const both = (x) => {
      const seen = new Set();
      return pick([...x.tab, ...x.block].filter((r) => {
        const k = r.url || `hidden:${r.domain}:${r.title}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })).map((r, i) => Object.assign(r, { position: i + 1 }));
    };
    return {
      all: pick(s.organic),
      ai_overview: pick(s.ai.sources),
      videos: both(s.videos),
      news: both(s.news),
      forums: both(s.forums),
    };
  }

  const LINK_SECTION_LABEL = {
    all: 'All tab (organic results)',
    ai_overview: 'AI Overview sources',
    videos: 'Videos',
    news: 'News',
    forums: 'Forums and discussions',
  };
  const LINK_SECTIONS = Object.keys(LINK_SECTION_LABEL);

  /** Plain text, one link per line. Rows Google hid show the domain only. */
  function linksText(list) {
    return list.map((r) => r.url || r.domain).filter(Boolean).join('\n');
  }

  const esc = (s) => String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();
  const tidyTitle = (t) => String(t || '').replace(/,\s*Video,\s*watch on YouTube$/i, ' (YouTube video)').replace(/^YouTube · /, 'YouTube: ');
  /** The title to show: Google's title, or the domain when the title is only a citation mark like "1". */
  const showTitle = (r) => {
    const t = tidyTitle(r.title).trim();
    return t.length > 2 ? t : r.domain || t || 'Untitled source';
  };
  const linkCell = (r) => (r.url ? r.url : r.domain ? `${r.domain} (link hidden by Google)` : 'Link hidden by Google');

  function mdTable(headers, rows) {
    if (!rows.length) return '';
    return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)].join('\n');
  }

  /** The Markdown report Claude shows the user. */
  function renderMarkdown(summaries, opts) {
    const o = opts || {};
    const date = o.checked_on || new Date().toISOString().slice(0, 10);
    const withLinks = o.link_lists !== false;
    const blocks = [];
    const stopped = [];
    for (const s of summaries) {
      if (s.stopped) stopped.push(`"${s.keyword}": Google showed a ${s.stopped.status === 'bot_check' ? 'bot check' : 'consent screen'} on ${s.stopped.count} page(s); those pages are missing.`);
      const label = o.region_label || (s.country ? s.country.toUpperCase() : 'region not read');
      const p = [`## "${s.keyword}" · ${label} · checked ${date}`];
      const how = [`Pages read: ${s.pagesRead.join(', ') || 'none'}.`];
      how.push(`View: ${s.view.signedLabel}${s.view.via === 'extension' ? ', through the SSJ Serp Checker extension' : ''}.`);
      if (s.view.location) how.push(`Location Google used: ${s.view.location}.`);
      how.push('Personalisation off. Ads are left out of all positions.');
      p.push(how.join(' '));

      const addSection = (title, rows) => {
        if (!rows.length) return;
        p.push(`### ${title} (${rows.length})`);
        p.push(mdTable(['#', 'Title', 'Link'], rows.map((r) => [r.position, showTitle(r), linkCell(r)])));
      };
      if (s.ai.wanted) {
        if (s.ai.present && s.ai.sources.length) addSection('AI Overview, cited sources in order', s.ai.sources);
        else if (s.mainRead) p.push(s.ai.present ? '### AI Overview\nShown, but no cited links could be read.' : '### AI Overview\nNot shown for this search.');
      }
      if (s.organicWanted) {
        if (s.organic.length) addSection('Organic results, in ranking order', s.organic);
        else if (s.mainRead) p.push('### Organic results\nNone could be read.');
      }
      if (s.paa.length) {
        p.push(`### People also ask (${s.paa.length})`);
        p.push(s.paa.map((q, i) => `${i + 1}. ${q}`).join('\n'));
      }
      for (const v of ['videos', 'news', 'forums']) {
        const x = s[v];
        if (!x.wanted) continue;
        const nice = { videos: 'Videos', news: 'News', forums: 'Forums and discussions' }[v];
        if (x.tab.length) addSection(`${nice}, ${v === 'forums' ? 'Forums' : nice} tab in ranking order`, x.tab);
        if (x.block.length) addSection(`${nice} block on the main page`, x.block);
        if (!x.tab.length && !x.block.length && x.tabAsked) {
          p.push(x.tabRead ? `### ${nice}\nNo ${v} results were found on the ${v} tab.` : `### ${nice}\nThe ${v} tab was not read for this keyword, and the main page had no ${v} block.`);
        }
      }
      if (withLinks) {
        const lists = linkLists(s);
        const lines = [];
        for (const key of LINK_SECTIONS) {
          const list = lists[key];
          if (!list.length) continue;
          const hidden = list.filter((r) => r.hidden).length;
          lines.push(`**${LINK_SECTION_LABEL[key]}** (${list.length}${hidden ? `, ${hidden} shown as domain only` : ''})`);
          lines.push('```text\n' + linksText(list) + '\n```');
        }
        if (lines.length) p.push(`### Links to copy\n${lines.join('\n')}`);
      }
      const notes = [];
      if (s.ads) notes.push(`${s.ads} ad block(s) were on the page and left out.`);
      for (const w of s.warnings) notes.push(w);
      if (s.versions.length) notes.push(`Page reader version ${s.versions.join(', ')}.`);
      if (notes.length) p.push(`Notes: ${notes.join(' ')}`);
      blocks.push(p.filter(Boolean).join('\n\n'));
    }
    const head = `# Google ranking check · ${summaries.length} keyword(s)`;
    const tail = stopped.length ? `\n\n**Incomplete:** ${stopped.join(' ')} Ask the user to clear the check in the open tab, then read those pages again.` : '';
    return `${head}\n\n${blocks.join('\n\n---\n\n')}${tail}`;
  }

  /** CSV with one row per ranked item. Cells that start like a formula are escaped. */
  function renderCsv(summaries, opts) {
    const o = opts || {};
    const date = o.checked_on || new Date().toISOString().slice(0, 10);
    const rows = [['keyword', 'country', 'section', 'position', 'title', 'url', 'domain', 'checked_on']];
    for (const s of summaries) {
      const add = (key, list) => list.forEach((r) => rows.push([s.keyword, s.country, key, r.position, showTitle(r), r.url || '', r.domain || '', date]));
      if (s.ai.wanted) add('ai_overview', s.ai.sources);
      add('organic', s.organic);
      s.paa.forEach((q, i) => rows.push([s.keyword, s.country, 'people_also_ask', i + 1, q, '', '', date]));
      for (const v of ['videos', 'news', 'forums']) {
        add(`${v}_tab`, s[v].tab);
        add(`${v}_block`, s[v].block);
      }
    }
    const safe = (v) => {
      const t = String(v == null ? '' : v);
      return /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
    };
    return rows.map((row) => row.map((v) => `"${safe(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  /** Only the links, grouped by keyword and section. */
  function renderLinks(summaries, sectionsWanted) {
    const want = Array.isArray(sectionsWanted) && sectionsWanted.length ? sectionsWanted : LINK_SECTIONS;
    const out = [];
    for (const s of summaries) {
      const lists = linkLists(s);
      for (const key of want) {
        const list = lists[key] || [];
        if (!list.length) continue;
        out.push({ keyword: s.keyword, section: key, label: LINK_SECTION_LABEL[key], links: list });
      }
    }
    return out;
  }

  return { WARNING_TEXT, unpack, toRun, summarise, linkLists, linksText, renderMarkdown, renderCsv, renderLinks, LINK_SECTIONS, LINK_SECTION_LABEL, tidyTitle, showTitle };
});
