// SSJ Serp Checker: page reader. Shared by the connector and the extension.
//
// It reads a Google results page the user's own browser already loaded. The only thing it
// clicks is the AI Overview's own "Show more" button, to reveal its sources. No extra
// requests, no result links, no bot-check bypass.
//
// Two ways it runs:
//   ssjReadPage('parts')  : Claude runs it with the browser's JavaScript tool. The result is
//                           packed and handed back in numbered parts of about 800 characters,
//                           because that tool returns at most about 1,000 characters per call.
//   ssjReadPage('object') : the SSJ Serp Checker extension runs it in its search tab and gets
//                           the whole result at once.
//
// Signed in, Google links every result straight to its page. Signed out, Google hides result
// links behind its own redirect (google.com/goto). Those are filled in from what the page
// itself carries: YouTube video ids, and the source links Google embeds for its AI Overview.
//
// Links come back clean (domain + path, no query strings). YouTube watch links become
// https://youtu.be/<id>. Google scrambles its class names, so everything here keys on page
// structure: headings, link + title pairs, data attributes and the results area (#rso).

async function ssjReadPage(mode) {

  const VERSION = '1.3.0';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const params = new URLSearchParams(location.search);
  const textOf = (el, max = 160) => (el ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const out = {
    reader_version: VERSION,
    status: 'ok',
    keyword: params.get('q') || '',
    vertical: 'all',
    page: Math.floor((parseInt(params.get('start') || '0', 10) || 0) / 10) + 1,
    country: (params.get('gl') || '').toLowerCase(),
    language: (params.get('hl') || '').toLowerCase(),
    ai_overview: { present: false, sources: [] },
    organic: [],
    ads_found: 0,
    people_also_ask: [],
    videos: [],
    news: [],
    forums: [],
    warnings: [],
  };


  // ---------- Hand the result back in parts ----------
  // The browser tool returns at most about 1,000 characters per call, so the result is packed
  // compactly, kept in the tab, and handed back in numbered parts tagged with a page id.
  // Part 1 is returned now; parts 2..N come from window.__sundarSerpPart(n).
  // ---------- What Google says about this view (signed in or out, location used) ----------
  const viewMeta = () => {
    const meta = { si: null, loc: '', np: 0 };
    try {
      if (document.querySelector('a[aria-label^="Google Account"], a[href*="SignOutOptions"]')) meta.si = 1;
      else if (document.querySelector('a[href*="accounts.google.com"][href*="ServiceLogin"], a[href*="accounts.google.com"][href*="signin"]')) meta.si = 0;
      const foot = document.querySelector('#footcnt') || document.querySelector('[role="contentinfo"]') || document.querySelector('footer');
      const footText = foot ? textOf(foot, 600) : '';
      meta.np = /not personali[sz]ed/i.test(footText) ? 1 : 0;
      // The location this search asked for is inside the uule code; check Google's footer shows it.
      let wanted = [];
      // Read uule raw: URLSearchParams would turn its literal '+' into a space.
      const m = /[?&]uule=([^&#]*)/.exec(location.search);
      const u = m ? decodeURIComponent(m[1]) : '';
      if (u.startsWith('w+')) {
        const raw = atob(u.slice(2).replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
        const lenBytes = bytes[5] > 127 ? 2 : 1;
        const name = new TextDecoder().decode(bytes.slice(5 + lenBytes));
        const bits = name.split(',').map((x) => x.trim()).filter(Boolean);
        wanted = [bits[0], bits[bits.length - 1]].filter(Boolean);
      }
      const hit = wanted.find((w) => footText.toLowerCase().includes(w.toLowerCase()));
      if (hit) meta.loc = hit;
      else if (foot) {
        const SKIP = /personali[sz]ed|ip address|update|learn more|help|privacy|terms|feedback|settings|based on|places|precise|location|google|dark theme/i;
        const cand = [...foot.querySelectorAll('span')].map((e) => textOf(e, 70)).find((t) => t.length >= 2 && t.length <= 60 && !SKIP.test(t) && /^[^\d|•·]+$/.test(t));
        meta.loc = cand || '';
      }
    } catch (e) {
      /* the view note is optional */
    }
    return meta;
  };

  // ---------- Hand the result back ----------
  const finish = (o) => {
    const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const row = (r) => [cut(r.title, 90), r.link_hidden ? `~${r.domain}` : r.url];
    const rowB = (r) => [cut(r.title, 90), r.link_hidden ? `~${r.domain}` : r.url, cut(r.block, 30)];
    const codes = [];
    for (const w of o.warnings) {
      if (/robot/.test(w)) codes.push('bot_check');
      else if (/consent/.test(w)) codes.push('consent');
      else if (/AI Overview heading found/.test(w)) codes.push('aio_empty');
      else if (/encrypted/.test(w)) codes.push('links_hidden');
      else if (/No results could be read/.test(w)) codes.push('nothing_read');
    }
    const view = viewMeta();
    const obj = {
      v: o.reader_version, s: o.status, k: o.keyword, t: o.vertical, p: o.page, gl: o.country, hl: o.language,
      ads: o.ads_found, ai: o.ai_overview.present ? 1 : 0, ais: o.ai_overview.sources.map(row), o: o.organic.map(row),
      q: o.people_also_ask.map((x) => cut(x, 120)), vi: o.videos.map(rowB), nw: o.news.map(rowB), fo: o.forums.map(rowB), w: codes,
      si: view.si, loc: cut(view.loc, 60), np: view.np,
    };

    if (mode === 'object') {
      // The extension gets everything at once, plus the hidden links so it can look them up.
      obj.src = 'ext';
      const hidden = [];
      const lists = { ais: o.ai_overview.sources, o: o.organic, vi: o.videos, nw: o.news, fo: o.forums };
      for (const key of Object.keys(lists)) {
        lists[key].forEach((r, i) => {
          if (r.link_hidden && r.href) hidden.push({ key, i, href: r.href });
        });
      }
      return { packed: obj, hidden, page_url: location.href };
    }

    // Claude's browser tool returns at most about 1,000 characters per call, so the result is
    // kept in the tab and handed back in numbered parts tagged with a page id.
    // Part 1 is returned now; parts 2..N come from window.__sundarSerpPart(n).
    const packed = JSON.stringify(obj);
    // Non-ASCII is escaped so every part is plain ASCII and the size limit holds.
    const ascii = packed.replace(/[\u007f-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
    const id = Math.random().toString(36).slice(2, 8);
    const size = 800;
    const chunks = [];
    for (let i = 0; i < ascii.length; i += size) chunks.push(ascii.slice(i, i + size));
    if (!chunks.length) chunks.push('');
    const total = chunks.length;
    // Each part ends with |END so a part cut short by the browser tool is detected.
    window.__sundarSerp = { id, chunks, total };
    window.__sundarSerpPart = (n) => {
      const r = window.__sundarSerp;
      if (!r || n < 1 || n > r.total) return 'SERP_ERROR no such part';
      return `SERP|${r.id}|${n}/${r.total}|${r.chunks[n - 1]}|END`;
    };
    const head = window.__sundarSerpPart(1);
    return total > 1 ? `${head}\n[${total - 1} more part(s): run window.__sundarSerpPart(2) up to window.__sundarSerpPart(${total})]` : head;
  };

  // Google's tab codes: older numbers (udm=7) and the newer names its own tab links use (udm=vids).
  const udm = params.get('udm');
  const tbm = params.get('tbm');
  if (udm === '7' || udm === 'vids' || tbm === 'vid') out.vertical = 'videos';
  else if (udm === '18' || udm === 'forums') out.vertical = 'forums';
  else if (tbm === 'nws' || udm === 'news') out.vertical = 'news';
  else if (udm === '14' || udm === 'web') out.vertical = 'web';

  // ---------- Stop early on a bot check or consent screen ----------
  const bodyStart = textOf(document.body, 6000);
  if (
    location.pathname.startsWith('/sorry') ||
    document.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"]') ||
    /unusual traffic from your computer network|not a robot/i.test(bodyStart)
  ) {
    out.status = 'bot_check';
    out.warnings.push('Google is showing a "confirm you are not a robot" check. Ask the user to complete it in the open tab, then run the reader again.');
    return finish(out);
  }
  if (location.hostname.startsWith('consent.') || document.querySelector('form[action*="consent"]')) {
    out.status = 'consent';
    out.warnings.push('Google is showing a cookie consent screen. Ask the user to choose an option in the open tab, then run the reader again.');
    return finish(out);
  }

  // ---------- Link cleaning ----------
  // Only Google's search host itself is internal; other Google sites (support, developers, cloud) are real results.
  const isGoogleHost = (h) => /^(www\.)?google\.[a-z.]+$/i.test(h) || /(^|\.)(gstatic|googleusercontent|googleadservices|doubleclick)\.(com|net)$/i.test(h);
  const clean = (href) => {
    try {
      let u = new URL(href, location.href);
      if (isGoogleHost(u.hostname)) {
        if (u.pathname !== '/url') return null; // Google's own pages, maps, image viewers
        const target = u.searchParams.get('q') || u.searchParams.get('url');
        if (!target) return null;
        u = new URL(target);
        if (isGoogleHost(u.hostname)) return null;
      }
      if (!/^https?:$/.test(u.protocol)) return null;
      const host = u.hostname.replace(/^www\./, '');
      if (/(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === '/watch' && u.searchParams.get('v')) {
        return { url: `https://youtu.be/${u.searchParams.get('v')}`, domain: 'youtube.com' };
      }
      return { url: u.origin + u.pathname, domain: host };
    } catch (e) {
      return null;
    }
  };

  // Google's newer encrypted result links (google.com/goto?...) appear for signed-out
  // users. They cannot be decoded on the page; see resolve() for how they are filled in.
  const isHiddenLink = (href) => {
    try {
      const u = new URL(href, location.href);
      return isGoogleHost(u.hostname) && u.pathname === '/goto';
    } catch (e) {
      return false;
    }
  };
  const shownDomain = (a) => {
    let box = a;
    for (let i = 0; i < 6 && box.parentElement; i++) {
      box = box.parentElement;
      const cite = box.querySelector('cite');
      if (cite) {
        const d = textOf(cite, 120).replace(/^https?:\/\//, '').split(/[\s›/?#]/)[0].replace(/^www\./, '');
        if (/\.[a-z]{2,}/i.test(d)) return d;
      }
    }
    return '';
  };
  // A video's own link, from the video id Google puts on its card (data-vid / data-surl).
  const videoLink = (a) => {
    const holders = [a, a.querySelector('[data-vid], [data-surl]')];
    let box = a;
    for (let i = 0; i < 6 && box.parentElement; i++) {
      box = box.parentElement;
      // Stop before the card that holds other results too: its id would be the wrong video.
      if (box.querySelectorAll('a[href] h3, a[href] [role="heading"]').length > 1 || box.querySelectorAll('[data-vid]').length > 1) break;
      holders.push(box);
    }
    for (const el of holders) {
      if (!el || !el.getAttribute) continue;
      const vid = el.getAttribute('data-vid');
      const surl = el.getAttribute('data-surl') || '';
      if (vid && /^[\w-]{6,20}$/.test(vid) && (!surl || /youtube\.com/.test(surl))) return { url: `https://youtu.be/${vid}`, domain: 'youtube.com' };
      if (surl) {
        const c = clean(surl);
        if (c) return c;
      }
    }
    return null;
  };

  // Source links Google embeds in the page for its AI Overview: ..."Site name",3,"https://...".
  // Used only when a link is hidden, and only when it matches one embedded link and no other.
  let embedded = null;
  const embeddedLinks = () => {
    if (embedded) return embedded;
    embedded = [];
    try {
      const html = document.documentElement.innerHTML;
      const re = /(?:&quot;|\\*")([^"&\\<>]{1,80})(?:&quot;|\\*"),\d{1,3},(?:&quot;|\\*")(https?:\/\/[^"&\\<>\s]{4,500})(?:&quot;|\\*")/g;
      const seen = new Set();
      let m;
      while ((m = re.exec(html)) && embedded.length < 400) {
        const c = clean(m[2]);
        if (!c || seen.has(c.url)) continue;
        seen.add(c.url);
        embedded.push({ name: m[1].trim().toLowerCase(), url: c.url, domain: c.domain });
      }
    } catch (e) {
      /* optional */
    }
    return embedded;
  };
  // AI Overview sources and results each use an embedded link once (the same page can be both).
  const usedEmbedded = { ai: new Set(), page: new Set() };
  const fromEmbedded = (test, pool) => {
    const used = usedEmbedded[pool];
    const hits = embeddedLinks().filter((x) => !used.has(x.url) && test(x));
    const urls = [...new Set(hits.map((x) => x.url))];
    if (urls.length !== 1) return null;
    used.add(urls[0]);
    return hits[0];
  };

  // Google's own account, policy and help boilerplate (footers, AI Mode notices) is never a result.
  const NON_CONTENT_HOST = /^(policies|myactivity|myaccount|accounts|consent|ogs|takeout|families|one|payments)\.google\.[a-z.]+$/i;
  const BOILERPLATE = /^(learn more( about [\w\s]+)?|privacy( policy)?|terms( of service)?|make a legal removal request|see your search history|connected content apps|feedback|send feedback|help|settings|sign in|about this result|ai mode|dive deeper in ai mode)$/i;
  // aiSource: AI Overview links never take a domain from nearby results (it would be the wrong site).
  const resolve = (a, aiSource) => {
    const label = textOf(a, 80);
    if (BOILERPLATE.test(label)) return null;
    const c = clean(a.href);
    if (c && NON_CONTENT_HOST.test(new URL(c.url).hostname)) return null;
    if (c) return c;
    if (isHiddenLink(a.href)) {
      // Signed out, Google hides links behind its own redirect. Fill them in from the page
      // where it can be done exactly; otherwise keep the domain Google shows beside the result.
      const v = videoLink(a);
      if (v) return v;
      const domain = aiSource ? '' : shownDomain(a);
      if (aiSource) {
        const name = (a.getAttribute('aria-label') || textOf(a, 120) || '').toLowerCase();
        const lb = a.getAttribute('aria-labelledby');
        const lbText = lb ? textOf(document.getElementById(lb.split(' ')[0]), 120).toLowerCase() : '';
        const label = `${name} ${lbText}`.trim();
        const e = label ? fromEmbedded((x) => x.name.length > 2 && label.includes(x.name), 'ai') : null;
        if (e) return { url: e.url, domain: e.domain };
      } else if (domain) {
        const e = fromEmbedded((x) => x.domain === domain, 'page');
        if (e) return { url: e.url, domain: e.domain };
      }
      return { url: '', domain, hidden: true, href: a.href };
    }
    return null;
  };

  const JUNK_TITLE = /^(More|Read more|See more|Show more|View all|See all|\d+\+? (comments?|answers?|posts?))$/i;
  const headingNodes = () => [...document.querySelectorAll('[role="heading"], h1, h2, h3')];
  const headingText = (h) => textOf(h, 80);
  const findAiHead = () =>
    document.querySelector('div[aria-label="AI Overview"], div[data-attrid="AI Overview"]') ||
    headingNodes().find((h) => /^AI Overview$/i.test(headingText(h)));

  // ---------- Wait for the page (the AI Overview often loads a few seconds late) ----------
  // Deadlines, not loop counts: in a background tab the browser slows timers to once a second.
  const waitFor = async (test, ms, step) => {
    const end = Date.now() + ms;
    while (!test() && Date.now() < end) await sleep(step);
  };
  if (out.vertical === 'all') {
    await waitFor(() => document.querySelector('#rso a[href] h3'), 8000, 200);
    // The AI Overview can arrive a moment after the results.
    await waitFor(() => findAiHead(), 4000, 250);
  } else {
    await waitFor(() => document.querySelector('#rso a[href]'), 8000, 200);
  }
  const rso = document.querySelector('#rso') || document.querySelector('#search') || document.querySelector('#rcnt') || document.body;

  // ---------- Ads ----------
  const AD_SELECTOR = '#tads, #tadsb, #bottomads, [data-text-ad], [aria-label="Ads"], [aria-label="Sponsored"]';
  const sponsoredHeads = headingNodes().filter((h) => /^Sponsored( results)?$/i.test(headingText(h)));
  const adRoots = new Set([...document.querySelectorAll(AD_SELECTOR)]);
  for (const h of sponsoredHeads) {
    let box = h;
    for (let i = 0; i < 8 && box.parentElement; i++) {
      const p = box.parentElement;
      if (p.contains(rso)) break;
      box = p;
      if (box.querySelectorAll('a[href]').length >= 2) break;
    }
    adRoots.add(box);
  }
  const isAd = (el) => [...adRoots].some((root) => root.contains(el));
  out.ads_found = [...adRoots].length ? sponsoredHeads.length || [...adRoots].length : 0;

  // ---------- AI Overview ----------
  const aiHead = findAiHead();
  let aiBox = null;
  if (aiHead) {
    out.ai_overview.present = true;
    aiBox = aiHead;
    for (let i = 0; i < 45 && aiBox.parentElement && aiBox.parentElement !== document.body; i++) {
      const p = aiBox.parentElement;
      if (p.contains(rso) || p.querySelectorAll('a[href] h3').length > aiBox.querySelectorAll('a[href] h3').length) break;
      aiBox = p;
    }
    // Expand it once, in case some sources only appear after "Show more" / "Show all".
    const expanders = [...aiBox.querySelectorAll('[role="button"], button')].filter(
      (b) => /^(Show more|Show all)$/i.test(textOf(b, 20)) || /^Show more AI Overview$/i.test(b.getAttribute('aria-label') || '')
    );
    for (const b of expanders.slice(0, 2)) {
      try {
        b.click();
        await sleep(1200);
      } catch (e) {
        /* ignore */
      }
    }
    const seen = new Set();
    for (const a of aiBox.querySelectorAll('a[href]')) {
      const c = resolve(a, true);
      const labelledBy = a.getAttribute('aria-labelledby');
      const labelEl = labelledBy ? document.getElementById(labelledBy.split(' ')[0]) : null;
      const title = (a.getAttribute('aria-label') || textOf(a, 120) || textOf(labelEl, 120) || '').replace(/^Opens in new tab\.?\s*/i, '');
      const key = c && (c.url || (c.domain ? `hidden:${c.domain}:${title}` : `hidden:${c.href}`));
      if (!c || seen.has(key)) continue;
      // A hidden source with no name, or the same name as a source already listed, adds nothing.
      if (c.hidden && (!title.trim() || seen.has(`name:${title.trim().toLowerCase()}`))) continue;
      seen.add(key);
      if (title.trim()) seen.add(`name:${title.trim().toLowerCase()}`);
      out.ai_overview.sources.push({ position: out.ai_overview.sources.length + 1, title, url: c.url, domain: c.domain, ...(c.hidden ? { link_hidden: true, href: c.href } : {}) });
    }
    if (!out.ai_overview.sources.length) out.warnings.push('AI Overview heading found but no cited links were readable yet. It may still be loading: wait 2 seconds and run the reader again.');
  }
  const inAi = (el) => !!(aiBox && aiBox.contains(el));

  // ---------- People also ask ----------
  const paaSeen = new Set();
  for (const el of document.querySelectorAll('[data-q]')) {
    const q = (el.getAttribute('data-q') || '').trim();
    if (q && !paaSeen.has(q) && q.toLowerCase() !== out.keyword.trim().toLowerCase()) {
      paaSeen.add(q);
      out.people_also_ask.push(q);
    }
  }
  const paaHead = headingNodes().find((h) => /^People also ask$/i.test(headingText(h)));
  let paaBox = null;
  if (paaHead) {
    let box = paaHead;
    for (let i = 0; i < 10 && box.parentElement; i++) {
      const p = box.parentElement;
      if (p.querySelectorAll('a[href] h3').length > box.querySelectorAll('a[href] h3').length) break;
      box = p;
      if (box.querySelectorAll('[data-q]').length >= 2) {
        paaBox = box;
        break;
      }
    }
  }
  const inPaa = (el) => !!(paaBox && paaBox.contains(el));

  // ---------- Feature blocks on the main page (videos, top stories, forums) ----------
  const FEATURES = [
    { key: 'videos', re: /^(Videos|Short videos|Shorts)$/i },
    { key: 'news', re: /^(Top stories|News|Latest news)$/i },
    { key: 'forums', re: /^(Discussions and forums|What people are saying|Perspectives)$/i },
  ];
  const featureBoxes = [];
  const sectionHeads = headingNodes().filter((h) => {
    const lvl = h.getAttribute('aria-level');
    return h.tagName === 'H2' || lvl === '2';
  });
  if (out.vertical === 'all' || out.vertical === 'web') {
    for (const f of FEATURES) {
      for (const h of headingNodes().filter((x) => f.re.test(headingText(x)))) {
        let box = h;
        for (let i = 0; i < 15 && box.parentElement && box.parentElement !== document.body; i++) {
          const p = box.parentElement;
          const others = sectionHeads.filter((s) => p.contains(s) && s !== h && !box.contains(s));
          if (others.length || p.querySelectorAll('a[href] h3').length > box.querySelectorAll('a[href] h3').length) break;
          box = p;
        }
        featureBoxes.push(box);
        const seen = new Set(out[f.key].map((r) => r.url || `hidden:${r.domain}:${r.title}`));
        for (const a of box.querySelectorAll('a[href]')) {
          if (isAd(a)) continue;
          const c = resolve(a);
          if (!c) continue;
          const t = a.querySelector('[role="heading"], h3') || a;
          const title = textOf(t, 140);
          const key = c.url || `hidden:${c.domain}:${title}`;
          if (!title || JUNK_TITLE.test(title) || seen.has(key)) continue;
          seen.add(key);
          out[f.key].push({ position: out[f.key].length + 1, title, url: c.url, domain: c.domain, block: headingText(h), ...(c.hidden ? { link_hidden: true, href: c.href } : {}) });
        }
      }
    }
  }
  const inFeature = (el) => featureBoxes.some((b) => b.contains(el));

  // ---------- Organic results (main page) or the tab's results (videos / news / forums tab) ----------
  const titleNodes = out.vertical === 'all' || out.vertical === 'web'
    ? [...rso.querySelectorAll('a[href] h3')]
    : [...rso.querySelectorAll('a[href] h3, a[href] [role="heading"]')];
  const target = out.vertical === 'all' || out.vertical === 'web' ? out.organic : out[out.vertical];
  const seenOrganic = new Set(target.map((r) => r.url || `hidden:${r.domain}:${r.title}`));
  for (const t of titleNodes) {
    const a = t.closest('a[href]');
    if (!a || isAd(a) || inAi(a) || inPaa(a)) continue;
    if ((out.vertical === 'all' || out.vertical === 'web') && inFeature(a)) continue;
    const c = resolve(a);
    if (!c) continue;
    const title = textOf(t, 160);
    const key = c.url || `hidden:${c.domain}:${title}`;
    if (!title || JUNK_TITLE.test(title) || seenOrganic.has(key)) continue;
    seenOrganic.add(key);
    target.push({ position: target.length + 1, title, url: c.url, domain: c.domain, ...(c.hidden ? { link_hidden: true, href: c.href } : {}) });
  }
  if (target.some((r) => r.link_hidden)) {
    out.warnings.push('Google hid some result links behind encrypted redirects (it does this for browsers signed out of Google). Those rows show the domain only. Sign in to Google in this browser and run it again to get every link.');
  }

  if (!out.organic.length && !out.videos.length && !out.news.length && !out.forums.length && !out.ai_overview.sources.length) {
    if (/did not match any documents|No results found/i.test(bodyStart)) out.status = 'no_results';
    else {
      out.status = 'nothing_read';
      out.warnings.push('No results could be read. The page may still be loading, or Google changed its layout. Wait 2 seconds and run the reader again; if it still fails, use get_page_text on the tab as a fallback.');
    }
  }
  return finish(out);
}
