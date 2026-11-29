// SSJ Serp Checker: side panel. Start a check, watch it fill in while Google opens in the tab
// beside it, copy any link or every link, and expand to the full report page.
/* global SSJForm, SSJCommon, SSJReport, SSJIcons */

const $ = (id) => document.getElementById(id);
const esc = SSJForm.esc;
const COPY_ICON = SSJIcons.copy;
const ACTIVE = ['queued', 'running', 'waiting_human'];
const SECTION_LOOK = {
  ai_overview: ['lav', 'sparkle', 'AI Overview'],
  all: ['green', 'ranking', 'Organic'],
  paa: ['lime', 'chat', 'People also ask'],
  videos: ['lav', 'play', 'Videos'],
  news: ['green', 'news', 'News'],
  forums: ['lime', 'forums', 'Forums'],
};

let checks = [];
let currentId = null;
let currentKeyword = null;
let windowId = null;

const paintIcons = (root) =>
  root.querySelectorAll('[data-icon]').forEach((el) => {
    if (el.dataset.painted) return;
    el.insertAdjacentHTML('afterbegin', SSJIcons[el.dataset.icon] || '');
    el.dataset.painted = '1';
  });

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 1800);
}

async function copyText(text, what) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  toast(what);
}

const fullUrl = (id) => chrome.runtime.getURL(`app.html${id ? `#check=${id}` : ''}`);
async function openFull(id) {
  await chrome.tabs.create({ url: fullUrl(id), ...(windowId != null ? { windowId } : {}) });
}

function summariesOf(c) {
  const runs = (c.results || []).filter(Boolean);
  if (!runs.length) return [];
  try {
    return SSJReport.summarise(runs, { sections: c.sections });
  } catch (e) {
    console.error(e);
    return [];
  }
}

// ---------- Views ----------

function showNew() {
  currentId = null;
  $('check-view').hidden = true;
  $('new-view').hidden = false;
  paintRecent();
}

function showCheck(id) {
  if (currentId !== id) currentKeyword = null;
  currentId = id;
  $('new-view').hidden = true;
  $('check-view').hidden = false;
  paintCheck();
  window.scrollTo(0, 0);
}

function paintRecent() {
  const list = checks.slice(0, 6);
  $('recent').hidden = !list.length;
  const box = $('recent-list');
  box.innerHTML = '';
  for (const c of list) {
    const b = document.createElement('button');
    b.className = 'item';
    b.innerHTML = '<span><b></b><small></small></span><span class="st"></span>';
    b.querySelector('b').textContent = SSJCommon.checkTitle(c);
    b.querySelector('small').textContent = `${c.label || ''} · ${SSJCommon.when(c.created)}${c.source === 'claude' ? ' · Claude' : ''}`;
    b.querySelector('.st').textContent = SSJCommon.checkStatus(c);
    if (ACTIVE.includes(c.status)) b.querySelector('.st').classList.add('live');
    b.addEventListener('click', () => showCheck(c.id));
    box.appendChild(b);
  }
}

// ---------- One check ----------

function searchUrl(c, keyword, vertical) {
  const list = c.searches || [];
  const hit = list.find((s) => s.keyword === keyword && s.vertical === vertical && s.page === 1) || list.find((s) => s.keyword === keyword && s.vertical === 'all' && s.page === 1);
  if (hit) return hit.url;
  // A tab that was not part of the check: Google's own tab for it.
  const base = list.find((s) => s.keyword === keyword && s.page === 1) || list[0];
  if (!base) return '';
  const u = new URL(base.url);
  ['udm', 'tbm', 'start'].forEach((k) => u.searchParams.delete(k));
  if (vertical === 'videos') u.searchParams.set('udm', '7');
  if (vertical === 'news') u.searchParams.set('tbm', 'nws');
  if (vertical === 'forums') u.searchParams.set('udm', '18');
  return u.toString().replace(/uule=w%2B/, 'uule=w+');
}

function paintCheck() {
  const c = checks.find((x) => x.id === currentId);
  if (!c) return showNew();
  const k = c.keywords || [];
  $('c-title').textContent = k.length === 1 ? k[0] : `${k.length} keywords`;
  $('c-title').title = k.join('\n');
  $('c-meta').textContent = [c.label, SSJCommon.when(c.created), c.source === 'claude' ? 'Started by Claude' : null].filter(Boolean).join(' · ');

  const done = (c.results || []).filter(Boolean).length;
  const total = (c.searches || []).length;
  const active = ACTIVE.includes(c.status);
  $('run').hidden = !active;
  $('show-tab').hidden = !active;
  if (active) {
    $('run-text').textContent = c.status === 'queued' ? 'Waiting for the check before it' : c.message || 'Opening Google';
    $('run-count').textContent = `${done}/${total} pages`;
    $('run-bar').style.width = `${total ? Math.max(4, Math.round((done / total) * 100)) : 0}%`;
    $('human').hidden = c.status !== 'waiting_human';
    $('human-text').textContent = c.message || '';
  }
  const stop = $('stop-note');
  stop.hidden = !['stopped', 'failed', 'cancelled'].includes(c.status);
  if (!stop.hidden) stop.textContent = `${c.status === 'failed' ? 'This check hit a problem' : c.status === 'cancelled' ? 'This check was cancelled' : 'This check stopped early'}${c.message && c.message !== 'Cancelled.' ? `: ${c.message}` : '.'}${done ? ` Showing the ${done} of ${total} pages read.` : ''}`;

  const summaries = summariesOf(c);
  $('copy-all').disabled = !summaries.length;
  const tabs = $('kw-tabs');
  tabs.innerHTML = '';
  if (!summaries.length) {
    $('chips').innerHTML = '';
    $('jump').innerHTML = '';
    $('sections').innerHTML = `<div class="ph">${active ? 'Results show here as each Google page is read.' : 'No pages were read.'}</div>`;
    return;
  }
  if (!currentKeyword || !summaries.some((s) => s.keyword === currentKeyword)) currentKeyword = summaries[0].keyword;
  if (summaries.length > 1 || k.length > 1) {
    for (const s of summaries) {
      const t = document.createElement('button');
      t.className = 'kw-tab';
      t.setAttribute('role', 'tab');
      t.setAttribute('aria-selected', String(s.keyword === currentKeyword));
      t.textContent = s.keyword;
      t.title = s.keyword;
      t.addEventListener('click', () => {
        currentKeyword = s.keyword;
        paintCheck();
      });
      tabs.appendChild(t);
    }
  }
  const s = summaries.find((x) => x.keyword === currentKeyword);
  const lists = SSJReport.linkLists(s);
  const hiddenCount = Object.values(lists).reduce((n, l) => n + l.filter((r) => r.hidden).length, 0);
  const chips = [];
  if (s.view.location) chips.push([`Google location: ${s.view.location}`, 'ok']);
  if (s.view.signedIn === true) chips.push(['Signed in, personal results off', '']);
  if (hiddenCount) chips.push([`${hiddenCount} link${hiddenCount > 1 ? 's' : ''} hidden by Google: sign in to Google in Chrome to see them`, 'warn']);
  if (s.stopped) chips.push([`${s.stopped.count} page${s.stopped.count > 1 ? 's' : ''} blocked by a Google ${s.stopped.status === 'bot_check' ? 'robot check' : 'consent screen'}`, 'warn']);
  if (s.ads) chips.push([`${s.ads} ad block${s.ads > 1 ? 's' : ''} left out`, '']);
  $('chips').innerHTML = chips.map(([t, tone]) => `<span class="chip ${tone}">${esc(t)}</span>`).join('');
  paintSections(c, s, lists);
}

function favicon(domain) {
  if (!domain) return '<span class="g-fav"></span>';
  return `<span class="g-fav"><img alt="" loading="lazy" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32"></span>`;
}

function citeOf(r) {
  if (!r.url) return r.domain || '';
  try {
    const u = new URL(r.url);
    const parts = decodeURI(u.pathname).split('/').filter(Boolean);
    return `${u.origin}${parts.length ? ` › ${parts.join(' › ')}` : ''}`;
  } catch (e) {
    return r.url;
  }
}

function rowsHtml(rows) {
  return `<ol class="g-rows">${rows
    .map((r) => {
      const title = esc(SSJReport.showTitle(r));
      const site = esc(r.domain || '');
      const link = r.url
        ? `<a class="g-title" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.title)}">${title}</a>`
        : `<span class="g-title nolink" title="${esc(r.title)}">${title}</span><div class="g-hidden">Link hidden by Google</div>`;
      const copy = r.url || r.domain
        ? `<button class="copy-one" data-copy="${esc(r.url || r.domain)}" title="Copy this link" aria-label="Copy link to ${esc(r.domain || r.title)}">${COPY_ICON}</button>`
        : '<span></span>';
      return `<li class="g-row"><span class="g-pos">${r.position}</span><div>
          <div class="g-site">${favicon(r.domain)}<div class="g-names"><div class="g-name">${site}</div><div class="g-cite">${esc(citeOf(r))}</div></div></div>
          ${link}</div>${copy}</li>`;
    })
    .join('')}</ol>`;
}

function section(key, title, count, body, googleVertical, copyAttr, extra) {
  const [tone, icon] = SECTION_LOOK[key];
  const copyBtn = count ? `<button class="mini" ${copyAttr || `data-copy-sec="${key}"`} title="Copy every link in this section">${COPY_ICON}Copy</button>` : '';
  const gBtn = googleVertical ? `<button class="mini" data-google="${googleVertical}" title="Show this on Google, in the tab beside the panel">${SSJIcons.google}Google</button>` : '';
  return `<section class="sec" id="sec-${key}"><div class="sec-head"><span class="tile ${tone}">${SSJIcons[icon]}</span><h3><span class="label-text">${esc(title)}</span><span class="count">${count}</span></h3>${copyBtn}${gBtn}${extra || ''}</div>${body}</section>`;
}

function paintSections(c, s, lists) {
  const html = [];
  const jump = [];
  if (s.ai.wanted && s.mainRead) {
    html.push(section('ai_overview', 'AI Overview', s.ai.sources.length, s.ai.sources.length ? rowsHtml(s.ai.sources) : `<div class="sec-empty">${s.ai.present ? 'An AI Overview was shown, but its sources could not be read.' : 'No AI Overview for this search.'}</div>`, 'all'));
    jump.push(['ai_overview', s.ai.sources.length]);
  }
  if (s.organicWanted && s.mainRead) {
    html.push(section('all', 'Organic', s.organic.length, s.organic.length ? rowsHtml(s.organic) : '<div class="sec-empty">No organic results could be read.</div>', 'all'));
    jump.push(['all', s.organic.length]);
  }
  for (const v of ['videos', 'news', 'forums']) {
    const x = s[v];
    if (!x.wanted || (!x.tabAsked && !x.block.length)) continue;
    let body = '';
    if (x.tab.length) body += rowsHtml(x.tab);
    if (x.block.length) body += `${x.tab.length ? '<div class="sec-sub">Also on the main page</div>' : ''}${rowsHtml(x.block)}`;
    if (!body) body = `<div class="sec-empty">${x.tabRead ? `No ${v} results on the ${v} tab.` : `The ${v} tab is not read yet.`}</div>`;
    const nice = { videos: 'Videos', news: 'News', forums: 'Forums' }[v];
    const tx = v === 'videos' && SSJCommon.youtubeLinks(lists.videos).length ? `<button class="mini" data-transcripts="1" title="Read every YouTube video here with SSJ YouTube Transcript">${SSJIcons.play}Transcripts</button>` : '';
    html.push(section(v, nice, lists[v].length, body, v, undefined, tx));
    jump.push([v, lists[v].length]);
  }
  if (s.paa.length) {
    html.push(section('paa', 'People also ask', s.paa.length, `<ol class="g-rows paa">${s.paa.map((q, i) => `<li><span class="g-pos">${i + 1}</span><div>${esc(q)}</div></li>`).join('')}</ol>`, null, 'data-copy-paa="1"'));
    jump.push(['paa', s.paa.length]);
  }
  $('sections').innerHTML = html.join('') || '<div class="ph">Nothing to show for this keyword.</div>';
  $('jump').innerHTML = jump.length > 1 ? jump.map(([key, n]) => `<button data-jump="${key}">${esc(SECTION_LOOK[key][2])}<b>${n}</b></button>`).join('') : '';
  $('sections').querySelectorAll('.g-fav img').forEach((img) => img.addEventListener('error', () => img.remove(), { once: true }));
}

// ---------- Actions ----------

$('sections').addEventListener('click', async (e) => {
  const one = e.target.closest('[data-copy]');
  const c = checks.find((x) => x.id === currentId);
  if (one) {
    one.innerHTML = SSJIcons.copied;
    one.classList.add('done');
    clearTimeout(one.timer);
    one.timer = setTimeout(() => {
      one.innerHTML = COPY_ICON;
      one.classList.remove('done');
    }, 1400);
    return copyText(one.getAttribute('data-copy'), 'Link copied');
  }
  const s = c && summariesOf(c).find((x) => x.keyword === currentKeyword);
  if (!s) return undefined;
  const sec = e.target.closest('[data-copy-sec]');
  if (sec) {
    const key = sec.getAttribute('data-copy-sec');
    const list = SSJReport.linkLists(s)[key] || [];
    return copyText(SSJReport.linksText(list), `${list.length} ${SSJReport.LINK_SECTION_LABEL[key]} links copied`);
  }
  if (e.target.closest('[data-copy-paa]')) return copyText(s.paa.join('\n'), `${s.paa.length} questions copied`);
  if (e.target.closest('[data-transcripts]')) {
    toast(SSJCommon.transcriptsNote(await SSJCommon.sendToTranscripts(SSJReport.linkLists(s).videos, `Videos for "${s.keyword}"`)));
    return undefined;
  }
  const g = e.target.closest('[data-google]');
  if (g) {
    const url = searchUrl(c, s.keyword, g.getAttribute('data-google'));
    const res = url ? await chrome.runtime.sendMessage({ type: 'show-on-google', url, windowId }) : null;
    if (!res || res.error) toast((res && res.error) || 'Could not open Google');
  }
  return undefined;
});

$('jump').addEventListener('click', (e) => {
  const b = e.target.closest('[data-jump]');
  if (b) document.getElementById(`sec-${b.getAttribute('data-jump')}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
});

$('copy-all').addEventListener('click', () => {
  const c = checks.find((x) => x.id === currentId);
  if (!c) return;
  const summaries = summariesOf(c);
  const groups = SSJReport.renderLinks(summaries);
  const multi = summaries.length > 1;
  const text = groups.map((g) => `${multi ? `${g.keyword} · ` : ''}${g.label}\n${SSJReport.linksText(g.links)}`).join('\n\n');
  const n = groups.reduce((a, g) => a + g.links.length, 0);
  copyText(text, `${n} links copied, grouped by section`);
});

$('open-full').addEventListener('click', () => openFull(currentId));
$('expand').addEventListener('click', () => openFull(currentId));
$('back').addEventListener('click', showNew);
const showTab = () => chrome.runtime.sendMessage({ type: 'show-tab', id: currentId });
$('show-tab').addEventListener('click', showTab);
$('human-btn').addEventListener('click', showTab);

async function paintStatus() {
  SSJCommon.paintStatus($('status'), $('status-text'), await SSJCommon.bridgeStatus());
}

// ---------- Start ----------

(async () => {
  paintIcons(document);
  try {
    windowId = (await chrome.windows.getCurrent()).id;
  } catch (e) {
    windowId = null;
  }
  SSJForm.mount($('form'), {
    compact: true,
    onStarted: async (id) => {
      checks = (await chrome.storage.local.get('ssj_checks')).ssj_checks || [];
      showCheck(id);
    },
  });
  const got = await chrome.storage.local.get('ssj_checks');
  checks = got.ssj_checks || [];
  // A check that is running (yours or Claude's) opens straight away.
  const live = checks.find((c) => ACTIVE.includes(c.status));
  if (live) showCheck(live.id);
  else showNew();
  paintStatus();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.ssj_bridge) paintStatus();
    if (area === 'local' && changes.ssj_checks) {
      const before = new Set(checks.map((c) => c.id));
      checks = changes.ssj_checks.newValue || [];
      // A new check Claude started shows up here by itself, unless you are reading another one.
      const fresh = checks.find((c) => !before.has(c.id) && c.source === 'claude');
      if (fresh && !currentId) showCheck(fresh.id);
      else if (currentId) paintCheck();
      else paintRecent();
    }
  });
})();
