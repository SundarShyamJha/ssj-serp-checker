// Offline tests: no internet or browser needed. Run with: node test/offline.test.js
// The fixtures in test/fixtures are real page reader outputs captured live in Chrome on 29 Nov 2026.
'use strict';
const assert = require('assert');
const path = require('path');
const { spawn } = require('child_process');
const L = require('../server/locations');
const S = require('../server/serp');

let passed = 0;
const t = (name, fn) => {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}\n       ${e.message}`);
    process.exitCode = 1;
  }
};
const fx = (f) => require(path.join(__dirname, 'fixtures', f));

console.log('Location code (uule)');
t('New York matches the published example', () => assert.strictEqual(L.encodeUule('New York,New York,United States'), 'w+CAIQICIfTmV3IFlvcmssTmV3IFlvcmssVW5pdGVkIFN0YXRlcw'));
t('country-level code decodes back to the name', () => {
  const u = L.encodeUule('United States');
  assert.strictEqual(Buffer.from(u.slice(2), 'base64').slice(6).toString(), 'United States');
});
t('names over 63 bytes still decode (2-part header)', () => {
  const name = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch,Wales,United Kingdom';
  const b = Buffer.from(L.encodeUule(name).slice(2), 'base64');
  assert.strictEqual(b.slice(6).toString(), name);
});
t('names over 127 bytes use a 2-byte length', () => {
  const name = `${'A'.repeat(130)},X,United States`;
  const b = Buffer.from(L.encodeUule(name).slice(2), 'base64');
  assert.strictEqual(b.slice(7).toString(), name);
});
t('URL form escapes + and / but keeps w+', () => {
  const u = L.uuleForUrl('w+ab+c/d');
  assert.strictEqual(u, 'w+ab%2Bc%2Fd');
});
t('empty name rejected', () => assert.throws(() => L.encodeUule('  ')));

console.log('Countries and cities');
for (const [input, code] of [['US', 'us'], ['usa', 'us'], ['United States', 'us'], ['UK', 'gb'], ['england', 'gb'], ['India', 'in'], ['uae', 'ae'], ['germ', 'de']]) {
  t(`country "${input}" -> ${code}`, () => assert.strictEqual(L.findCountry(input).code, code));
}
t('unknown country -> null', () => assert.strictEqual(L.findCountry('Atlantis'), null));
t('city alias bangalore', () => assert.strictEqual(L.findCity('bangalore', 'in').canonical, 'Bengaluru,Karnataka,India'));
t('known city typed in full form is recognised', () => assert.strictEqual(L.findCity('Austin, Texas, United States', 'us').known, true));
t('custom canonical city accepted', () => assert.deepStrictEqual(L.findCity('Portland, Oregon, United States', 'us'), { canonical: 'Portland,Oregon,United States', country: 'us', known: false }));

console.log('Planning searches');
t('no country -> REGION_NEEDED', () => assert.throws(() => S.planSearches({ keywords: ['x'] }), (e) => e.code === 'REGION_NEEDED'));
t('bad country -> BAD_REGION', () => assert.throws(() => S.planSearches({ keywords: ['x'], country: 'Atlantis' }), (e) => e.code === 'BAD_REGION'));
t('city in wrong country rejected', () => assert.throws(() => S.planSearches({ keywords: ['x'], country: 'us', city: 'London' }), (e) => e.code === 'CITY_COUNTRY_MISMATCH'));
t('bad section rejected', () => assert.throws(() => S.planSearches({ keywords: ['x'], country: 'us', sections: ['images'] }), (e) => e.code === 'BAD_SECTION'));
t('more than 20 keywords rejected', () => assert.throws(() => S.planSearches({ keywords: Array(21).fill('k'), country: 'us' }), (e) => e.code === 'BAD_INPUT'));
t('default plan = one main page per keyword', () => {
  const p = S.planSearches({ keywords: ['best rank checker', 'best platform to track your AI visibility'], country: 'US' });
  assert.strictEqual(p.searches.length, 2);
  assert.ok(p.searches.every((s) => s.vertical === 'all' && s.page === 1));
});
t('URL carries country, language, personalisation off, exact keyword and location code', () => {
  const u = S.planSearches({ keywords: ['best rank checker'], country: 'us' }).searches[0].url;
  assert.strictEqual(u, 'https://www.google.com/search?q=best+rank+checker&gl=us&hl=en&pws=0&nfpr=1&uule=w+CAIQICINVW5pdGVkIFN0YXRlcw');
});
t('sections add the right tabs', () => {
  const p = S.planSearches({ keywords: ['k'], country: 'gb', sections: ['forums', 'videos', 'news'] });
  assert.deepStrictEqual(p.searches.map((s) => s.vertical), ['videos', 'news', 'forums']);
  assert.ok(p.searches[0].url.includes('udm=7') && p.searches[1].url.includes('tbm=nws') && p.searches[2].url.includes('udm=18'));
});
t('only forums asked -> no main page', () => {
  const p = S.planSearches({ keywords: ['k'], country: 'us', sections: ['forums'] });
  assert.deepStrictEqual(p.searches.map((s) => s.vertical), ['forums']);
});
t('pages=2 adds start=10', () => {
  const p = S.planSearches({ keywords: ['k'], country: 'us', pages: 2 });
  assert.ok(!p.searches[0].url.includes('start=') && p.searches[1].url.endsWith('&start=10'));
});
t('city uses the city location code and keeps the country', () => {
  const p = S.planSearches({ keywords: ['k'], country: 'us', city: 'New York' });
  assert.ok(p.searches[0].url.includes('gl=us') && p.searches[0].url.includes('uule=w+CAIQICIfTmV3IFlvcmssTmV3IFlvcmssVW5pdGVkIFN0YXRlcw'));
  assert.strictEqual(p.region.label, 'United States (New York)');
});
t('keyword with symbols is encoded safely', () => {
  const u = S.buildSearchUrl('c# vs c++ & "rust"?', S.resolveRegion({ country: 'us' }), 'all', 1);
  assert.ok(u.includes('q=c%23+vs+c%2B%2B+%26+%22rust%22%3F'));
});

console.log('Reassembling reader parts (real captured output)');
t('keyword 1: 3 parts join into one page', () => {
  const runs = S.assembleParts(fx('kw1-parts.json'));
  assert.strictEqual(runs.length, 1);
  assert.strictEqual(runs[0].organic.length, 9);
  assert.strictEqual(runs[0].ai_overview.sources.length, 8);
});
t('parts in any order still join', () => {
  const runs = S.assembleParts([...fx('kw2-parts.json')].reverse());
  assert.strictEqual(runs.length, 2);
});
t('a missing part is named', () => {
  const parts = fx('kw1-parts.json').filter((p) => !p.includes('|2/3|'));
  assert.throws(() => S.assembleParts(parts), (e) => e.code === 'MISSING_PARTS' && /part\(s\) 2 of 3/.test(e.message));
});
t('a changed part is caught', () => {
  const parts = [...fx('kw1-parts.json')];
  parts[1] = parts[1].replace('zapier', 'zap"ier');
  assert.throws(() => S.assembleParts(parts), (e) => e.code === 'BAD_RESULT');
});
t('garbage input rejected', () => assert.throws(() => S.assembleParts(['hello']), (e) => e.code === 'BAD_RESULT'));
t('"More" links dropped from forum rows', () => {
  const run = S.assembleParts(fx('kw2-parts.json')).find((r) => r.vertical === 'all');
  assert.ok(run.forums.every((f) => f.title !== 'More'));
  assert.strictEqual(run.forums.length, 3);
});

t('final reader format (|END markers, escaped unicode) assembles', () => {
  const run = S.assembleParts(fx('kw1-final-parts.json'))[0];
  assert.strictEqual(run.organic.length, 9);
  assert.strictEqual(run.organic[8].url, 'https://www.advancedwebranking.com/');
  assert.strictEqual(run.ai_overview.sources.length, 8);
  assert.ok(run.ai_overview.sources[6].title.includes('\u2014'));
  assert.ok(!run.ai_overview.sources.some((x) => /google\.com/.test(x.url)));
});

console.log('Report');
const all = [...fx('kw1-parts.json'), ...fx('kw2-parts.json'), ...fx('kw2-videos-parts.json')];
const report = S.buildReport({ parts: all, sections: ['all', 'forums', 'videos'], region_label: 'United States', checked_on: '2026-11-29' });
t('has both keywords', () => assert.ok(report.includes('"best rank checker"') && report.includes('"best platform to track your AI visibility"')));
t('organic #1 for keyword 1 is Zapier', () => assert.ok(/\| 1 \| The 12 best rank tracker tools \| https:\/\/zapier\.com\/blog\/best-rank-tracker\/ \|/.test(report)));
t('AI Overview sources listed in order', () => assert.ok(report.indexOf('| 1 | Zapier |') < report.indexOf('| 2 | SE Ranking |')));
t('YouTube titles tidied', () => assert.ok(report.includes('(YouTube video)') && !report.includes('watch on YouTube')));
t('keyword is not repeated as a People also ask question', () => assert.ok(!/\d\. best platform to track your AI visibility\n/.test(report)));
t('videos tab section with 10 rows', () => assert.ok(/### Videos, Videos tab in ranking order \(10\)/.test(report)));
t('forums tab section with 10 rows', () => assert.ok(/### Forums and discussions, Forums tab in ranking order \(10\)/.test(report)));
t('unread tab is reported as not read', () => assert.ok(report.includes('The forums tab was not read for this keyword')));
t('ads mentioned, not ranked', () => assert.ok(report.includes('ad block(s) were on the page and left out')));
t('section filter: only forums', () => {
  const r = S.buildReport({ parts: fx('kw2-parts.json'), sections: ['forums'] });
  assert.ok(r.includes('Forums tab in ranking order') && !r.includes('Organic results') && !r.includes('AI Overview'));
});
t('section filter: only AI Overview', () => {
  const r = S.buildReport({ parts: fx('kw1-parts.json'), sections: ['ai_overview'] });
  assert.ok(r.includes('AI Overview, cited sources') && !r.includes('Organic results'));
});
t('csv output', () => {
  const csv = S.buildReport({ parts: fx('kw1-parts.json'), format: 'csv', checked_on: '2026-11-29' });
  const lines = csv.split('\n');
  assert.strictEqual(lines[0], '"keyword","country","section","position","title","url","domain","checked_on"');
  assert.ok(lines.some((l) => l.startsWith('"best rank checker","us","organic","1","The 12 best rank tracker tools","https://zapier.com/blog/best-rank-tracker/","zapier.com"')));
});
t('bot check page reported as incomplete', () => {
  const packed = JSON.stringify({ v: '1.0.0', s: 'bot_check', k: 'x', t: 'all', p: 1, gl: 'us', hl: 'en', ads: 0, ai: 0, ais: [], o: [], q: [], vi: [], nw: [], fo: [], w: ['bot_check'] });
  const r = S.buildReport({ parts: [`SERP|abc123|1/1|${packed}`] });
  assert.ok(r.includes('**Incomplete:**') && r.includes('bot check'));
});
t('hidden links shown as domain only', () => {
  const packed = JSON.stringify({ v: '1.0.0', s: 'ok', k: 'x', t: 'all', p: 1, gl: 'us', hl: 'en', ads: 0, ai: 0, ais: [], o: [['Some page', '~example.com']], q: [], vi: [], nw: [], fo: [], w: ['links_hidden'] });
  const r = S.buildReport({ parts: [`SERP|abc123|1/1|${packed}`] });
  assert.ok(r.includes('example.com (link hidden by Google)'));
});

// ---------- Protocol: start the real server and talk to it ----------
console.log('MCP protocol (real server process)');
const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], { stdio: ['pipe', 'pipe', 'pipe'], env: Object.assign({}, process.env, { SSJ_NO_BRIDGE: '1' }) });
let buf = '';
const waiters = new Map();
server.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const msg = JSON.parse(buf.slice(0, i));
    buf = buf.slice(i + 1);
    if (waiters.has(msg.id)) waiters.get(msg.id)(msg);
  }
});
const rpc = (id, method, params) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout on ${method}`)), 5000);
    waiters.set(id, (m) => {
      clearTimeout(timer);
      resolve(m);
    });
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
(async () => {
  const check = async (name, fn) => {
    try {
      await fn();
      passed++;
      console.log(`  ok  ${name}`);
    } catch (e) {
      console.error(`  FAIL ${name}\n       ${e.message}`);
      process.exitCode = 1;
    }
  };
  await check('initialize', async () => {
    const r = await rpc(1, 'initialize', { protocolVersion: '2025-06-18' });
    assert.strictEqual(r.result.serverInfo.title, 'SSJ Serp Checker');
  });
  await check('tools/list has 9 tools', async () => {
    const r = await rpc(2, 'tools/list', {});
    assert.deepStrictEqual(r.result.tools.map((x) => x.name).sort(), ['build_search_url', 'build_serp_report', 'copy_links', 'extension_status', 'get_check_results', 'get_page_reader_script', 'list_locations', 'plan_serp_check', 'run_serp_check']);
  });
  await check('plan without country asks for region', async () => {
    const r = await rpc(3, 'tools/call', { name: 'plan_serp_check', arguments: { keywords: ['best rank checker'] } });
    assert.strictEqual(r.result.isError, false);
    assert.ok(r.result.content[0].text.startsWith('REGION_NEEDED'));
  });
  await check('plan with country returns URLs, steps and the reader', async () => {
    const r = await rpc(4, 'tools/call', { name: 'plan_serp_check', arguments: { keywords: ['best rank checker'], country: 'us' } });
    const txt = r.result.content[0].text;
    assert.ok(txt.includes('https://www.google.com/search?q=best+rank+checker') && txt.includes('window.__sundarSerpPart') && txt.includes('How to run this check'));
  });
  await check('report through the server', async () => {
    const r = await rpc(5, 'tools/call', { name: 'build_serp_report', arguments: { parts: fx('kw1-parts.json'), region_label: 'United States' } });
    assert.strictEqual(r.result.isError, false);
    assert.ok(r.result.content[0].text.includes('Organic results, in ranking order (9)'));
  });
  await check('missing parts give a helpful tool error', async () => {
    const r = await rpc(6, 'tools/call', { name: 'build_serp_report', arguments: { parts: fx('kw1-parts.json').slice(0, 1) } });
    assert.strictEqual(r.result.isError, true);
    assert.ok(/missing/.test(r.result.content[0].text));
  });
  await check('build_search_url', async () => {
    const r = await rpc(7, 'tools/call', { name: 'build_search_url', arguments: { keyword: 'ai visibility', country: 'gb', city: 'London', tab: 'news' } });
    assert.ok(r.result.content[0].text.includes('gl=gb') && r.result.content[0].text.includes('tbm=nws'));
  });
  await check('unknown tool and method', async () => {
    assert.strictEqual((await rpc(8, 'tools/call', { name: 'nope' })).error.code, -32602);
    assert.strictEqual((await rpc(9, 'foo')).error.code, -32601);
  });
  await check('copy_links for an unknown job is a clear error', async () => {
    const r = await rpc(10, 'tools/call', { name: 'copy_links', arguments: { job_id: 'nope' } });
    assert.strictEqual(r.result.isError, true);
    assert.ok(/No check with job_id/.test(r.result.content[0].text));
  });
  await check('run_serp_check without the extension gives the browser plan', async () => {
    const r = await rpc(11, 'tools/call', { name: 'run_serp_check', arguments: { keywords: ['best rank checker'], country: 'us', sections: ['forums'] } });
    const txt = r.result.content[0].text;
    assert.ok(txt.includes('extension is not connected') && txt.includes('udm=18') && txt.includes("ssjReadPage('parts')"));
  });
  await check('extension_status says how to install it', async () => {
    const r = await rpc(12, 'tools/call', { name: 'extension_status', arguments: {} });
    assert.ok(/not connected/.test(r.result.content[0].text) && /Load unpacked/.test(r.result.content[0].text));
  });
  await check('copy_links after a report returns that report\'s links', async () => {
    await rpc(13, 'tools/call', { name: 'build_serp_report', arguments: { parts: fx('kw2-parts.json') } });
    const r = await rpc(14, 'tools/call', { name: 'copy_links', arguments: { sections: ['all'] } });
    const txt = r.result.content[0].text;
    assert.ok(/All tab \(organic results\)/.test(txt) && /```text\nhttps:\/\//.test(txt), txt.slice(0, 200));
  });
  await check('get_check_results with an unknown job id is a clear error', async () => {
    const r = await rpc(15, 'tools/call', { name: 'get_check_results', arguments: { job_id: 'nope' } });
    assert.strictEqual(r.result.isError, true);
  });
  server.kill();
  await bridgeTests();
  console.log(`\n${passed} checks passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
})();

// ---------- The local bridge to the extension ----------
async function bridgeTests() {
  console.log('Local bridge (connector <-> extension)');
  const check = async (name, fn) => {
    try {
      await fn();
      passed++;
      console.log(`  ok  ${name}`);
    } catch (e) {
      console.error(`  FAIL ${name}\n       ${e.message}`);
      process.exitCode = 1;
    }
  };
  const http = require('http');
  const { Bridge } = require('../server/bridge');
  const b = new Bridge({ version: 'test' });
  const port = await b.start([47699]);
  const req = (method, p, { headers = {}, body } = {}) =>
    new Promise((resolve) => {
      const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: Object.assign({ Host: `127.0.0.1:${port}` }, headers) }, (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d ? JSON.parse(d) : null }));
      });
      if (body) r.write(JSON.stringify(body));
      r.end();
    });
  const ext = { Origin: 'chrome-extension://abcdefghijklmnop', 'X-SSJ': '1' };
  await check('bridge opens on the given port', async () => assert.strictEqual(port, 47699));
  await check('extension can say hello', async () => {
    const r = await req('GET', '/hello', { headers: ext });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.app, 'ssj-serp-checker');
    assert.strictEqual(r.headers['access-control-allow-origin'], ext.Origin);
  });
  await check('web pages are refused', async () => {
    const r = await req('GET', '/hello', { headers: { Origin: 'https://evil.example', 'X-SSJ': '1' } });
    assert.strictEqual(r.status, 403);
    assert.ok(!r.headers['access-control-allow-origin']);
  });
  await check('requests for another host name are refused (DNS rebinding)', async () => {
    const r = await req('GET', '/hello', { headers: Object.assign({}, ext, { Host: `evil.example:${port}` }) });
    assert.strictEqual(r.status, 403);
  });
  await check('requests without the X-SSJ header are refused', async () => {
    const r = await req('GET', '/hello', { headers: { Origin: ext.Origin } });
    assert.strictEqual(r.status, 403);
  });
  await check('not connected until the extension polls', async () => assert.strictEqual(b.connected(), false));
  const job = b.createJob({ searches: [{ url: 'https://www.google.com/search?q=a', keyword: 'a', vertical: 'all', page: 1 }, { url: 'https://www.google.com/search?q=a&udm=18', keyword: 'a', vertical: 'forums', page: 1 }], view: 'clean', sections: ['all'], region_label: 'United States', keywords: ['a'] });
  await check('an out-of-date extension alone is "outdated", not connected, and gets no check', async () => {
    const p = req('GET', '/poll?client=old&v=1.2.1', { headers: ext });
    await new Promise((r) => setTimeout(r, 150));
    assert.strictEqual(b.connected(), false);
    assert.strictEqual(b.outdated(), true);
    assert.strictEqual(job.status, 'queued');
    b.pollers.filter((x) => x.client === 'old').forEach((x) => x.done({}));
    assert.deepStrictEqual((await p).body, {});
  });
  await check('a waiting job is handed to the newest copy on its next poll, never the old one', async () => {
    const old = req('GET', '/poll?client=old&v=1.2.1', { headers: ext });
    await new Promise((r) => setTimeout(r, 100));
    const r = await req('GET', '/poll?client=t&v=1.3.0', { headers: ext });
    b.pollers.filter((x) => x.client === 'old').forEach((x) => x.done({}));
    assert.deepStrictEqual((await old).body, {});
    assert.deepStrictEqual(b.status().copies.map((c) => c.version), ['1.3.0', '1.2.1']);
    assert.strictEqual(r.body.job.id, job.id);
    assert.strictEqual(r.body.job.searches.length, 2);
    assert.strictEqual(b.connected(), true);
    assert.strictEqual(job.status, 'running');
  });
  await check('results and progress are recorded', async () => {
    const packed = { v: '1.1.0', s: 'ok', k: 'a', t: 'all', p: 1, gl: 'us', hl: 'en', ais: [], o: [['A page', 'https://example.com/a']], q: [], vi: [], nw: [], fo: [], w: [], si: 0, loc: 'United States', src: 'ext' };
    assert.strictEqual((await req('POST', '/event', { headers: ext, body: { job: job.id, type: 'progress', index: 0, message: 'Reading' } })).status, 200);
    assert.strictEqual((await req('POST', '/event', { headers: ext, body: { job: job.id, type: 'result', index: 0, data: packed } })).status, 200);
    assert.strictEqual(job.results.filter(Boolean).length, 1);
  });
  await check('events for unknown jobs are rejected', async () => {
    assert.strictEqual((await req('POST', '/event', { headers: ext, body: { job: 'zzz', type: 'done' } })).status, 404);
  });
  await check('waiting for a job ends when the extension says done', async () => {
    const waiting = b.waitForJob(job.id, 5000);
    await req('POST', '/event', { headers: ext, body: { job: job.id, type: 'done', status: 'stopped', message: 'cancelled' } });
    const j = await waiting;
    assert.strictEqual(j.status, 'stopped');
  });
  await check('an idle poll is answered empty after the hold time (short hold in test)', async () => {
    // Hold is 25 s in real use; cancel by stopping the bridge instead of waiting.
    const p = req('GET', '/poll?client=t', { headers: ext });
    setTimeout(() => b.stop(), 200);
    const r = await p;
    assert.deepStrictEqual(r.body, {});
  });
  const R = require('../server/shared/report');
  await check('link lists: All tab, AI Overview, and tab + block merged without repeats', async () => {
    const run = { status: 'ok', keyword: 'k', vertical: 'all', page: 1, country: 'us', ai_overview: { present: true, sources: [{ position: 1, title: 'S', url: 'https://s.com/', domain: 's.com' }] }, organic: [{ position: 1, title: 'O', url: 'https://o.com/', domain: 'o.com' }], people_also_ask: [], videos: [], news: [], forums: [{ position: 1, title: 'F1', url: 'https://reddit.com/1', domain: 'reddit.com' }], warnings: [] };
    const tab = Object.assign({}, run, { vertical: 'forums', organic: [], ai_overview: { present: false, sources: [] }, forums: [{ position: 1, title: 'F1', url: 'https://reddit.com/1', domain: 'reddit.com' }, { position: 2, title: 'F2', url: 'https://reddit.com/2', domain: 'reddit.com' }] });
    const s = R.summarise([run, tab], { sections: ['all', 'forums'] })[0];
    const l = R.linkLists(s);
    assert.deepStrictEqual(l.all.map((x) => x.url), ['https://o.com/']);
    assert.deepStrictEqual(l.ai_overview.map((x) => x.url), ['https://s.com/']);
    assert.deepStrictEqual(l.forums.map((x) => x.url), ['https://reddit.com/1', 'https://reddit.com/2']);
  });
  await check('one-character titles show the domain instead', async () => assert.strictEqual(R.showTitle({ title: '1', domain: 'zapier.com' }), 'zapier.com'));
  await check('shared code in the connector matches shared/', async () => {
    const fs = require('fs');
    for (const f of fs.readdirSync(path.join(__dirname, '..', '..', 'shared'))) {
      const a = fs.readFileSync(path.join(__dirname, '..', '..', 'shared', f), 'utf8');
      const c = fs.readFileSync(path.join(__dirname, '..', 'server', 'shared', f), 'utf8');
      assert.strictEqual(a, c, `${f} is out of date: run node scripts/sync-shared.js`);
    }
  });
}
