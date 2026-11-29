// SSJ Serp Checker extension: background worker.
//
// Runs ranking checks one search at a time in its own Chrome window, reads each Google
// results page with the shared page reader, and keeps the results so the extension's
// screens and the Claude connector can use them.
//
// Clean view (the default): Google loads inside the extension's own page, in an embedded
// frame, the way SERP simulators show it. The frame gets exactly the cookies a third-party
// frame would get: no sign-in cookies, so Google shows the signed-out page, but the normal
// browser cookies, so Google does not mistake the checks for a robot. Google's replies
// cannot write cookies back. Your own tabs and sign-in are not touched.
// My Google view: the search opens as a normal tab, with your own Google view.
//
// The extension never solves or gets around Google's bot checks. If Google asks, the
// window comes to the front so you can answer it yourself, and the check carries on.

/* global SSJSearch, SSJReport */
importScripts('shared/locations.js', 'shared/search.js', 'shared/report.js');

const VERSION = chrome.runtime.getManifest().version;
const CHECKS_KEY = 'ssj_checks';
const SETTINGS_KEY = 'ssj_settings';
const MAX_CHECKS = 30;
const HUMAN_WAIT_MS = 5 * 60 * 1000;
const RULE_FRAME = 9001;
// Kept even when not marked for third-party use: consent choice, anti-abuse session and the robot-check pass.
const ALWAYS_KEEP = /^(AEC|SOCS|CONSENT|GOOGLE_ABUSE_EXEMPTION)$/;
const DEFAULT_SETTINGS = { gapMin: 3, gapMax: 6, showWindow: false, resolveLinks: true };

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
      const j = list.map((c) => ['queued', 'running', 'waiting_human'].includes(c.status)).lastIndexOf(false);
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
  return Object.assign({}, DEFAULT_SETTINGS, got[SETTINGS_KEY] || {});
}

// ---------- Creating checks ----------

const newId = () => Math.random().toString(36).slice(2, 10);

/** A check typed into the extension's own form. */
async function startFromForm(input) {
  const plan = SSJSearch.planSearches(input);
  const check = {
    id: newId(),
    created: Date.now(),
    updated: Date.now(),
    source: 'you',
    view: input.view === 'signed_in' ? 'signed_in' : 'clean',
    label: plan.region.label,
    keywords: [...new Set(plan.searches.map((s) => s.keyword))],
    sections: plan.sections,
    pages: plan.pages,
    searches: plan.searches.map((s, index) => ({ index, url: s.url, keyword: s.keyword, vertical: s.vertical, page: s.page })),
    results: plan.searches.map(() => null),
    status: 'queued',
    current: null,
    message: '',
    input: { keywords: input.keywords, country: input.country, city: input.city || '', language: input.language || '', sections: plan.sections, pages: plan.pages, view: input.view === 'signed_in' ? 'signed_in' : 'clean' },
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
    view: job.view === 'signed_in' ? 'signed_in' : 'clean',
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
  if (!check.searches.every((s) => /^https:\/\/www\.google\.com\/search\?/.test(s.url))) {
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

// ---------- Running a check ----------

async function runCheck(id) {
  let check = await getCheck(id);
  if (!check || !['queued', 'running', 'waiting_human'].includes(check.status)) return;
  const settings = await getSettings();
  check = await updateCheck(id, { status: 'running', message: '' });
  let worker = null;
  let stopped = null;
  try {
    worker = await openWorker(settings.showWindow);
    await updateCheck(id, { windowId: worker.windowId });

    for (const s of check.searches) {
      check = await getCheck(id);
      if (!check || check.status === 'cancelled') {
        stopped = 'The check was cancelled in the extension.';
        break;
      }
      if (check.results[s.index]) continue;
      const where = s.vertical === 'all' ? 'main results' : `${s.vertical} tab`;
      await updateCheck(id, { current: s.index, status: 'running', message: `Reading "${s.keyword}", ${where}, page ${s.page}` });
      await bridgeEvent(check, 'progress', { index: s.index, message: `Reading "${s.keyword}", ${where}, page ${s.page}` });

      if (check.view === 'clean') await frameCookies(worker.tabId);
      let res = await readSearch(worker.tabId, s.url, check.view);
      // Google asked for a robot check or a cookie choice: the user answers it, then we read again.
      for (let tries = 0; res && (res.packed.s === 'bot_check' || res.packed.s === 'consent') && tries < 2; tries++) {
        const cleared = await waitForHuman(id, worker, res.packed.s, check.view, s.url);
        if (!cleared) break;
        if (check.view === 'clean') await frameCookies(worker.tabId);
        res = await readSearch(worker.tabId, s.url, check.view);
      }
      if (res && (res.packed.s === 'bot_check' || res.packed.s === 'consent')) {
        stopped = res.packed.s === 'bot_check'
          ? 'Google asked to confirm you are a person and it was not completed within 5 minutes.'
          : 'Google showed a cookie consent screen and no choice was made within 5 minutes.';
        break;
      }
      if (!res) {
        res = { packed: { v: '0', s: 'nothing_read', ais: [], o: [], q: [], vi: [], nw: [], fo: [], w: ['nothing_read'] }, hidden: [] };
      }
      // The keyword, tab and page come from the plan, never from the page (a robot-check page has its own "q").
      Object.assign(res.packed, { k: s.keyword, t: s.vertical, p: s.page });
      if (check.view === 'clean' && settings.resolveLinks && res.hidden && res.hidden.length) {
        await resolveHidden(res);
      }
      res.packed.src = 'ext';
      if (check.view === 'signed_in' && res.packed.si == null) res.packed.si = 1;
      const packed = res.packed;
      await updateCheck(id, (c) => {
        c.results[s.index] = packed;
        return c;
      });
      await bridgeEvent(check, 'result', { index: s.index, data: packed });
      const last = s.index === check.searches[check.searches.length - 1].index;
      if (!last) {
        const gap = settings.gapMin + Math.random() * Math.max(0, settings.gapMax - settings.gapMin);
        await sleep(Math.round(gap * 1000));
      }
    }
  } catch (e) {
    log('run error', e);
    await updateCheck(id, { status: 'failed', message: String((e && e.message) || e).slice(0, 200), current: null });
    await bridgeEvent(check, 'error', { message: String((e && e.message) || e) });
    await cleanup(worker);
    return;
  }
  await cleanup(worker);
  const final = await updateCheck(id, (c) => {
    c.current = null;
    c.windowId = null;
    if (c.status === 'cancelled') return c;
    c.status = stopped ? 'stopped' : 'done';
    c.message = stopped || '';
    c.finished = Date.now();
    return c;
  });
  await bridgeEvent(final || check, 'done', { status: stopped ? 'stopped' : 'done', message: stopped || '' });
}

async function cleanup(worker) {
  await clearFrameCookies();
  if (worker) {
    try {
      await chrome.windows.remove(worker.windowId);
    } catch (e) {
      /* already closed */
    }
  }
}

/** The extension's own window for searching, minimised unless the settings say show it. */
async function openWorker(show) {
  const url = chrome.runtime.getURL('worker.html');
  let win;
  try {
    win = show ? await chrome.windows.create({ url, focused: false, width: 1100, height: 900 }) : await chrome.windows.create({ url, focused: false, state: 'minimized' });
  } catch (e) {
    win = await chrome.windows.create({ url, focused: false, width: 1100, height: 900 });
  }
  const tabId = win.tabs && win.tabs[0] ? win.tabs[0].id : (await chrome.tabs.query({ windowId: win.id }))[0].id;
  try {
    await chrome.tabs.update(tabId, { autoDiscardable: false });
  } catch (e) {
    /* older Chrome */
  }
  return { windowId: win.id, tabId };
}

function waitForLoad(tabId, ms) {
  return new Promise((resolve) => {
    const done = (ok) => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(ok);
    };
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') done(true);
    };
    const timer = setTimeout(() => done(false), ms);
    chrome.tabs.onUpdated.addListener(listener);
  });
}

const FRAME_PAGE = chrome.runtime.getURL('frame.html');

/** The Google frame inside the extension's frame page, once it has loaded. */
async function googleFrame(tabId, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    let frames = [];
    try {
      frames = (await chrome.webNavigation.getAllFrames({ tabId })) || [];
    } catch (e) {
      frames = [];
    }
    const f = frames.find((x) => x.frameId !== 0 && /^https:\/\/(www|consent)\.google\.com\//.test(x.url) && x.parentFrameId === 0);
    if (f) {
      try {
        const [r] = await chrome.scripting.executeScript({ target: { tabId, frameIds: [f.frameId] }, func: () => document.readyState });
        if (r && r.result === 'complete') return f;
      } catch (e) {
        /* frame still loading */
      }
    }
    await sleep(400);
  }
  return null;
}

async function runReader(tabId, frameId) {
  const target = frameId != null ? { tabId, frameIds: [frameId] } : { tabId };
  await chrome.scripting.executeScript({ target, files: ['shared/reader-core.js'] });
  const [r] = await chrome.scripting.executeScript({ target, func: (m) => ssjReadPage(m), args: ['object'] }); // eslint-disable-line no-undef
  return r && r.result ? r.result : null;
}

/** The address Google is loaded from: embedded (clean view) or a normal tab (My Google view). */
const embeddedUrl = (url) => `${FRAME_PAGE}?u=${encodeURIComponent(`${url}&igu=1`)}`;

/** Opens one search and reads it. Retries once if the page was not ready. */
async function readSearch(tabId, url, view) {
  const loaded = waitForLoad(tabId, 30000);
  await chrome.tabs.update(tabId, { url: view === 'clean' ? embeddedUrl(url) : url });
  await loaded;
  let res = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (view === 'clean') {
        const f = await googleFrame(tabId, 20000);
        res = f ? await runReader(tabId, f.frameId) : null;
      } else {
        await sleep(700);
        res = await runReader(tabId);
      }
    } catch (e) {
      log('reader error', e && e.message);
      res = null;
    }
    if (res && res.packed && res.packed.s !== 'nothing_read') return res;
    await sleep(2000);
  }
  return res;
}

/** Is Google still showing its robot check or consent screen in this tab? */
async function stillBlocked(tabId, view) {
  try {
    let target = { tabId };
    if (view === 'clean') {
      const f = await googleFrame(tabId, 3000);
      if (!f) return true;
      target = { tabId, frameIds: [f.frameId] };
    }
    const [r] = await chrome.scripting.executeScript({
      target,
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

/** Google asked for a robot check or a consent choice: bring the window up and wait for the user. */
async function waitForHuman(id, worker, kind, view) {
  const message = kind === 'bot_check'
    ? 'Google wants to confirm you are a person. Complete it in the SSJ Serp Checker window and the check carries on.'
    : 'Google is asking for a cookie choice. Pick an option in the SSJ Serp Checker window and the check carries on.';
  const check = await updateCheck(id, { status: 'waiting_human', message });
  await bridgeEvent(check, 'human', { message });
  // Normal cookies while the user answers, so Google can remember the answer.
  await clearFrameCookies();
  try {
    await chrome.windows.update(worker.windowId, { state: 'normal', focused: true, drawAttention: true });
    await chrome.tabs.update(worker.tabId, { active: true });
  } catch (e) {
    /* window gone */
  }
  try {
    chrome.notifications.create(`ssj-human-${id}`, { type: 'basic', iconUrl: 'icons/icon128.png', title: 'SSJ Serp Checker needs you', message, priority: 2 });
  } catch (e) {
    /* notifications off */
  }
  const end = Date.now() + HUMAN_WAIT_MS;
  let cleared = false;
  while (Date.now() < end) {
    await sleep(2500);
    const c = await getCheck(id);
    if (!c || c.status === 'cancelled') return false;
    try {
      await chrome.tabs.get(worker.tabId);
    } catch (e) {
      return false;
    }
    if (!(await stillBlocked(worker.tabId, view))) {
      cleared = true;
      break;
    }
  }
  if (!cleared) return false;
  const settings = await getSettings();
  if (!settings.showWindow) {
    try {
      await chrome.windows.update(worker.windowId, { state: 'minimized' });
    } catch (e) {
      /* fine */
    }
  }
  await updateCheck(id, { status: 'running', message: '' });
  return true;
}

// ---------- Clean view: the cookies a third-party frame gets ----------
// An extension with Google permission would send Google every cookie, sign-in included.
// A third-party frame (how SERP simulators load Google) only sends cookies marked for
// third-party use, which leaves the sign-in out. This rule makes the frame match that.

async function frameCookieHeader() {
  const all = await chrome.cookies.getAll({ url: 'https://www.google.com/' });
  const byName = new Map();
  for (const c of all) {
    if (c.sameSite !== 'no_restriction' && !ALWAYS_KEEP.test(c.name)) continue;
    if (!byName.has(c.name) || c.domain === 'www.google.com') byName.set(c.name, c);
  }
  return [...byName.values()].map((c) => `${c.name}=${c.value}`).join('; ');
}

async function frameCookies(tabId) {
  const value = await frameCookieHeader();
  const types = ['sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'media', 'websocket', 'other'];
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [RULE_FRAME],
    addRules: [
      {
        id: RULE_FRAME,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [value ? { header: 'cookie', operation: 'set', value } : { header: 'cookie', operation: 'remove' }],
          responseHeaders: [{ header: 'set-cookie', operation: 'remove' }],
        },
        condition: { tabIds: [tabId], requestDomains: ['google.com'], resourceTypes: types },
      },
    ],
  });
}

async function clearFrameCookies() {
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [RULE_FRAME] });
  } catch (e) {
    /* nothing to remove */
  }
}

// ---------- Hidden result links ----------
// Signed out, Google sends result links through its own redirect (google.com/goto?...).
// The extension asks that redirect where it leads, without opening the page itself.

const gotoWaiters = new Map();
chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    const key = d.url.split('#')[0];
    const w = gotoWaiters.get(key);
    if (!w) return;
    const loc = (d.responseHeaders || []).find((h) => h.name.toLowerCase() === 'location');
    w(loc ? loc.value : null);
  },
  { urls: ['https://www.google.com/goto*'] },
  ['responseHeaders']
);

function cleanTarget(raw, base) {
  try {
    let u = new URL(raw, base);
    if (/^(www\.)?google\./.test(u.hostname)) {
      const q = u.searchParams.get('q') || u.searchParams.get('url');
      if (u.pathname !== '/url' || !q) return null;
      u = new URL(q);
      if (/^(www\.)?google\./.test(u.hostname)) return null;
    }
    if (!/^https?:$/.test(u.protocol)) return null;
    if (/(^|\.)youtube\.com$/.test(u.hostname) && u.pathname === '/watch' && u.searchParams.get('v')) return `https://youtu.be/${u.searchParams.get('v')}`;
    return u.origin + u.pathname;
  } catch (e) {
    return null;
  }
}

function resolveOne(href) {
  const key = href.split('#')[0];
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v) => {
      if (settled) return;
      settled = true;
      gotoWaiters.delete(key);
      resolve(v);
    };
    gotoWaiters.set(key, (loc) => finish(loc ? cleanTarget(loc, href) : null));
    setTimeout(() => finish(null), 6000);
    fetch(href, { credentials: 'omit', redirect: 'manual', cache: 'no-store' })
      .catch(() => null)
      .then(() => setTimeout(() => finish(null), 400));
  });
}

async function resolveHidden(res) {
  const jobs = res.hidden.slice(0, 60);
  const results = new Map();
  let next = 0;
  const workerFn = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      if (!results.has(j.href)) results.set(j.href, await resolveOne(j.href));
    }
  };
  await Promise.all([workerFn(), workerFn(), workerFn(), workerFn()]);
  let found = 0;
  for (const j of jobs) {
    const url = results.get(j.href);
    const row = res.packed[j.key] && res.packed[j.key][j.i];
    if (url && row) {
      row[1] = url;
      found++;
    }
  }
  // Every hidden link was found: the "links hidden" note no longer applies.
  if (found === jobs.length && Array.isArray(res.packed.w)) res.packed.w = res.packed.w.filter((w) => w !== 'links_hidden');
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
        return { id: await startFromForm(msg.input || {}) };
      case 'cancel-check': {
        const c = await updateCheck(msg.id, (x) => {
          if (['queued', 'running', 'waiting_human'].includes(x.status)) {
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
        const input = c.input || { keywords: c.keywords, country: first.get('gl'), language: first.get('hl'), sections: c.sections, pages: c.pages || 1, view: c.view };
        return { id: await startFromForm(input) };
      }
      case 'delete-check': {
        writeChain = writeChain.then(async () => {
          const list = (await readChecks()).filter((c) => c.id !== msg.id || ['running', 'waiting_human'].includes(c.status));
          await chrome.storage.local.set({ [CHECKS_KEY]: list });
        });
        await writeChain;
        return { ok: true };
      }
      case 'show-window': {
        const c = await getCheck(msg.id);
        if (c && c.windowId) await chrome.windows.update(c.windowId, { state: 'normal', focused: true });
        return { ok: true };
      }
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
    if (['queued', 'running', 'waiting_human'].includes(c.status)) {
      if (c.windowId) {
        try {
          await chrome.windows.remove(c.windowId);
        } catch (e) {
          /* gone */
        }
      }
      await updateCheck(c.id, { status: 'queued', windowId: null });
      enqueue(c.id);
    }
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('ssj-keepalive', { periodInMinutes: 1 });
  ensureOffscreen();
});
chrome.runtime.onStartup.addListener(() => ensureOffscreen());
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'ssj-keepalive') ensureOffscreen();
});
chrome.notifications.onClicked.addListener(async (nid) => {
  const id = nid.replace(/^ssj-human-/, '');
  const c = await getCheck(id);
  if (c && c.windowId) chrome.windows.update(c.windowId, { state: 'normal', focused: true });
});

clearFrameCookies();
ensureOffscreen();
resumeUnfinished();
