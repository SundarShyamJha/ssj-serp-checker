// SSJ Serp Checker extension: background worker.
//
// Runs ranking checks one Google page at a time, in a normal tab of your own Chrome window,
// reads each results page with the shared page reader, and keeps the results so the side
// panel, the full report page and the Claude connector can use them.
//
// The search uses your own Chrome session, the way Nightwatch's search simulator does, with
// personalisation switched off (pws=0) and the location set in the address (gl, hl, uule).
// Signed in to Google, every result links straight to its page, so every link comes back.
//
// Checks you start from the side panel open Google in a tab next to the panel, so you see
// the real results page beside the list. Checks Claude starts run in a background tab of the
// same window, which closes when the check is done. No extra windows.
//
// The extension never solves or gets around Google's robot checks. If Google asks, the tab
// comes to the front so you can answer it yourself, and the check carries on.

/* global SSJSearch */
importScripts('shared/locations.js', 'shared/search.js', 'shared/report.js');

const VERSION = chrome.runtime.getManifest().version;
const CHECKS_KEY = 'ssj_checks';
const SETTINGS_KEY = 'ssj_settings';
const MAX_CHECKS = 30;
const HUMAN_WAIT_MS = 5 * 60 * 1000;
const DEFAULT_SETTINGS = { gapMin: 2, gapMax: 4, showGoogle: true };
const ACTIVE = ['queued', 'running', 'waiting_human'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[SSJ]', ...a);

// ---------- Storage ----------

let writeChain = Promise.resolve();
async function readChecks() {
  const got = await chrome.storage.local.get(CHECKS_KEY);
  return Array.isArray(got[CHECKS_KEY]) ? got[CHECKS_KEY] : [];
}
/** Changes one check in storage. Writes are queued so two updates never overwrite each other. */
function updateCheck(id, change) {
  writeChain = writeChain.then(async () => {
    const list = await readChecks();
    const i = list.findIndex((c) => c.id === id);
    if (i < 0) return null;
    const next = typeof change === 'function' ? change(list[i]) || list[i] : Object.assign(list[i], change);
    next.updated = Date.now();
    list[i] = next;
    await chrome.storage.local.set({ [CHECKS_KEY]: list });
    return next;
  });
  return writeChain;
}
function addCheck(check) {
  writeChain = writeChain.then(async () => {
    const list = await readChecks();
    list.unshift(check);
    // Keep the newest checks; never drop one that is still running.
    while (list.length > MAX_CHECKS) {
      const j = list.map((c) => ACTIVE.includes(c.status)).lastIndexOf(false);
      if (j < 0) break;
      list.splice(j, 1);
    }
    await chrome.storage.local.set({ [CHECKS_KEY]: list });
    return check;
  });
  return writeChain;
}
async function getCheck(id) {
  return (await readChecks()).find((c) => c.id === id) || null;
}
async function getSettings() {
  const got = await chrome.storage.local.get(SETTINGS_KEY);
  const s = Object.assign({}, DEFAULT_SETTINGS, got[SETTINGS_KEY] || {});
  s.gapMin = Math.min(60, Math.max(1, Number(s.gapMin) || DEFAULT_SETTINGS.gapMin));
  s.gapMax = Math.min(90, Math.max(s.gapMin, Number(s.gapMax) || DEFAULT_SETTINGS.gapMax));
  return s;
}

// ---------- Creating checks ----------

const newId = () => Math.random().toString(36).slice(2, 10);

/** A check typed into the side panel or the full report page. */
async function startFromForm(input, windowId) {
  const plan = SSJSearch.planSearches(input);
  const check = {
    id: newId(),
    created: Date.now(),
    updated: Date.now(),
    source: 'you',
    windowId: Number.isInteger(windowId) ? windowId : null,
    label: plan.region.label,
    keywords: [...new Set(plan.searches.map((s) => s.keyword))],
    sections: plan.sections,
    pages: plan.pages,
    searches: plan.searches.map((s, index) => ({ index, url: s.url, keyword: s.keyword, vertical: s.vertical, page: s.page })),
    results: plan.searches.map(() => null),
    status: 'queued',
    current: null,
    message: '',
    input: { keywords: input.keywords, country: input.country, city: input.city || '', language: input.language || '', sections: plan.sections, pages: plan.pages },
  };
  await addCheck(check);
  enqueue(check.id);
  return check.id;
}

/** A check Claude sent through the connector. */
async function startFromBridge(port, job) {
  const list = await readChecks();
  const known = list.find((c) => c.bridge && c.bridge.job === job.id);
  if (known) return known.id;
  const check = {
    id: newId(),
    created: Date.now(),
    updated: Date.now(),
    source: 'claude',
    bridge: { port, job: job.id },
    windowId: null,
    label: job.label || '',
    keywords: job.keywords || [...new Set(job.searches.map((s) => s.keyword))],
    sections: job.sections || ['all'],
    searches: job.searches.map((s, index) => ({ index, url: s.url, keyword: s.keyword, vertical: s.vertical, page: s.page })),
    results: job.searches.map(() => null),
    status: 'queued',
    current: null,
    message: '',
  };
  // Only search Google: the connector builds these, but check anyway.
  if (!check.searches.length || !check.searches.every((s) => /^https:\/\/www\.google\.com\/search\?/.test(s.url))) {
    await bridgeEvent(check, 'error', { message: 'The extension only runs Google search URLs.' });
    return null;
  }
  await addCheck(check);
  enqueue(check.id);
  return check.id;
}

// ---------- Talking back to the connector ----------

async function bridgeEvent(check, type, extra) {
  if (!check || !check.bridge) return;
  try {
    await fetch(`http://127.0.0.1:${check.bridge.port}/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SSJ': '1' },
      body: JSON.stringify(Object.assign({ job: check.bridge.job, type }, extra || {})),
    });
  } catch (e) {
    log('connector not reachable for event', type);
  }
}

// ---------- The queue (one check at a time) ----------

const queue = [];
let running = null;

function enqueue(id) {
  if (!queue.includes(id) && running !== id) queue.push(id);
  pump();
}

async function pump() {
  if (running) return;
  const id = queue.shift();
  if (!id) return;
  running = id;
  try {
    await runCheck(id);
  } catch (e) {
    log('check failed', e);
  } finally {
    running = null;
    pump();
  }
}

// ---------- The Google tab ----------

/** A normal Chrome window to search in: the one asked for, else the last one you used. */
async function pickWindow(wanted) {
  if (Number.isInteger(wanted)) {
    try {
      const w = await chrome.windows.get(wanted);
      if (w && w.type === 'normal') return w.id;
    } catch (e) {
      /* closed */
    }
  }
  try {
    const w = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (w && w.id != null) return w.id;
  } catch (e) {
    /* no window */
  }
  const all = await chrome.windows.getAll({ windowTypes: ['normal'] });
  if (all.length) return all[0].id;
  const w = await chrome.windows.create({ focused: false, type: 'normal' });
  return w.id;
}

async function tabAlive(tabId) {
  try {
    return !!(await chrome.tabs.get(tabId));
  } catch (e) {
    return false;
  }
}

/**
 * Opens the tab the check searches in. From the side panel it sits next to your tab and shows
 * the results page as it is read (unless "Show Google" is off). From Claude it stays in the
 * background and closes at the end.
 */
async function openSearchTab(check, settings, firstUrl) {
  const fromPanel = check.source === 'you';
  // Reuse the tab this check (or the last side panel check) already had, if it is still open.
  const prev = (await chrome.storage.session.get('ssj_tab')).ssj_tab;
  if (fromPanel && prev && prev.owner === 'panel' && (await tabAlive(prev.tabId))) {
    const t = await chrome.tabs.get(prev.tabId);
    if (!Number.isInteger(check.windowId) || t.windowId === check.windowId) {
      if (settings.showGoogle) await chrome.tabs.update(t.id, { active: true }).catch(() => {});
      return { tabId: t.id, windowId: t.windowId, fromPanel, reused: true };
    }
  }
  const windowId = await pickWindow(check.windowId);
  let index;
  if (fromPanel) {
    const [here] = await chrome.tabs.query({ windowId, active: true });
    if (here) index = here.index + 1;
  }
  const tab = await chrome.tabs.create({ windowId, url: firstUrl, active: fromPanel && settings.showGoogle, ...(index != null ? { index } : {}) });
  try {
    await chrome.tabs.update(tab.id, { autoDiscardable: false });
  } catch (e) {
    /* older Chrome */
  }
  if (fromPanel) await chrome.storage.session.set({ ssj_tab: { tabId: tab.id, owner: 'panel' } });
  return { tabId: tab.id, windowId, fromPanel, reused: false, opened: firstUrl };
}

const sameSearch = (href, url) => {
  try {
    const a = new URL(href);
    const b = new URL(url);
    if (a.hostname !== b.hostname || a.pathname !== b.pathname) return false;
    return ['q', 'udm', 'tbm', 'start'].every((k) => (a.searchParams.get(k) || '') === (b.searchParams.get(k) || ''));
  } catch (e) {
    return false;
  }
};

/** Where the tab is right now, and whether its page is ready to read. */
async function pageState(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: () => ({ href: location.href, ready: document.readyState, old: !!window.__ssjOld }) });
    return r && r.result ? r.result : null;
  } catch (e) {
    return null;
  }
}

const isBlockPage = (href) => /^https:\/\/(www\.)?google\.com\/sorry\//.test(href) || /^https:\/\/consent\.google\.com\//.test(href);

/** Waits until the tab shows this search (or Google's robot check / consent page) and the page has its content. */
async function waitForSearch(tabId, url, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!(await tabAlive(tabId))) return 'closed';
    const st = await pageState(tabId);
    if (st && !st.old && st.ready !== 'loading' && (sameSearch(st.href, url) || isBlockPage(st.href))) return 'ready';
    await sleep(150);
  }
  return 'timeout';
}

async function runReader(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['shared/reader-core.js'] });
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func: (m) => ssjReadPage(m), args: ['object'] }); // eslint-disable-line no-undef
  return r && r.result ? r.result : null;
}

/** Opens one search in the tab and reads it. Reads again once if the page was not ready. */
async function readSearch(tabId, url, alreadyOpening) {
  if (!(await tabAlive(tabId))) return { closed: true };
  if (!alreadyOpening) {
    // Mark the page on screen now, so the old page is never read by mistake while the new one loads.
    await chrome.scripting.executeScript({ target: { tabId }, func: () => { window.__ssjOld = true; } }).catch(() => {});
    try {
      await chrome.tabs.update(tabId, { url });
    } catch (e) {
      if (!(await tabAlive(tabId))) return { closed: true };
      throw e;
    }
  }
  const state = await waitForSearch(tabId, url, 30000);
  if (state === 'closed') return { closed: true };
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      res = await runReader(tabId);
    } catch (e) {
      log('reader error', e && e.message);
      res = null;
    }
    if (res && res.packed && res.packed.s !== 'nothing_read') return res;
    if (!(await tabAlive(tabId))) return { closed: true };
    await sleep(1500);
  }
  return res;
}

/** Is Google still showing its robot check or consent screen in this tab? */
async function stillBlocked(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () =>
        location.pathname.startsWith('/sorry') ||
        location.hostname.startsWith('consent.') ||
        !!document.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"], form[action*="consent"]'),
    });
    return !r || r.result !== false;
  } catch (e) {
    return true;
  }
}

/** Google asked for a robot check or a consent choice: bring the tab up and wait for you. */
async function waitForHuman(id, tab, kind) {
  const message = kind === 'bot_check'
    ? 'Google wants to confirm you are a person. Answer it in the Google tab and the check carries on.'
    : 'Google is asking for a cookie choice. Pick an option in the Google tab and the check carries on.';
  const check = await updateCheck(id, { status: 'waiting_human', message });
  await bridgeEvent(check, 'human', { message });
  await showTab(tab.tabId);
  try {
    chrome.notifications.create(`ssj-human-${id}`, { type: 'basic', iconUrl: 'icons/icon128.png', title: 'SSJ Serp Checker needs you', message, priority: 2 });
  } catch (e) {
    /* notifications off */
  }
  const end = Date.now() + HUMAN_WAIT_MS;
  while (Date.now() < end) {
    await sleep(1500);
    const c = await getCheck(id);
    if (!c || c.status === 'cancelled') return false;
    if (!(await tabAlive(tab.tabId))) return false;
    if (!(await stillBlocked(tab.tabId))) {
      await updateCheck(id, { status: 'running', message: '' });
      return true;
    }
  }
  return false;
}

async function showTab(tabId) {
  try {
    const t = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(t.windowId, { focused: true, drawAttention: true, state: 'normal' });
  } catch (e) {
    /* tab gone */
  }
}

// ---------- Running a check ----------

const NOTHING = (s) => ({ packed: { v: VERSION, s: 'nothing_read', k: s.keyword, t: s.vertical, p: s.page, ais: [], o: [], q: [], vi: [], nw: [], fo: [], w: ['nothing_read'] } });

async function runCheck(id) {
  let check = await getCheck(id);
  if (!check || !ACTIVE.includes(check.status)) return;
  const settings = await getSettings();
  check = await updateCheck(id, { status: 'running', message: '' });
  let tab = null;
  let stopped = null;
  try {
    const todo = check.searches.filter((s) => !check.results[s.index]);
    if (todo.length) tab = await openSearchTab(check, settings, todo[0].url);
    if (tab) await updateCheck(id, { tabId: tab.tabId });
    let first = true;

    for (const s of todo) {
      check = await getCheck(id);
      if (!check || check.status === 'cancelled') {
        stopped = 'The check was cancelled.';
        break;
      }
      const where = s.vertical === 'all' ? 'main results' : `${s.vertical} tab`;
      const msg = `Reading "${s.keyword}", ${where}, page ${s.page}`;
      await updateCheck(id, { current: s.index, status: 'running', message: msg });
      await bridgeEvent(check, 'progress', { index: s.index, message: msg });

      let res = await readSearch(tab.tabId, s.url, first && tab.opened === s.url);
      first = false;
      // Google asked for a robot check or a cookie choice: you answer it, then we read again.
      for (let tries = 0; res && res.packed && (res.packed.s === 'bot_check' || res.packed.s === 'consent') && tries < 2; tries++) {
        const cleared = await waitForHuman(id, tab, res.packed.s);
        if (!cleared) break;
        res = await readSearch(tab.tabId, s.url, false);
      }
      if (res && res.closed) {
        stopped = 'The Google tab was closed before the check finished.';
        break;
      }
      if (res && res.packed && (res.packed.s === 'bot_check' || res.packed.s === 'consent')) {
        stopped = res.packed.s === 'bot_check'
          ? 'Google asked to confirm you are a person and it was not answered within 5 minutes.'
          : 'Google showed a cookie consent screen and no choice was made within 5 minutes.';
        break;
      }
      if (!res || !res.packed) res = NOTHING(s);
      // The keyword, tab and page come from the plan, never from the page (a robot-check page has its own "q").
      Object.assign(res.packed, { k: s.keyword, t: s.vertical, p: s.page, src: 'ext' });
      const packed = res.packed;
      await updateCheck(id, (c) => {
        c.results[s.index] = packed;
        return c;
      });
      await bridgeEvent(check, 'result', { index: s.index, data: packed });
      if (s !== todo[todo.length - 1]) {
        const gap = settings.gapMin + Math.random() * Math.max(0, settings.gapMax - settings.gapMin);
        await sleep(Math.round(gap * 1000));
      }
    }
  } catch (e) {
    log('run error', e);
    await updateCheck(id, { status: 'failed', message: String((e && e.message) || e).slice(0, 200), current: null, tabId: null });
    await bridgeEvent(check, 'error', { message: String((e && e.message) || e) });
    await finishTab(tab, check, false);
    return;
  }
  const final = await updateCheck(id, (c) => {
    c.current = null;
    if (c.status === 'cancelled') return c;
    c.status = stopped ? 'stopped' : 'done';
    c.message = stopped || '';
    c.finished = Date.now();
    return c;
  });
  await finishTab(tab, final || check, !stopped);
  await bridgeEvent(final || check, 'done', { status: stopped ? 'stopped' : 'done', message: stopped || '' });
}

/**
 * After a check: a side panel check leaves Google open on the main results page, beside the
 * panel. A Claude check closes its background tab, unless you brought it to the front.
 */
async function finishTab(tab, check, ok) {
  if (!tab || !(await tabAlive(tab.tabId))) return;
  if (tab.fromPanel) {
    const firstMain = (check.searches || []).find((s) => s.vertical === 'all') || (check.searches || [])[0];
    if (ok && firstMain) {
      const st = await pageState(tab.tabId);
      if (!st || !sameSearch(st.href, firstMain.url)) await chrome.tabs.update(tab.tabId, { url: firstMain.url }).catch(() => {});
    }
    return;
  }
  try {
    const t = await chrome.tabs.get(tab.tabId);
    if (!t.active) await chrome.tabs.remove(tab.tabId);
  } catch (e) {
    /* gone */
  }
}

/** Shows one search on Google: in the panel's Google tab if it is open, else a new tab next to you. */
async function showOnGoogle(url, windowId) {
  if (!/^https:\/\/www\.google\.com\/search\?/.test(url || '')) return { error: 'Not a Google search address.' };
  const prev = (await chrome.storage.session.get('ssj_tab')).ssj_tab;
  if (prev && (await tabAlive(prev.tabId)) && !(running && (await getCheck(running) || {}).tabId === prev.tabId)) {
    const t = await chrome.tabs.update(prev.tabId, { url, active: true });
    await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
    return { ok: true };
  }
  const win = await pickWindow(windowId);
  const [here] = await chrome.tabs.query({ windowId: win, active: true });
  const t = await chrome.tabs.create({ windowId: win, url, active: true, ...(here ? { index: here.index + 1 } : {}) });
  await chrome.storage.session.set({ ssj_tab: { tabId: t.id, owner: 'panel' } });
  return { ok: true };
}

// ---------- The connector link (kept alive in an offscreen page) ----------

async function ensureOffscreen() {
  try {
    const have = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
    if (have.length) return;
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['WORKERS'],
      justification: 'Keeps the local connection to the SSJ Serp Checker connector on this computer, so Claude can run checks.',
    });
  } catch (e) {
    if (!/single offscreen/i.test(String(e && e.message))) log('offscreen', e && e.message);
  }
}

async function setBridgeStatus(ports) {
  await chrome.storage.session.set({ ssj_bridge: { ports, connected: ports.length > 0, at: Date.now() } });
}

// ---------- Messages from the extension's pages ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    switch (msg && msg.type) {
      case 'start-check':
        return { id: await startFromForm(msg.input || {}, msg.windowId) };
      case 'cancel-check': {
        const c = await updateCheck(msg.id, (x) => {
          if (ACTIVE.includes(x.status)) {
            x.status = 'cancelled';
            x.message = 'Cancelled.';
          }
          return x;
        });
        const i = queue.indexOf(msg.id);
        if (i >= 0) queue.splice(i, 1);
        if (c && c.bridge && running !== msg.id) await bridgeEvent(c, 'done', { status: 'stopped', message: 'The check was cancelled in the extension.' });
        return { ok: true };
      }
      case 'rerun-check': {
        const c = await getCheck(msg.id);
        if (!c) return { error: 'Check not found.' };
        const first = c.searches[0] ? new URL(c.searches[0].url).searchParams : new URLSearchParams();
        const input = c.input || { keywords: c.keywords, country: first.get('gl'), language: first.get('hl'), sections: c.sections, pages: c.pages || 1 };
        return { id: await startFromForm(input, msg.windowId) };
      }
      case 'delete-check': {
        writeChain = writeChain.then(async () => {
          const list = (await readChecks()).filter((c) => c.id !== msg.id || ['running', 'waiting_human'].includes(c.status));
          await chrome.storage.local.set({ [CHECKS_KEY]: list });
        });
        await writeChain;
        return { ok: true };
      }
      case 'show-tab': {
        const c = await getCheck(msg.id);
        if (c && c.tabId && (await tabAlive(c.tabId))) await showTab(c.tabId);
        return { ok: true };
      }
      case 'show-on-google':
        return showOnGoogle(msg.url, msg.windowId);
      case 'bridge-job':
        return { id: await startFromBridge(msg.port, msg.job) };
      case 'bridge-status':
        await setBridgeStatus(msg.ports || []);
        return { ok: true };
      case 'hello':
        return { version: VERSION, client: await clientId() };
      default:
        return { error: 'unknown message' };
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ error: String((e && e.message) || e) }));
  return true;
});

async function clientId() {
  const got = await chrome.storage.local.get('ssj_client');
  if (got.ssj_client) return got.ssj_client;
  const id = newId() + newId();
  await chrome.storage.local.set({ ssj_client: id });
  return id;
}

// ---------- Start-up ----------

async function resumeUnfinished() {
  const list = await readChecks();
  for (const c of list.slice().reverse()) {
    if (ACTIVE.includes(c.status)) {
      await updateCheck(c.id, { status: 'queued' });
      enqueue(c.id);
    }
  }
}

/** The toolbar button opens the side panel. */
function panelOnClick() {
  try {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  } catch (e) {
    /* older Chrome */
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('ssj-keepalive', { periodInMinutes: 1 });
  panelOnClick();
  ensureOffscreen();
});
chrome.runtime.onStartup.addListener(() => {
  panelOnClick();
  ensureOffscreen();
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'ssj-keepalive') ensureOffscreen();
});
chrome.notifications.onClicked.addListener(async (nid) => {
  const id = nid.replace(/^ssj-human-/, '');
  const c = await getCheck(id);
  if (c && c.tabId) showTab(c.tabId);
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const prev = (await chrome.storage.session.get('ssj_tab')).ssj_tab;
  if (prev && prev.tabId === tabId) await chrome.storage.session.remove('ssj_tab');
});

panelOnClick();
ensureOffscreen();
resumeUnfinished();
