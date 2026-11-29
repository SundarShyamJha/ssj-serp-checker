// SSJ Serp Checker: full view. Shows checks as they run and when they finish, with copy
// buttons for every section, CSV export and a Markdown report.
/* global SSJForm, SSJCommon, SSJReport, SSJIcons */

const $ = (id) => document.getElementById(id);
const esc = SSJForm.esc;
const COPY_ICON = SSJIcons.copy;
// Each section gets its own icon tile, in the brand's lavender, green and lime.
const SECTION_LOOK = {
  ai_overview: ['lav', 'sparkle'],
  all: ['green', 'ranking'],
  paa: ['lime', 'chat'],
  videos: ['lav', 'play'],
  news: ['green', 'news'],
  forums: ['lime', 'forums'],
};
const paintIcons = (root) => root.querySelectorAll('[data-icon]').forEach((el) => {
  if (!el.dataset.painted) {
    el.insertAdjacentHTML('afterbegin', SSJIcons[el.dataset.icon] || '');
    el.dataset.painted = '1';
    if (!el.classList.contains('tile')) el.style.display = 'inline-flex';
  }
});
const ACTIVE = ['queued', 'running', 'waiting_human'];

let checks = [];
let currentId = null;
let currentKeyword = null;
let form = null;

// ---------- Small helpers ----------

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

function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const slug = (s) => String(s || 'check').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'check';

function splitUrl(r) {
  if (!r.url) return r.domain ? `<b>${esc(r.domain)}</b> · link hidden by Google` : 'Link hidden by Google';
  try {
    const u = new URL(r.url);
    const host = u.hostname.replace(/^www\./, '');
    const rest = decodeURI(u.pathname === '/' ? '' : u.pathname);
    return `<b>${esc(host)}</b>${esc(rest)}`;
  } catch (e) {
    return esc(r.url);
  }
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

// ---------- Routing ----------

function route() {
  const m = /check=([a-z0-9]+)/.exec(location.hash);
  if (m && checks.some((c) => c.id === m[1])) showCheck(m[1]);
  else showNew();
}

function showNew() {
  currentId = null;
  $('check-view').hidden = true;
  $('new-view').hidden = false;
  paintHistory();
  if (form) setTimeout(() => form.focus(), 30);
}

function showCheck(id) {
  if (currentId !== id) currentKeyword = null;
  currentId = id;
  $('new-view').hidden = true;
  $('check-view').hidden = false;
  paintHistory();
  paintCheck();
}

// ---------- History ----------

function paintHistory() {
  const box = $('history');
  if (!checks.length) {
    box.innerHTML = '<div class="empty">Your checks will show here.</div>';
    return;
  }
  box.innerHTML = '';
  for (const c of checks) {
    const b = document.createElement('button');
    b.className = `h-item${c.id === currentId ? ' active' : ''}`;
    b.innerHTML = '<b></b><div class="h-meta"><span></span><span></span></div>';
    b.querySelector('b').textContent = SSJCommon.checkTitle(c);
    const spans = b.querySelectorAll('.h-meta span');
    spans[0].textContent = `${c.label || ''}${c.source === 'claude' ? ' · Claude' : ''}`;
    spans[1].textContent = SSJCommon.checkStatus(c);
    spans[1].className = `st${ACTIVE.includes(c.status) ? ' live' : ''}`;
    b.title = `${(c.keywords || []).join('\n')}\n${SSJCommon.when(c.created)}`;
    b.addEventListener('click', () => {
      location.hash = `check=${c.id}`;
    });
    box.appendChild(b);
  }
}

// ---------- One check ----------

function paintCheck() {
  const c = checks.find((x) => x.id === currentId);
  if (!c) return showNew();
  const k = c.keywords || [];
  $('c-title').textContent = k.length === 1 ? k[0] : `${k.length} keywords`;
  $('c-title').title = k.join('\n');
  $('c-meta').textContent = [c.label, SSJCommon.when(c.created), c.source === 'claude' ? 'Started by Claude' : null].filter(Boolean).join(' · ');

  // Progress
  const done = (c.results || []).filter(Boolean).length;
  const total = (c.searches || []).length;
  const active = ACTIVE.includes(c.status);
  $('run-box').hidden = !active;
  if (active) {
    $('run-text').textContent = c.status === 'queued' ? 'Waiting for the check before it to finish' : c.message || 'Starting';
    $('run-count').textContent = `${done} of ${total} pages`;
    $('run-bar').style.width = `${total ? Math.max(4, Math.round((done / total) * 100)) : 0}%`;
    $('human').hidden = c.status !== 'waiting_human';
    $('human-text').textContent = c.message || '';
  }
  const stop = $('stop-note');
  stop.hidden = !['stopped', 'failed', 'cancelled'].includes(c.status);
  if (!stop.hidden) stop.textContent = `${c.status === 'failed' ? 'This check hit a problem' : c.status === 'cancelled' ? 'This check was cancelled' : 'This check stopped early'}${c.message && c.message !== 'Cancelled.' ? `: ${c.message}` : '.'} ${done ? `Showing the ${done} of ${total} pages that were read.` : ''}`;

  // Menu state
  $('more-menu').querySelector('[data-act=cancel]').disabled = !active;
  $('more-menu').querySelector('[data-act=delete]').disabled = c.status === 'running' || c.status === 'waiting_human';

  const summaries = summariesOf(c);
  $('copy-all').disabled = !summaries.length;
  $('export-csv').disabled = !summaries.length;

  // Keyword tabs
  const tabs = $('kw-tabs');
  tabs.innerHTML = '';
  if (!summaries.length) {
    $('view-note').innerHTML = '';
    $('sections').innerHTML = active ? '<div class="card sec-empty">Results show here as each page is read.</div>' : '<div class="card sec-empty">No pages were read.</div>';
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
  const chips = [];
  if (s.view.signedIn != null) chips.push([s.view.signedLabel.replace(/^./, (ch) => ch.toUpperCase()), false]);
  const hiddenCount = Object.values(SSJReport.linkLists(s)).reduce((n, l) => n + l.filter((r) => r.hidden).length, 0);
  if (hiddenCount) chips.push([`${hiddenCount} link${hiddenCount > 1 ? 's' : ''} hidden by Google: sign in to Google in Chrome to see them`, false]);
  if (s.view.location) chips.push([`Google location: ${s.view.location}`, true]);
  if (s.pagesRead.length) chips.push([`Read: ${s.pagesRead.join(', ')}`, false]);
  if (s.stopped) chips.push([`${s.stopped.count} page${s.stopped.count > 1 ? 's' : ''} blocked by a Google ${s.stopped.status === 'bot_check' ? 'robot check' : 'consent screen'}`, false]);
  if (s.ads) chips.push([`${s.ads} ad block${s.ads > 1 ? 's' : ''} left out`, false]);
  $('view-note').innerHTML = chips.map(([t, ok]) => `<span class="chip${ok ? ' ok' : ''}">${esc(t)}</span>`).join('');
  paintSections(s);
}

function rowsHtml(rows) {
  return `<ol class="rows">${rows
    .map(
      (r) => `<li>
        <span class="pos">${r.position}</span>
        <div>${r.url ? `<a class="t" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" title="${esc(r.title)}">${esc(SSJReport.showTitle(r))}</a>` : `<span class="t" title="${esc(r.title)}">${esc(SSJReport.showTitle(r))}</span>`}
          <div class="u">${splitUrl(r)}</div></div>
        ${r.url || r.domain ? `<button class="copy-one" data-copy="${esc(r.url || r.domain)}" title="Copy this link" aria-label="Copy link to ${esc(r.domain || r.title)}">${COPY_ICON}</button>` : '<span></span>'}
      </li>`
    )
    .join('')}</ol>`;
}

function head(key, title, count, button) {
  const [tone, icon] = SECTION_LOOK[key] || ['lav', 'list'];
  return `<div class="sec-head"><span class="tile ${tone}">${SSJIcons[icon]}</span><h3>${esc(title)} <span class="count">${count}</span></h3>${button || ''}</div>`;
}

function card(key, title, count, body, wide, extra) {
  const button = count ? `<button class="btn btn-sm" data-copy-sec="${key}">${COPY_ICON}Copy links</button>` : '';
  return `<section class="card sec${wide ? ' wide' : ''}" data-key="${key}">${head(key, title, count, `${extra || ''}${button}`)}${body}</section>`;
}

function paintSections(s) {
  const lists = SSJReport.linkLists(s);
  const html = [];
  if (s.ai.wanted && s.mainRead) {
    html.push(card('ai_overview', 'AI Overview sources', s.ai.sources.length, s.ai.sources.length ? rowsHtml(s.ai.sources) : `<div class="sec-empty">${s.ai.present ? 'An AI Overview was shown, but its sources could not be read.' : 'No AI Overview for this search.'}</div>`));
  }
  if (s.organicWanted && s.mainRead) {
    html.push(card('all', 'Organic results', s.organic.length, s.organic.length ? rowsHtml(s.organic) : '<div class="sec-empty">No organic results could be read.</div>'));
  }
  if (s.paa.length) {
    html.push(
      `<section class="card sec" data-key="paa">${head('paa', 'People also ask', s.paa.length, `<button class="btn btn-sm" data-copy-paa="1">${COPY_ICON}Copy questions</button>`)}
      <ol class="rows paa">${s.paa.map((q, i) => `<li><span class="pos">${i + 1}</span><div>${esc(q)}</div></li>`).join('')}</ol></section>`
    );
  }
  for (const v of ['videos', 'news', 'forums']) {
    const x = s[v];
    if (!x.wanted) continue;
    if (!x.tabAsked && !x.block.length) continue;
    const nice = { videos: 'Videos', news: 'News', forums: 'Forums and discussions' }[v];
    let body = '';
    if (x.tab.length) body += rowsHtml(x.tab);
    if (x.block.length) body += `${x.tab.length ? '<div class="sec-sub">Also on the main page</div>' : ''}${rowsHtml(x.block)}`;
    if (!body) body = `<div class="sec-empty">${x.tabRead ? `No ${v} results on the ${v} tab.` : `The ${v} tab was not read yet.`}</div>`;
    const tx = v === 'videos' && SSJCommon.youtubeLinks(lists.videos).length ? `<button class="btn btn-sm" data-transcripts="1" title="Read every YouTube video here with SSJ YouTube Transcript">${SSJIcons.play}Transcripts</button>` : '';
    html.push(card(v, nice, lists[v].length, body, false, tx));
  }
  $('sections').innerHTML = html.join('') || '<div class="card sec-empty">Nothing to show for this keyword.</div>';
  // A lone last card spans the row so the grid stays even.
  const cards = $('sections').querySelectorAll('.sec');
  if (cards.length % 2 === 1) cards[cards.length - 1].classList.add('wide');
}

// ---------- Actions ----------

$('sections').addEventListener('click', async (e) => {
  const one = e.target.closest('[data-copy]');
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
  const c = checks.find((x) => x.id === currentId);
  const s = c && summariesOf(c).find((x) => x.keyword === currentKeyword);
  if (!s) return undefined;
  const sec = e.target.closest('[data-copy-sec]');
  if (sec) {
    const key = sec.getAttribute('data-copy-sec');
    const list = SSJReport.linkLists(s)[key] || [];
    return copyText(SSJReport.linksText(list), `${list.length} ${SSJReport.LINK_SECTION_LABEL[key]} links copied`);
  }
  if (e.target.closest('[data-copy-paa]')) return copyText(s.paa.join('\n'), `${s.paa.length} questions copied`);
  if (e.target.closest('[data-transcripts]')) toast(SSJCommon.transcriptsNote(await SSJCommon.sendToTranscripts(SSJReport.linkLists(s).videos, `Videos for "${s.keyword}"`)));
  return undefined;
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

$('export-csv').addEventListener('click', () => {
  const c = checks.find((x) => x.id === currentId);
  if (!c) return;
  const csv = SSJReport.renderCsv(summariesOf(c), { checked_on: new Date(c.created).toISOString().slice(0, 10) });
  download(`ssj-serp-${slug(c.keywords[0])}-${new Date(c.created).toISOString().slice(0, 10)}.csv`, `﻿${csv}`, 'text/csv;charset=utf-8');
  toast('CSV downloaded');
});

$('more-btn').addEventListener('click', (e) => {
  e.stopPropagation();
  $('more-menu').hidden = !$('more-menu').hidden;
});
document.addEventListener('click', () => ($('more-menu').hidden = true));
$('more-menu').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const c = checks.find((x) => x.id === currentId);
  if (!c) return;
  const act = b.getAttribute('data-act');
  if (act === 'copy-md') {
    const md = SSJReport.renderMarkdown(summariesOf(c), { region_label: c.label, checked_on: new Date(c.created).toISOString().slice(0, 10) });
    copyText(md, 'Report copied as Markdown');
  } else if (act === 'rerun') {
    const res = await chrome.runtime.sendMessage({ type: 'rerun-check', id: c.id });
    if (res && res.id) location.hash = `check=${res.id}`;
    else toast((res && res.error) || 'Could not start it again');
  } else if (act === 'open-google') {
    const urls = c.searches.filter((s) => !currentKeyword || s.keyword === currentKeyword).map((s) => s.url);
    for (const u of urls.slice(0, 6)) chrome.tabs.create({ url: u, active: false });
    toast(`Opened ${Math.min(6, urls.length)} Google page${urls.length > 1 ? 's' : ''} in new tabs`);
  } else if (act === 'cancel') {
    await chrome.runtime.sendMessage({ type: 'cancel-check', id: c.id });
    toast('Check cancelled');
  } else if (act === 'delete') {
    await chrome.runtime.sendMessage({ type: 'delete-check', id: c.id });
    location.hash = '';
    toast('Check deleted');
  }
  $('more-menu').hidden = true;
});

$('show-window').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'show-tab', id: currentId }));
$('home').addEventListener('click', (e) => {
  e.preventDefault();
  if (location.hash) location.hash = '';
  else showNew();
});
$('new-btn').addEventListener('click', () => {
  if (location.hash) location.hash = '';
  else showNew();
});

// ---------- Settings ----------

$('settings-btn').addEventListener('click', async () => {
  const got = await chrome.storage.local.get('ssj_settings');
  const s = Object.assign({ gapMin: 2, gapMax: 4, showGoogle: true }, got.ssj_settings || {});
  const f = $('settings').querySelector('form');
  f.gapMin.value = s.gapMin;
  f.gapMax.value = s.gapMax;
  f.showGoogle.checked = s.showGoogle !== false;
  $('settings').showModal();
});
$('settings').addEventListener('close', async () => {
  if ($('settings').returnValue !== 'save') return;
  const f = $('settings').querySelector('form');
  let gapMin = Math.min(60, Math.max(1, Number(f.gapMin.value) || 2));
  let gapMax = Math.min(90, Math.max(1, Number(f.gapMax.value) || 4));
  if (gapMax < gapMin) [gapMin, gapMax] = [gapMax, gapMin];
  await chrome.storage.local.set({ ssj_settings: { gapMin, gapMax, showGoogle: f.showGoogle.checked } });
  toast('Settings saved');
});

// ---------- Start ----------

async function load() {
  const got = await chrome.storage.local.get('ssj_checks');
  checks = got.ssj_checks || [];
}

async function paintStatus() {
  SSJCommon.paintStatus($('status'), $('status-text'), await SSJCommon.bridgeStatus());
}

(async () => {
  paintIcons(document);
  form = SSJForm.mount($('new-form'), { onStarted: (id) => (location.hash = `check=${id}`) });
  await load();
  route();
  paintStatus();
  window.addEventListener('hashchange', route);
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'session' && changes.ssj_bridge) paintStatus();
    if (area === 'local' && changes.ssj_checks) {
      checks = changes.ssj_checks.newValue || [];
      // A check that was just created may arrive here before the hash points to it.
      const m = /check=([a-z0-9]+)/.exec(location.hash);
      if (m && m[1] !== currentId && checks.some((c) => c.id === m[1])) route();
      else if (currentId) {
        paintHistory();
        paintCheck();
      } else paintHistory();
    }
  });
})();
