// Page reader tests against a mock Google results page, in a simulated browser (jsdom).
// jsdom is a TEST-ONLY tool and is not part of the connector. Run with:
//   JSDOM_PATH=/path/to/node_modules/jsdom node test/reader.test.js
// Skips cleanly if jsdom is not available.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const S = require('../server/serp');

let JSDOM;
try {
  ({ JSDOM } = require(process.env.JSDOM_PATH || 'jsdom'));
} catch (e) {
  console.log('jsdom not installed: page reader tests skipped.');
  process.exit(0);
}

const CORE = fs.readFileSync(path.join(__dirname, '..', 'server', 'shared', 'reader-core.js'), 'utf8');

async function runReader(html, url) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(`${CORE}\nwindow.__p = ssjReadPage('parts');`);
  const first = await w.__p;
  const m = /^SERP\|[a-z0-9]+\|1\/(\d+)\|/.exec(first);
  const parts = [first];
  for (let n = 2; n <= Number(m[1]); n++) parts.push(w.__sundarSerpPart(n));
  return { first, parts, run: S.assembleParts(parts)[0] };
}

const organic = (n, href, title, shown) => `<div class="g"><a href="${href}"><h3>${title}</h3></a><cite>${shown || href.replace(/^https:\/\//, 'https://').replace(/\/([^/]*)$/, ' › $1')}</cite></div>`;
const MAIN = `<!doctype html><html><body><div id="rcnt">
  <div id="tads"><div role="heading" aria-level="2">Sponsored results</div><a href="https://ads.example.com/buy"><h3>Buy now ad</h3></a></div>
  <div id="rso">
    <div class="wrap">
      <div class="aio"><div><div role="heading" aria-level="2">AI Overview</div>
        <p>Answer text <a href="https://zapier.com/blog/best/" aria-label="Zapier">1</a> <a href="https://www.google.com/search?q=more">g</a>
        <a href="https://www.youtube.com/watch?v=abc123XYZ00">video</a></p>
        <div class="foot"><a href="https://support.google.com/websearch">Learn more about AI Mode</a><a href="https://policies.google.com/privacy">Privacy Policy</a><a href="https://myactivity.google.com/search-services/history/search">See your Search history</a></div>
        <div role="button">Show more</div></div></div>
      ${organic(1, 'https://first.example.com/page', 'First organic result')}
      ${organic(2, 'https://support.google.com/webmasters/answer/1', 'Google Search Central help')}
    </div>
    <div class="paa"><span role="heading" aria-level="2">People also ask</span><div data-q="best rank checker"></div><div data-q="What is a rank tracker?"></div><div data-q="Is it free?"></div></div>
    <div class="forums"><div role="heading" aria-level="2">Discussions and forums</div>
      <a href="https://www.reddit.com/r/SEO/comments/1/x/"><div role="heading">Which rank tracker do you use?</div></a>
      <a href="https://www.reddit.com/r/SEO/comments/1/x/c1/">More</a>
      <a href="https://www.quora.com/Best-rank-tracker"><div role="heading">Best rank tracker? \u{1F50D} été 日本</div></a>
    </div>
    <div class="rest">
      ${organic(3, 'https://third.example.com/a?utm=1#frag', 'Third result with tracking')}
      ${organic(4, 'https://www.google.com/goto?url=CAESabc', 'Hidden link result', 'https://www.hidden-site.example.com › blog › post')}
      ${Array.from({ length: 6 }, (_, i) => organic(5 + i, `https://site${i}.example.org/long/path/to/page-${i}`, `Result number ${5 + i} with a fairly long title to fill the parts`)).join('')}
    </div>
  </div></div></body></html>`;

let passed = 0;
const t = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}\n       ${e.message}`);
    process.exitCode = 1;
  }
};

(async () => {
  console.log('Page reader on a mock main results page');
  const { first, parts, run } = await runReader(MAIN, 'https://www.google.com/search?q=best+rank+checker&gl=us&hl=en&pws=0');
  await t('splits into several parts, each ending |END', () => {
    assert.ok(parts.length >= 2, `parts: ${parts.length}`);
    parts.forEach((p) => assert.ok(p.split('\n')[0].endsWith('|END'), p.slice(-30)));
  });
  await t('every part fits the browser tool limit (under 1000 chars)', () => parts.forEach((p) => assert.ok(p.length < 1000, `${p.length}`)));
  await t('every part is plain ASCII', () => parts.forEach((p) => assert.ok(/^[\x00-\x7f]*$/.test(p))));
  await t('emoji and accents survive the round trip', () => assert.ok(run.forums.some((f) => f.title.includes('\u{1F50D}') && f.title.includes('été') && f.title.includes('日本'))));
  await t('AI Overview found, Google links skipped, YouTube rewritten', () => {
    assert.strictEqual(run.ai_overview.present, true);
    assert.deepStrictEqual(run.ai_overview.sources.map((s) => s.url), ['https://zapier.com/blog/best/', 'https://youtu.be/abc123XYZ00']);
  });
  await t('AI Overview box does not swallow the first organic results', () => {
    assert.strictEqual(run.organic[0].url, 'https://first.example.com/page');
  });
  await t('Google help pages count as real results', () => assert.strictEqual(run.organic[1].url, 'https://support.google.com/webmasters/answer/1'));
  await t('ads are not organic', () => assert.ok(!run.organic.some((o) => o.url.includes('ads.example.com'))));
  await t('tracking query and fragment removed', () => assert.strictEqual(run.organic[2].url, 'https://third.example.com/a'));
  await t('hidden Google link falls back to the shown domain', () => {
    const h = run.organic.find((o) => o.link_hidden);
    assert.ok(h, 'no hidden row');
    assert.strictEqual(h.domain, 'hidden-site.example.com');
    assert.strictEqual(h.url, '');
  });
  await t('organic positions run 1..N in page order', () => {
    assert.deepStrictEqual(run.organic.map((o) => o.position), run.organic.map((_, i) => i + 1));
    assert.strictEqual(run.organic.length, 10);
  });
  await t('People also ask read, search itself dropped', () => assert.deepStrictEqual(run.people_also_ask, ['What is a rank tracker?', 'Is it free?']));
  await t('forum block read, "More" dropped, block not mixed into organic', () => {
    assert.strictEqual(run.forums.length, 2);
    assert.ok(!run.organic.some((o) => o.url.includes('reddit.com')));
  });
  await t('ads counted', () => assert.ok(run.ads_found >= 1));

  console.log('Page reader edge cases');
  await t('bot check page stops with status bot_check', async () => {
    const r = await runReader('<html><body><form id="captcha-form"></form>Our systems have detected unusual traffic from your computer network.</body></html>', 'https://www.google.com/sorry/index');
    assert.strictEqual(r.run.status, 'bot_check');
    assert.strictEqual(r.parts.length, 1);
  });
  await t('People also ask without data-q cannot swallow results', async () => {
    const html = `<html><body><div id="rso"><div><span role="heading" aria-level="2">People also ask</span><div>question with no attribute</div></div>${organic(1, 'https://a.example.com/', 'A')}${organic(2, 'https://b.example.com/', 'B')}</div></body></html>`;
    const r = await runReader(html, 'https://www.google.com/search?q=x&gl=us&hl=en');
    assert.strictEqual(r.run.organic.length, 2);
  });
  await t('forums tab reads its results in order', async () => {
    const html = `<html><body><div id="rso"><a href="https://www.reddit.com/r/a/1/"><div role="heading">Thread one</div></a><a href="https://www.quora.com/q2"><div role="heading">Question two</div></a><a href="https://www.reddit.com/r/a/1/c/">More</a></div></body></html>`;
    const r = await runReader(html, 'https://www.google.com/search?q=x&gl=us&hl=en&udm=18');
    assert.strictEqual(r.run.vertical, 'forums');
    assert.deepStrictEqual(r.run.forums.map((f) => f.title), ['Thread one', 'Question two']);
  });
  await t('forums tab with Google\'s new tab code (udm=forums)', async () => {
    const html = `<html><body><div id="rso"><a href="https://www.reddit.com/r/a/1/"><div role="heading">Thread one</div></a></div></body></html>`;
    const r = await runReader(html, 'https://www.google.com/search?q=x&gl=us&hl=en&udm=forums');
    assert.strictEqual(r.run.vertical, 'forums');
  });
  await t('empty page reports nothing_read', async () => {
    const r = await runReader('<html><body><div id="rso"></div></body></html>', 'https://www.google.com/search?q=x&gl=us&hl=en&udm=7');
    assert.strictEqual(r.run.status, 'nothing_read');
  });

  console.log('Page reader, extension mode');
  {
    const html = `<!doctype html><html><body><a href="https://accounts.google.com/ServiceLogin?x=1">Sign in</a><div id="rso">
      <div class="g"><div><a href="https://www.google.com/goto?u=abc&sig=1"><h3>Hidden one</h3></a><div><cite>https://hidden.example › page</cite></div></div></div>
      <div class="g"><div><a href="https://open.example/a?utm=1"><h3>Open one</h3></a><cite>https://open.example › a</cite></div></div>
      </div><div id="footcnt"><span>London, UK</span><span>From your IP address</span><span>Results are not personalized</span></div></body></html>`;
    const dom = new JSDOM(html, { url: 'https://www.google.com/search?q=test&gl=gb&hl=en&pws=0&uule=w+CAIQICIeTG9uZG9uLEVuZ2xhbmQsVW5pdGVkIEtpbmdkb20', runScripts: 'outside-only' });
    dom.window.TextDecoder = require('util').TextDecoder;
    dom.window.eval(`${CORE}\nwindow.__o = ssjReadPage('object');`);
    const res = await dom.window.__o;
    await t('returns the whole result at once', () => assert.ok(res.packed && res.packed.o.length === 2));
    await t('lists the hidden links for the extension to look up', () => {
      assert.strictEqual(res.hidden.length, 1);
      assert.deepStrictEqual([res.hidden[0].key, res.hidden[0].i], ['o', 0]);
      assert.ok(res.hidden[0].href.includes('/goto?u=abc'));
      assert.strictEqual(res.packed.o[0][1], '~hidden.example');
    });
    await t('marks the result as from the extension', () => assert.strictEqual(res.packed.src, 'ext'));
    await t('sees that the page is signed out', () => assert.strictEqual(res.packed.si, 0));
    await t('reads the location Google shows, matched to the location asked for', () => assert.strictEqual(res.packed.loc, 'London'));
    await t('notes Google said results are not personalised', () => assert.strictEqual(res.packed.np, 1));
    const run = S.unpack(res.packed);
    await t('report side understands the new fields', () => {
      assert.ok(run);
    });
    {
      const aio = `<!doctype html><html><body><div id="search"><div><div role="heading" aria-level="2">AI Overview</div>
        <p>Text <a href="https://www.google.com/goto?u=a1&sig=1" aria-label="WP Hive"></a> <a href="https://www.google.com/goto?u=a2&sig=2" aria-labelledby="l2"></a><span id="l2">Quora</span></p></div>
        <div id="rso"><div class="g"><div><a href="https://www.google.com/goto?u=o1&sig=3"><h3>An organic page</h3></a><cite>https://example.org › page</cite></div></div></div></div></body></html>`;
      const dom2 = new JSDOM(aio, { url: 'https://www.google.com/search?q=update+blogs&gl=us&hl=en&igu=1', runScripts: 'outside-only' });
      dom2.window.TextDecoder = require('util').TextDecoder;
      dom2.window.eval(`${CORE}\nwindow.__o = ssjReadPage('object');`);
      const r2 = await dom2.window.__o;
      await t('AI Overview sources behind Google redirects are kept, with their names', () => {
        assert.strictEqual(JSON.stringify(r2.packed.ais.map((x) => x[0])), '["WP Hive","Quora"]');
        assert.strictEqual(JSON.stringify(r2.packed.ais.map((x) => x[1])), '["~","~"]');
        assert.deepStrictEqual(r2.hidden.filter((h) => h.key === 'ais').length, 2);
      });
      await t('hidden organic links keep the domain Google shows', () => assert.strictEqual(r2.packed.o[0][1], '~example.org'));
      await t('a hidden link with no domain reads as "Link hidden by Google" in the report', () => {
        const rep = S.buildReport({ results: [r2.packed], sections: ['ai_overview'] });
        assert.ok(rep.includes('| 1 | WP Hive | Link hidden by Google |'), rep);
      });
    }
    {
      // Signed out, Google's own page still carries what the hidden links point to.
      const html3 = `<!doctype html><html><body><div id="search">
        <div><div role="heading" aria-level="2">AI Overview</div>
          <p><a href="https://www.google.com/goto?url=CAES1&gsessionid=x" aria-label="Best rank trackers - Zapier"></a>
          <a href="https://www.google.com/goto?url=CAES2&gsessionid=x" aria-label="Semrush"></a></p></div>
        <div id="rso">
          <div class="g"><div><a href="https://www.google.com/goto?url=CAES3&gsessionid=x"><h3>OneLittleWeb list</h3></a><cite>https://onelittleweb.com › Top Tools</cite></div></div>
          <div class="g"><div><a href="https://www.google.com/goto?url=CAES4&gsessionid=x"><h3>Unknown page</h3></a><cite>https://nowhere.example › page</cite></div></div>
        </div></div>
        <script type="application/json">["x",[&quot;Zapier&quot;,3,&quot;https://zapier.com/blog/best-rank-tracker/&quot;,null],["Semrush",3,"https://www.semrush.com/a/"],["Semrush",3,"https://www.semrush.com/b/"],["OneLittleWeb",3,"https://onelittleweb.com/top-tools/best-rank-tracking-tools/"]]</script>
        </body></html>`;
      const dom3 = new JSDOM(html3, { url: 'https://www.google.com/search?q=best+rank+tracking+tools&gl=us&hl=en', runScripts: 'outside-only' });
      dom3.window.TextDecoder = require('util').TextDecoder;
      dom3.window.eval(`${CORE}\nwindow.__o = ssjReadPage('object');`);
      const r3 = await dom3.window.__o;
      await t('a hidden AI Overview source is filled in from the link Google embeds for it', () => assert.strictEqual(r3.packed.ais[0][1], 'https://zapier.com/blog/best-rank-tracker/'));
      await t('a source name that matches two embedded links stays hidden (never a guess)', () => assert.strictEqual(r3.packed.ais[1][1], '~'));
      await t('a hidden organic link is filled in when exactly one embedded link has its domain', () => assert.strictEqual(r3.packed.o[0][1], 'https://onelittleweb.com/top-tools/best-rank-tracking-tools/'));
      await t('a hidden organic link with no embedded match keeps the domain', () => assert.strictEqual(r3.packed.o[1][1], '~nowhere.example'));
    }
    {
      // Google's videos tab, signed out: each card carries its YouTube id.
      const vids = `<!doctype html><html><body><div id="rso">
        <div class="v"><div data-surl="https://www.youtube.com/watch?v=sgcz3FYtjk0" data-vid="sgcz3FYtjk0"><a href="https://www.google.com/goto?url=CAESv1&gsessionid=x"><div role="heading">First video</div></a></div><cite>YouTube</cite></div>
        <div class="v"><a href="https://www.google.com/goto?url=CAESv2&gsessionid=x"><div role="heading">Second video</div><div data-vid="vvT8k2cGcw4" data-surl="https://www.youtube.com/watch?v=vvT8k2cGcw4"></div></a></div>
        </div></body></html>`;
      const dom4 = new JSDOM(vids, { url: 'https://www.google.com/search?q=rank+tracker&gl=us&hl=en&udm=vids', runScripts: 'outside-only' });
      dom4.window.TextDecoder = require('util').TextDecoder;
      dom4.window.eval(`${CORE}\nwindow.__o = ssjReadPage('object');`);
      const r4 = await dom4.window.__o;
      await t('Google\'s new tab code udm=vids is read as the videos tab', () => assert.strictEqual(r4.packed.t, 'videos'));
      await t('hidden video links come back as YouTube links from the video id', () => assert.strictEqual(JSON.stringify(r4.packed.vi.map((x) => x[1])), JSON.stringify(['https://youtu.be/sgcz3FYtjk0', 'https://youtu.be/vvT8k2cGcw4'])));
      await t('nothing is left hidden on the videos tab', () => assert.strictEqual(r4.hidden.length, 0));
    }
    await t('report side keeps signed-out and location fields', () => {
      assert.strictEqual(run.signed_in, false);
      assert.strictEqual(run.google_location, 'London');
      assert.strictEqual(run.via, 'extension');
    });
  }

  console.log('Report safety');
  await t('a cut-off part is caught', () => {
    const cut = [...parts];
    cut[0] = cut[0].replace('|END', '');
    assert.throws(() => S.assembleParts(cut), (e) => e.code === 'TRUNCATED_PART');
  });
  await t('quoted parts (JSON strings) still assemble', () => {
    const quoted = parts.map((p) => JSON.stringify(p));
    assert.strictEqual(S.assembleParts(quoted)[0].organic.length, 10);
  });
  await t('reading the same page twice does not double results', () => {
    const r1 = S.buildReport({ parts, region_label: 'US' });
    const r2 = S.buildReport({ parts: [...parts, ...parts], region_label: 'US' });
    assert.strictEqual(r1, r2);
  });
  await t('csv stops spreadsheet formulas', () => {
    const packed = JSON.stringify({ v: '1', s: 'ok', k: 'x', t: 'all', p: 1, gl: 'us', hl: 'en', ads: 0, ai: 0, ais: [], o: [['=HYPERLINK("http://evil")', 'https://e.example.com/']], q: [], vi: [], nw: [], fo: [], w: [] });
    const csv = S.buildReport({ parts: [`SERP|zz9|1/1|${packed}|END`], format: 'csv' });
    assert.ok(csv.includes(`"'=HYPERLINK`));
  });
  await t('impossible part numbers rejected', () => assert.throws(() => S.assembleParts(['SERP|abc|1/99999999|{}|END']), (e) => e.code === 'BAD_RESULT'));
  await t('null packed data rejected cleanly', () => assert.throws(() => S.assembleParts(['SERP|abc|1/1|null|END']), (e) => e.code === 'BAD_RESULT'));

  console.log(`\n${passed} reader checks passed${process.exitCode ? ', some FAILED' : ', 0 failed'}`);
})();
