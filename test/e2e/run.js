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

  // The browser is "signed in to Google", with history cookies the clean view must not send.
  const setup = await ctx.newPage();
  await setup.goto('https://www.google.com/__setup');
  await setup.close();

  const app = await ctx.newPage();
  await app.goto(`chrome-extension://${extId}/app.html`);
  await app.evaluate(() => chrome.storage.local.set({ ssj_settings: { gapMin: 1, gapMax: 1, showWindow: false, resolveLinks: true } }));

  const getCheck = (id) => app.evaluate(async (cid) => ((await chrome.storage.local.get('ssj_checks')).ssj_checks || []).find((c) => c.id === cid), id);
  const waitStatus = async (id, statuses, ms = 120000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const c = await getCheck(id);
      if (c && statuses.includes(c.status)) return c;
      await sleep(500);
    }
    const c = await getCheck(id);
    throw new Error(`check ${id} stuck in ${c && c.status}: ${c && c.message}`);
  };
  const startCheck = async (input) => {
    const r = await app.evaluate((inp) => chrome.runtime.sendMessage({ type: 'start-check', input: inp }), input);
    if (!r || !r.id) throw new Error(`start failed: ${JSON.stringify(r)}`);
    return r.id;
  };

  console.log('Clean view, standalone');
  const mark1 = mock.log.length;
  const id1 = await startCheck({ keywords: ['best rank checker'], country: 'us', sections: ['all', 'forums', 'videos'], pages: 1, view: 'clean' });
  const c1 = await waitStatus(id1, ['done', 'stopped', 'failed']);
  const s1 = R.summarise(c1.results.filter(Boolean), { sections: c1.sections })[0];
  const searchReqs = mock.log.slice(mark1).filter((l) => l.path === '/search');
  const gotoReqs = mock.log.slice(mark1).filter((l) => l.path === '/goto');

  await t('check finishes', () => assert.strictEqual(c1.status, 'done', c1.message));
  await t('organic results in order, hidden links found', () => {
    assert.deepStrictEqual(s1.organic.map((r) => r.url), require('./mock-google').ORGANIC.map(([, u]) => u));
  });
  await t('no row is left as domain only', () => assert.ok(s1.organic.every((r) => r.url && !r.link_hidden)));
  await t('AI Overview loaded late and its sources are read', () => {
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
  await t('report says signed out, location United States, via extension', () => {
    assert.strictEqual(s1.view.signedIn, false);
    assert.strictEqual(s1.view.location, 'United States');
    assert.strictEqual(s1.view.via, 'extension');
  });
  await t('clean view loads Google embedded, the way SERP simulators do', () => {
    assert.ok(searchReqs.length >= 3, `only ${searchReqs.length} searches logged`);
    for (const r of searchReqs) {
      assert.match(r.query, /[?&]igu=1/);
      assert.strictEqual(r.dest, 'iframe');
    }
  });
  await t('clean view sends no sign-in cookie to Google', () => {
    for (const r of searchReqs) assert.ok(!r.cookies.SID, `SID sent on ${r.query}`);
  });
  await t('clean view sends the cookies a third-party frame gets, so Google sees a normal browser', () => {
    for (const r of searchReqs) {
      assert.strictEqual(r.cookies.NID, 'my-own-nid', JSON.stringify(r.cookies));
      assert.strictEqual(r.cookies['__Secure-3PSID'], 'third-party-id');
      assert.strictEqual(r.cookies.AEC, 'aec-keep');
      assert.strictEqual(r.cookies.SOCS, 'socs-keep');
    }
  });
  await t('keyword, tab and page come from the plan', () => {
    assert.deepStrictEqual(c1.results.map((r) => [r.k, r.t]), [['best rank checker', 'all'], ['best rank checker', 'videos'], ['best rank checker', 'forums']]);
  });
  await t('hidden link lookups are signed out too', () => {
    assert.ok(gotoReqs.length >= 6, `${gotoReqs.length} lookups`);
    for (const r of gotoReqs) assert.ok(!r.cookies.SID && !r.cookies.NID, 'identity cookie sent on a lookup');
  });
  await t('your Google cookies are untouched (Google could not write over them)', async () => {
    const cookies = await ctx.cookies('https://www.google.com');
    assert.strictEqual((cookies.find((c) => c.name === 'SID') || {}).value, 'secret-sid');
    assert.strictEqual((cookies.find((c) => c.name === 'NID') || {}).value, 'my-own-nid');
  });
  await t('the frame rule is removed after the check', async () => {
    assert.strictEqual((await app.evaluate(() => chrome.declarativeNetRequest.getSessionRules())).length, 0);
  });
  await t('search window closed after the check', async () => {
    await sleep(500);
    const open = ctx.pages().filter((p) => p.url().includes('google.com') || p.url().includes('worker.html') || p.url().includes('frame.html'));
    assert.strictEqual(open.length, 0, open.map((p) => p.url()).join(', '));
  });

  console.log('My Google view');
  const id2 = await startCheck({ keywords: ['best rank checker'], country: 'us', sections: ['organic'], pages: 1, view: 'signed_in' });
  const c2 = await waitStatus(id2, ['done', 'stopped', 'failed']);
  const s2 = R.summarise(c2.results.filter(Boolean), { sections: c2.sections })[0];
  await t('signed-in view is reported as signed in', () => assert.strictEqual(s2.view.signedIn, true));
  await t('signed-in view gets direct links', () => assert.strictEqual(s2.organic[0].url, 'https://zapier.com/blog/best-rank-tracker/'));

  console.log('Robot check: the user answers it, the check carries on');
  const mark3 = mock.log.length;
  const id3 = await startCheck({ keywords: ['robotcheck rank tool'], country: 'gb', city: 'London', sections: ['organic'], pages: 1, view: 'clean' });
  await waitStatus(id3, ['waiting_human'], 60000);
  await t('waiting check says what the user must do', async () => assert.match((await getCheck(id3)).message, /confirm you are a person/));
  let sorry = null;
  for (let i = 0; i < 30 && !sorry; i++) {
    for (const p of ctx.pages()) {
      const f = p.frames().find((fr) => fr.url().includes('/sorry/'));
      if (f) sorry = f;
    }
    if (!sorry) await sleep(300);
  }
  await t('the search window shows the robot check', () => assert.ok(sorry, 'no sorry page found'));
  if (sorry) await sorry.click('#solve');
  const c3 = await waitStatus(id3, ['done', 'stopped', 'failed'], 60000);
  // While the user answers, their normal cookies are used (so Google remembers the answer);
  // the page the extension then reads must be clean again.
  const after = mock.log.slice(mark3).filter((l) => l.path === '/search' && l.cookies.GOOGLE_ABUSE_EXEMPTION).slice(-1);
  await t('check finishes after the user answers', () => assert.strictEqual(c3.status, 'done'));
  await t('the search is read again after the user answers', () => {
    assert.ok(after.length >= 1, 'search never retried with the pass');
    assert.ok(c3.results[0] && c3.results[0].s === 'ok' && c3.results[0].k === 'robotcheck rank tool');
  });
  await t('city location is in the search', () => assert.ok(c3.searches[0].url.includes('uule=w+')));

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
  const run = await conn.tool('run_serp_check', { keywords: ['best rank checker'], country: 'United States', sections: ['all', 'videos'] }, 120000);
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
  await t('report says signed out and the location Google used', () => assert.match(run.text, /View: signed out \(clean view\).*Location Google used: United States/s));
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
  await app.screenshot({ path: path.join(SHOTS, 'app-results-light.png'), fullPage: true });
  await app.emulateMedia({ colorScheme: 'dark' });
  await sleep(300);
  await app.screenshot({ path: path.join(SHOTS, 'app-results-dark.png'), fullPage: true });
  await app.emulateMedia({ colorScheme: 'light' });
  await app.goto(`chrome-extension://${extId}/app.html`);
  await sleep(500);
  await app.screenshot({ path: path.join(SHOTS, 'app-new.png') });
  const pop = await ctx.newPage();
  await pop.setViewportSize({ width: 372, height: 640 });
  await pop.goto(`chrome-extension://${extId}/popup.html`);
  await sleep(600);
  await pop.screenshot({ path: path.join(SHOTS, 'popup.png'), fullPage: true });
  await t('copy buttons copy a section', async () => {
    await app.goto(`chrome-extension://${extId}/app.html#check=${id1}`);
    await sleep(600);
    await app.evaluate(() => {
      navigator.clipboard.writeText = (t) => {
        window.__copied = t;
        return Promise.resolve();
      };
    });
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
