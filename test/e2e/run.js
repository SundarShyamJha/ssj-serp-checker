// End-to-end tests: the real extension in a real Chrome, against the pretend Google in
// mock-google.js, plus the real connector talking to it over the local bridge.
// Needs Playwright and Chrome for Testing. Run as root (the mock listens on port 443):
//   node test/e2e/run.js
'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { spawn } = require('child_process');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/opt/npm-tools/node_modules/playwright');
const { start } = require('./mock-google');
const R = require('../../shared/report');

const ROOT = path.join(__dirname, '..', '..');
const EXT = process.env.SSJ_EXT || path.join(ROOT, 'extension');
const SHOTS = path.join(__dirname, 'shots');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
fs.mkdirSync(SHOTS, { recursive: true });
// A throwaway certificate for the pretend Google (test only, never shipped).
if (!fs.existsSync(path.join(__dirname, 'cert.pem'))) {
  require('child_process').execSync(
    'openssl req -x509 -newkey rsa:2048 -nodes -keyout key.pem -out cert.pem -days 30 -subj "/CN=www.google.com" -addext "subjectAltName=DNS:www.google.com,DNS:consent.google.com,DNS:target-site.test"',
    { cwd: __dirname, stdio: 'ignore' }
  );
}

let passed = 0;
let failed = 0;
async function t(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name}\n       ${(e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n       ') : e)}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- A tiny MCP client for the connector ----------
function connector(env) {
  const child = spawn(process.execPath, [process.env.SSJ_CONNECTOR || path.join(ROOT, 'connector', 'server', 'index.js')], { stdio: ['pipe', 'pipe', 'pipe'], env: Object.assign({}, process.env, env) });
  let buf = '';
  const waiting = new Map();
  let nextId = 1;
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const m = JSON.parse(line);
      if (waiting.has(m.id)) {
        waiting.get(m.id)(m);
        waiting.delete(m.id);
      }
    }
  });
  child.stderr.on('data', (d) => process.env.SSJ_DEBUG && process.stderr.write(`[connector] ${d}`));
  const call = (method, params, ms = 120000) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`timeout on ${method}`)), ms);
      waiting.set(id, (m) => {
        clearTimeout(timer);
        resolve(m);
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  const tool = async (name, args, ms) => {
    const r = await call('tools/call', { name, arguments: args || {} }, ms);
    if (r.error) throw new Error(r.error.message);
    return { text: r.result.content[0].text, isError: r.result.isError };
  };
  return { child, call, tool, close: () => child.kill() };
}

// A pretend copy of the extension that only polls the connector (to test two copies at once).
function fakeExtension(port, version, onJob) {
  const http = require('http');
  let stop = false;
  const call = (method, p, body) =>
    new Promise((resolve) => {
      const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, Origin: 'chrome-extension://fakefakefakefake', 'X-SSJ': '1', 'Content-Type': 'application/json' } }, (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => resolve(d ? JSON.parse(d) : {}));
      });
      r.on('error', () => resolve({}));
      if (body) r.write(JSON.stringify(body));
      r.end();
    });
  const got = [];
  (async () => {
    while (!stop) {
      const r = await call('GET', `/poll?client=fake-${version}&v=${version}&b=chrome`);
      if (r && r.job) {
        got.push(r.job);
        if (onJob) await onJob(r.job, (ev) => call('POST', '/event', Object.assign({ job: r.job.id }, ev)));
      }
      if (!r || !Object.keys(r).length) await sleep(200);
    }
  })();
  return { got, stop: () => (stop = true) };
}

(async () => {
  const mock = await start(443);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ssj-e2e-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    executablePath: CHROME,
    headless: false,
    ignoreHTTPSErrors: true,
    viewport: { width: 1360, height: 900 },
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--host-resolver-rules=MAP www.google.com 127.0.0.1, MAP consent.google.com 127.0.0.1, MAP target-site.test 127.0.0.1',
      '--ignore-certificate-errors',
      '--no-proxy-server',
      '--no-first-run',
    ],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 20000 });
  const extId = sw.url().split('/')[2];
  console.log(`extension loaded: ${extId}`);

  // The browser is signed in to Google, the way most people use Chrome.
  const setup = await ctx.newPage();
  await setup.goto('https://www.google.com/__setup');
  await setup.close();

  const app = await ctx.newPage();
  await app.goto(`chrome-extension://${extId}/app.html`);
  await app.evaluate(() => chrome.storage.local.set({ ssj_settings: { gapMin: 1, gapMax: 1, showGoogle: true } }));
  const appWindow = await app.evaluate(async () => (await chrome.windows.getCurrent()).id);

  const getCheck = (id) => app.evaluate(async (cid) => ((await chrome.storage.local.get('ssj_checks')).ssj_checks || []).find((c) => c.id === cid), id);
  const waitStatus = async (id, statuses, ms = 120000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const c = await getCheck(id);
      if (c && statuses.includes(c.status)) return c;
      await sleep(400);
    }
    const c = await getCheck(id);
    throw new Error(`check ${id} stuck in ${c && c.status}: ${c && c.message}`);
  };
  const startCheck = async (input) => {
    const r = await app.evaluate(({ inp, win }) => chrome.runtime.sendMessage({ type: 'start-check', input: inp, windowId: win }), { inp: input, win: appWindow });
    if (!r || !r.id) throw new Error(`start failed: ${JSON.stringify(r)}`);
    return r.id;
  };
  const windowsNow = () => app.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => ({ id: w.id, tabs: w.tabs.map((t) => t.url || t.pendingUrl) })));
  const windowsBefore = (await windowsNow()).length;

  console.log('Signed in: every link, Google beside the panel');
  const mark1 = mock.log.length;
  const t0 = Date.now();
  const id1 = await startCheck({ keywords: ['best rank checker'], country: 'us', sections: ['all', 'forums', 'videos'], pages: 1 });
  const c1 = await waitStatus(id1, ['done', 'stopped', 'failed']);
  const took = Date.now() - t0;
  const s1 = R.summarise(c1.results.filter(Boolean), { sections: c1.sections })[0];
  const searchReqs = mock.log.slice(mark1).filter((l) => l.path === '/search');

  await t('check finishes', () => assert.strictEqual(c1.status, 'done', c1.message));
  await t(`three Google pages read quickly (${(took / 1000).toFixed(1)} s)`, () => assert.ok(took < 25000, `${took} ms`));
  await t('organic results in order, every one with its real link', () => {
    assert.deepStrictEqual(s1.organic.map((r) => r.url), require('./mock-google').ORGANIC.map(([, u]) => u));
    assert.ok(s1.organic.every((r) => !r.link_hidden));
  });
  await t('AI Overview loaded late and every source has its link', () => {
    assert.deepStrictEqual(s1.ai.sources.map((r) => r.url), ['https://zapier.com/blog/best-rank-tracker/', 'https://youtu.be/abc123XYZ00', 'https://ahrefs.com/rank-tracker', 'https://www.semrush.com/position-tracking/']);
    assert.deepStrictEqual(s1.ai.sources.slice(2).map((r) => r.title), ['Ahrefs', 'Semrush']);
  });
  await t('forum block and forums tab read', () => {
    assert.strictEqual(s1.forums.block.length, 2);
    assert.strictEqual(s1.forums.tab.length, 3);
    assert.ok(s1.forums.tab[0].url.startsWith('https://www.reddit.com/r/bigseo/'));
  });
  await t('videos tab read, YouTube links shortened', () => assert.deepStrictEqual(s1.videos.tab.map((r) => r.url), ['https://youtu.be/vid000001', 'https://youtu.be/vid000002']));
  await t('People also ask read', () => assert.deepStrictEqual(s1.paa, ['What is the best free rank checker?', 'How do I check my Google ranking?']));
  await t('report says signed in, location United States, via extension', () => {
    assert.strictEqual(s1.view.signedIn, true);
    assert.strictEqual(s1.view.location, 'United States');
    assert.strictEqual(s1.view.via, 'extension');
  });
  await t('Google is searched as a normal page in a tab, personal results off, location set', () => {
    assert.strictEqual(searchReqs.length, 3 + 1, searchReqs.map((r) => r.query).join(' | '));
    for (const r of searchReqs) {
      assert.strictEqual(r.dest, 'document');
      assert.match(r.query, /[?&]pws=0/);
      assert.match(r.query, /[?&]uule=w\+/);
      assert.ok(!/[?&]igu=1/.test(r.query));
      assert.strictEqual(r.cookies.SID, 'secret-sid');
    }
  });
  await t('no hidden-link lookups were needed', () => assert.strictEqual(mock.log.slice(mark1).filter((l) => l.path === '/goto').length, 0));
  await t('keyword, tab and page come from the plan', () => {
    assert.deepStrictEqual(c1.results.map((r) => [r.k, r.t]), [['best rank checker', 'all'], ['best rank checker', 'videos'], ['best rank checker', 'forums']]);
  });
  await t('no extra window: Google opened as a tab in your window', async () => {
    const wins = await windowsNow();
    assert.strictEqual(wins.length, windowsBefore, JSON.stringify(wins));
    const mine = wins.find((w) => w.id === appWindow);
    assert.ok(mine.tabs.some((u) => /^https:\/\/www\.google\.com\/search\?q=best\+rank\+checker/.test(u)), JSON.stringify(mine.tabs));
  });
  await t('the Google tab is left on the main results page, beside the panel', async () => {
    const tabs = await app.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url || ''));
    const g = tabs.filter((u) => u.includes('google.com/search'));
    assert.strictEqual(g.length, 1, g.join(', '));
    assert.ok(!/udm=|tbm=/.test(g[0]), g[0]);
  });

  console.log('A second check reuses the same Google tab');
  const id1b = await startCheck({ keywords: ['serp checker'], country: 'gb', sections: ['organic'], pages: 1 });
  const c1b = await waitStatus(id1b, ['done', 'stopped', 'failed']);
  await t('second check finishes in the same tab', async () => {
    assert.strictEqual(c1b.status, 'done');
    assert.strictEqual(c1b.tabId, c1.tabId);
    const g = (await app.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url || ''))).filter((u) => u.includes('google.com/search'));
    assert.strictEqual(g.length, 1);
    assert.match(g[0], /q=serp\+checker/);
  });

  console.log('Signed out: Google hides links; what the page carries fills them in');
  const so = await ctx.newPage();
  await so.goto('https://www.google.com/__signout');
  await so.close();
  const id2 = await startCheck({ keywords: ['best rank checker'], country: 'us', sections: ['all', 'videos'], pages: 1 });
  const c2 = await waitStatus(id2, ['done', 'stopped', 'failed']);
  const s2 = R.summarise(c2.results.filter(Boolean), { sections: c2.sections })[0];
  await t('signed-out check is reported as signed out', () => assert.strictEqual(s2.view.signedIn, false));
  await t('video links come from the YouTube ids on the page', () => assert.deepStrictEqual(s2.videos.tab.map((r) => r.url), ['https://youtu.be/vid000001', 'https://youtu.be/vid000002']));
  await t('AI Overview sources come from the links Google embeds', () => {
    assert.deepStrictEqual(s2.ai.sources.map((r) => r.url), ['https://zapier.com/blog/best-rank-tracker/', 'https://youtu.be/abc123XYZ00', 'https://ahrefs.com/rank-tracker', 'https://www.semrush.com/position-tracking/']);
  });
  await t('an organic result with one matching embedded link gets it; the rest show the domain', () => {
    assert.strictEqual(s2.organic[2].url, 'https://onelittleweb.com/best-rank-tracker/');
    assert.ok(s2.organic.filter((r) => r.link_hidden).length >= 4);
    assert.strictEqual(s2.organic[0].domain, 'zapier.com');
  });
  const si = await ctx.newPage();
  await si.goto('https://www.google.com/__setup');
  await si.close();

  console.log('Robot check: the user answers it, the check carries on');
  const mark3 = mock.log.length;
  const id3 = await startCheck({ keywords: ['robotcheck rank tool'], country: 'gb', city: 'London', sections: ['organic'], pages: 1 });
  await waitStatus(id3, ['waiting_human'], 60000);
  await t('waiting check says what the user must do', async () => assert.match((await getCheck(id3)).message, /confirm you are a person/));
  let sorry = null;
  for (let i = 0; i < 30 && !sorry; i++) {
    sorry = ctx.pages().find((p) => p.url().includes('/sorry/'));
    if (!sorry) await sleep(300);
  }
  await t('the Google tab shows the robot check', () => assert.ok(sorry, 'no sorry page found'));
  if (sorry) await sorry.click('#solve');
  const c3 = await waitStatus(id3, ['done', 'stopped', 'failed'], 60000);
  const after = mock.log.slice(mark3).filter((l) => l.path === '/search' && l.cookies.GOOGLE_ABUSE_EXEMPTION).slice(-1);
  await t('check finishes after the user answers', () => assert.strictEqual(c3.status, 'done'));
  await t('the search is read again after the user answers', () => {
    assert.ok(after.length >= 1, 'search never retried with the pass');
    assert.ok(c3.results[0] && c3.results[0].s === 'ok' && c3.results[0].k === 'robotcheck rank tool' && c3.results[0].o.length === 6);
  });
  await t('city location is in the search', () => assert.ok(c3.searches[0].url.includes('uule=w+')));

  console.log('Closing the Google tab stops the check cleanly');
  await app.evaluate(() => chrome.storage.local.set({ ssj_settings: { gapMin: 4, gapMax: 4, showGoogle: true } }));
  const id4 = await startCheck({ keywords: ['tab closed test'], country: 'us', sections: ['all', 'news'], pages: 1 });
  for (let i = 0; i < 60; i++) {
    const c = await getCheck(id4);
    if (c && c.results.filter(Boolean).length >= 1) break;
    await sleep(250);
  }
  const c4tab = (await getCheck(id4)).tabId;
  await app.evaluate((tid) => chrome.tabs.remove(tid), c4tab);
  const c4 = await waitStatus(id4, ['done', 'stopped', 'failed'], 30000);
  await t('a closed tab stops the check with a clear note, keeping what was read', () => {
    assert.strictEqual(c4.status, 'stopped');
    assert.match(c4.message, /Google tab was closed/);
    assert.ok(c4.results[0]);
  });
  await app.evaluate(() => chrome.storage.local.set({ ssj_settings: { gapMin: 1, gapMax: 1, showGoogle: true } }));

  console.log('Connector and extension together');
  const conn = connector({ SSJ_PORTS: '47615', SSJ_WAIT_MS: '60000' });
  await conn.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  let status = '';
  for (let i = 0; i < 30; i++) {
    status = (await conn.tool('extension_status')).text;
    if (/is connected/.test(status)) break;
    await sleep(1000);
  }
  await t('extension links up to the connector by itself', () => assert.match(status, /is connected/));
  await t('extension shows it is linked to Claude', async () => {
    const b = await app.evaluate(async () => (await chrome.storage.session.get('ssj_bridge')).ssj_bridge);
    assert.ok(b && b.connected);
  });
  // An old copy of the extension installed alongside the new one must never get Claude's checks.
  const oldCopy = fakeExtension(47615, '1.2.1');
  await sleep(1500);
  await t('extension_status names both copies and says to remove the old one', async () => {
    const st = (await conn.tool('extension_status')).text;
    const v = require('../../extension/manifest.json').version;
    assert.ok(st.includes(`extension v${v}`), st);
    assert.ok(st.includes(`2 copies of the extension are running in Chrome (v${v}, v1.2.1)`), st);
  });
  const run = await conn.tool('run_serp_check', { keywords: ['best rank checker'], country: 'United States', sections: ['all', 'videos'] }, 120000);
  oldCopy.stop();
  await t('the old copy got no check; the new extension ran it', () => assert.strictEqual(oldCopy.got.length, 0));
  await t('Claude\'s check ran in a background tab that closed afterwards, no extra window', async () => {
    const wins = await windowsNow();
    assert.strictEqual(wins.length, windowsBefore);
    const left = wins.flatMap((w) => w.tabs).filter((u) => /google\.com\/search\?q=best\+rank\+checker&gl=us.*udm=7/.test(u));
    assert.strictEqual(left.length, 0, left.join(', '));
  });
  await t('run_serp_check returns the finished report', () => {
    assert.ok(!run.isError, run.text);
    assert.match(run.text, /through the SSJ Serp Checker extension/);
    assert.match(run.text, /Organic results, in ranking order \(6\)/);
    assert.match(run.text, /https:\/\/zapier\.com\/blog\/best-rank-tracker\//);
  });
  await t('report has copy-ready link lists', () => {
    assert.match(run.text, /### Links to copy/);
    assert.match(run.text, /\*\*Videos\*\* \(2\)\n```text\nhttps:\/\/youtu\.be\/vid000001/);
  });
  await t('report says signed in, personal results off, and the location Google used', () => assert.match(run.text, /View: signed in to Google, personal results off.*Location Google used: United States/s));
  const copied = await conn.tool('copy_links', { sections: ['forums'] });
  await t('copy_links returns the forum links', () => {
    assert.match(copied.text, /Forums and discussions\*\* \(2\)/);
    assert.match(copied.text, /reddit\.com\/r\/SEO\/comments\/abc/);
  });
  await t('the check Claude ran shows in the extension', async () => {
    const list = await app.evaluate(async () => (await chrome.storage.local.get('ssj_checks')).ssj_checks);
    assert.ok(list.some((c) => c.source === 'claude' && c.status === 'done'));
  });
  conn.close();

  console.log('Long checks: Claude gets progress, then the result');
  const conn2 = connector({ SSJ_PORTS: '47616', SSJ_WAIT_MS: '2500' });
  await conn2.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  for (let i = 0; i < 30; i++) {
    if (/is connected/.test((await conn2.tool('extension_status')).text)) break;
    await sleep(1000);
  }
  const first = await conn2.tool('run_serp_check', { keywords: ['rank checker', 'serp checker'], country: 'in', sections: ['all', 'news'] });
  const jobId = (/job_id "([a-f0-9]+)"/.exec(first.text) || [])[1];
  await t('a long check answers early with progress and a job id', () => {
    assert.match(first.text, /Still running/);
    assert.ok(jobId);
  });
  let final = null;
  for (let i = 0; i < 40 && jobId; i++) {
    const r = await conn2.tool('get_check_results', { job_id: jobId, format: 'links' });
    if (!/Still running/.test(r.text)) {
      final = r.text;
      break;
    }
  }
  await t('get_check_results returns the links when done', () => {
    assert.ok(final, 'never finished');
    assert.match(final, /"rank checker" · All tab \(organic results\)/);
    assert.match(final, /"serp checker" · News/);
  });
  conn2.close();

  console.log('A page the extension could not read is handed to the browser, so Claude always gets the result');
  const conn4 = connector({ SSJ_PORTS: '47698', SSJ_WAIT_MS: '20000' });
  await conn4.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  const half = fakeExtension(47698, '1.3.0', async (job, send) => {
    const ok = { v: '1.3.0', s: 'ok', k: job.searches[1].keyword, t: 'videos', p: 1, gl: 'us', hl: 'en', ads: 0, ai: 0, ais: [], o: [], q: [], vi: [['A video', 'https://youtu.be/vid000001', '']], nw: [], fo: [], w: [], si: 1, loc: 'United States', src: 'ext' };
    await send({ type: 'result', index: 0, data: { v: '1.3.0', s: 'nothing_read', k: 'x', t: 'all', p: 1, ais: [], o: [], q: [], vi: [], nw: [], fo: [], w: ['nothing_read'] } });
    await send({ type: 'result', index: 1, data: ok });
    await send({ type: 'done', status: 'done' });
  });
  await sleep(1200);
  const partial = await conn4.tool('run_serp_check', { keywords: ['best rank checker'], country: 'us', sections: ['all', 'videos'] }, 60000);
  half.stop();
  await t('the report has the page that was read', () => assert.match(partial.text, /youtu\.be\/vid000001/));
  await t('the unread page comes with browser steps, and Claude is told to carry on without asking', () => {
    assert.match(partial.text, /read 1 of 2 page\(s\)/);
    assert.match(partial.text, /Do not stop here and do not ask the user/);
    assert.match(partial.text, /1\. "best rank checker" · main results page · page 1/);
    assert.ok(!/videos tab · page 1\n/.test(partial.text.split('Searches:')[1] || ''), 'the read page was planned again');
    assert.match(partial.text, /ssjReadPage\('parts'\)/);
  });
  conn4.close();

  console.log('An out-of-date extension: the browser route, with a note to update');
  const conn5 = connector({ SSJ_PORTS: '47697', SSJ_WAIT_MS: '5000' });
  await conn5.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  const stale = fakeExtension(47697, '1.2.1');
  await sleep(1200);
  const viaBrowser = await conn5.tool('run_serp_check', { keywords: ['best rank checker'], country: 'us' }, 30000);
  const stStale = (await conn5.tool('extension_status')).text;
  stale.stop();
  await t('an out-of-date extension never gets the check; Claude reads it in the browser', () => {
    assert.strictEqual(stale.got.length, 0);
    assert.match(viaBrowser.text, /out of date \(v1\.2\.1; checks need v1\.3\.0 or newer\)/);
    assert.match(viaBrowser.text, /Do not stop or ask the user first/);
    assert.match(viaBrowser.text, /ssjReadPage\('parts'\)/);
  });
  await t('extension_status says it is out of date and how to update', () => assert.match(stStale, /out of date.*releases\/latest/s));
  conn5.close();

  console.log('Without the extension');
  const conn3 = connector({ SSJ_NO_BRIDGE: '1' });
  await conn3.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } });
  const fb = await conn3.tool('run_serp_check', { keywords: ['best rank checker'], country: 'us' });
  await t('run_serp_check falls back to the browser plan', () => {
    assert.match(fb.text, /extension is not connected/);
    assert.match(fb.text, /https:\/\/www\.google\.com\/search\?q=best\+rank\+checker/);
    assert.match(fb.text, /ssjReadPage\('parts'\)/);
  });
  const rn = await conn3.tool('run_serp_check', { keywords: ['x'] });
  await t('missing country still asks for the region', () => assert.match(rn.text, /REGION_NEEDED/));
  conn3.close();

  console.log('Screens');
  await app.goto(`chrome-extension://${extId}/app.html#check=${id1}`);
  await sleep(800);
  await app.screenshot({ path: path.join(SHOTS, 'app-results.png'), fullPage: true });
  await app.goto(`chrome-extension://${extId}/app.html`);
  await sleep(500);
  await app.screenshot({ path: path.join(SHOTS, 'app-new.png') });
  const panel = await ctx.newPage();
  await panel.setViewportSize({ width: 400, height: 900 });
  await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
  await sleep(700);
  await panel.screenshot({ path: path.join(SHOTS, 'panel-new.png'), fullPage: true });
  await t('side panel opens a past check and lists every section Google-style', async () => {
    await panel.click('#recent-list .item:nth-child(5)').catch(() => {});
    await panel.evaluate((cid) => window.showCheck(cid), id1).catch(() => {});
    await sleep(500);
    const rows = await panel.$$eval('#sec-all .g-row', (els) => els.length);
    assert.strictEqual(rows, 6);
    assert.strictEqual(await panel.$$eval('#sec-ai_overview a.g-title', (els) => els.length), 4);
    assert.strictEqual(await panel.$$eval('#sec-videos a.g-title', (els) => els.length), 2);
    assert.strictEqual(await panel.$$eval('.g-hidden', (els) => els.length), 0);
  });
  await panel.screenshot({ path: path.join(SHOTS, 'panel-results.png'), fullPage: true });
  await panel.setViewportSize({ width: 400, height: 760 });
  await panel.screenshot({ path: path.join(SHOTS, 'panel-results-top.png') });
  await t('side panel copies one link, a section, and everything', async () => {
    await panel.evaluate(() => {
      navigator.clipboard.writeText = (t) => {
        window.__copied = t;
        return Promise.resolve();
      };
    });
    await panel.click('#sec-all .copy-one');
    assert.strictEqual(await panel.evaluate(() => window.__copied), 'https://zapier.com/blog/best-rank-tracker/');
    await panel.click('#sec-videos [data-copy-sec="videos"]');
    assert.strictEqual(await panel.evaluate(() => window.__copied), 'https://youtu.be/vid000001\nhttps://youtu.be/vid000002');
    await panel.click('#copy-all');
    const all = await panel.evaluate(() => window.__copied);
    assert.match(all, /AI Overview sources\nhttps:\/\/zapier\.com/);
    assert.match(all, /Forums and discussions\n/);
  });
  await t('side panel "Google" button shows that tab of the search beside the panel', async () => {
    await panel.click('#sec-videos [data-google="videos"]');
    await sleep(800);
    const g = (await app.evaluate(async () => (await chrome.tabs.query({})).map((t) => t.url || ''))).filter((u) => u.includes('google.com/search'));
    assert.ok(g.some((u) => /q=best\+rank\+checker.*udm=7/.test(u)), g.join(', '));
  });
  await t('side panel "Transcripts" button sends the ranking YouTube videos on, or opens SSJ YouTube Transcript\'s page', async () => {
    await panel.click('#sec-videos [data-transcripts]');
    // SSJ YouTube Transcript is not installed in this test, so its install page opens.
    let page = null;
    for (let i = 0; i < 40 && !page; i++) {
      page = ctx.pages().find((p) => p.url().includes('github.com/SundarShyamJha/ssj-youtube-transcript'));
      if (!page) await sleep(200);
    }
    assert.ok(page, 'the install page opened');
    await page.close();
  });
  await t('copy buttons on the full page copy a section', async () => {
    await app.goto(`chrome-extension://${extId}/app.html#check=${id1}`);
    await sleep(600);
    await app.evaluate(() => {
      navigator.clipboard.writeText = (t) => {
        window.__copied = t;
        return Promise.resolve();
      };
    });
    assert.strictEqual(await app.$$eval('[data-key="videos"] [data-transcripts]', (x) => x.length), 1, 'the Transcripts button is on the full page too');
    await app.click('[data-copy-sec="forums"]');
    const text = await app.evaluate(() => window.__copied);
    assert.strictEqual(text.split('\n').length, 5);
    assert.match(text, /reddit\.com\/r\/bigseo/);
  });

  await ctx.close();
  mock.close();
  console.log(`\n${passed} end-to-end checks passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
