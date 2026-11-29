// A pretend Google for end-to-end tests. Served over HTTPS on this machine; test Chrome is
// told www.google.com lives here. It copies the page structure the page reader relies on,
// links results directly when signed in and through /goto redirects when signed out (as
// Google does), embeds the AI Overview's source links and the videos' YouTube ids in the page
// like Google, adds a late AI Overview, a robot check for keywords containing "robotcheck",
// and logs every request so the tests can see how the extension searched.
'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');

const ORGANIC = [
  ['Best Rank Trackers in 2026', 'https://zapier.com/blog/best-rank-tracker/'],
  ['Free Ranking Check', 'https://www.seobility.net/en/rankingcheck/'],
  ['12 Best Rank Tracking Tools', 'https://onelittleweb.com/best-rank-tracker/'],
  ['Rank Tracker Software', 'https://www.advancedwebranking.com/'],
  ['Local Rank Checker', 'https://localo.com/rank-checker'],
  ['SE Ranking: Rank Tracker', 'https://seranking.com/rank-tracker.html'],
];

function cookiesOf(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}

function page(body, signedIn) {
  const account = signedIn
    ? '<a href="https://accounts.google.com/SignOutOptions" aria-label="Google Account: Test User">T</a>'
    : '<a href="https://accounts.google.com/ServiceLogin?continue=x">Sign in</a>';
  return `<!doctype html><html><head><title>Google Search</title></head><body>
  <div id="top">${account}</div>
  <div id="rcnt"><div id="search">${body}</div></div>
  <div id="footcnt"><span>United States</span><span>From your IP address</span><span>Results are not personalized</span><a href="https://policies.google.com/privacy">Privacy</a></div>
  </body></html>`;
}

function link(url, i, signedIn) {
  return signedIn ? url : `https://www.google.com/goto?u=${Buffer.from(url).toString('base64').replace(/=+$/, '')}&sig=abc${i}`;
}

function result(title, url, i, signedIn) {
  const u = new URL(url);
  return `<div class="g"><div><a href="${link(url, i, signedIn)}"><h3>${title}</h3></a><div><cite>${u.origin}${u.pathname.replace(/\/$/, '').replace(/\//g, ' › ')}</cite></div></div></div>`;
}

function mainPage(q, signedIn) {
  const organic = ORGANIC.map(([t, u], i) => result(t, u, i + 1, signedIn)).join('');
  const forum = `<div><div role="heading" aria-level="2">Discussions and forums</div>
    <div><a href="${link('https://www.reddit.com/r/SEO/comments/abc/best_rank_tracker/', 20, signedIn)}"><div role="heading">Best rank tracker in 2026? r/SEO</div></a><cite>https://www.reddit.com › r › SEO</cite></div>
    <div><a href="${link('https://www.quora.com/What-is-the-best-rank-checker', 21, signedIn)}"><div role="heading">What is the best rank checker? Quora</div></a><cite>https://www.quora.com</cite></div>
    <a href="https://www.google.com/search?q=more&udm=18">More</a></div>`;
  const paa = `<div><div role="heading" aria-level="2">People also ask</div>
    <div data-q="What is the best free rank checker?"></div><div data-q="How do I check my Google ranking?"></div><div data-q="${q}"></div></div>`;
  // The AI Overview arrives late, like the real one.
  // Google embeds the AI Overview's source links in the page data, even when signed out.
  const data = `<script type="application/json">[[&quot;Ahrefs&quot;,3,&quot;https://ahrefs.com/rank-tracker&quot;,null],[&quot;Semrush&quot;,3,&quot;https://www.semrush.com/position-tracking/&quot;,null],[&quot;OneLittleWeb&quot;,3,&quot;https://onelittleweb.com/best-rank-tracker/&quot;,null]]</script>`;
  const aio = `<script>setTimeout(function(){var d=document.createElement('div');d.innerHTML='<div><div><div role="heading" aria-level="2">AI Overview</div><p>Some tools <a href="https://zapier.com/blog/best-rank-tracker/" aria-label="Zapier">1</a> <a href="https://www.youtube.com/watch?v=abc123XYZ00&t=5">v</a> <a href="${link('https://ahrefs.com/rank-tracker', 30, signedIn)}" aria-label="Ahrefs">2</a> <a href="${link('https://www.semrush.com/position-tracking/', 31, signedIn)}" aria-labelledby="src31"></a><span id="src31">Semrush</span></p></div></div>';var r=document.getElementById('rso');r.parentNode.insertBefore(d,r);},1500);</script>`;
  return page(`<div id="tads"><div role="heading" aria-level="2">Sponsored results</div><a href="https://ads.example.com/"><h3>An ad</h3></a></div><div id="rso">${organic}${forum}${paa}</div>${data}${aio}`, signedIn);
}

function tabPage(vertical, signedIn) {
  const sets = {
    forums: [
      ['Which rank tracker do you use? r/bigseo', 'https://www.reddit.com/r/bigseo/comments/x1/which_rank_tracker/'],
      ['Rank tracking tools compared, r/SEO', 'https://www.reddit.com/r/SEO/comments/x2/rank_tracking/'],
      ['Best SERP checker? Quora', 'https://www.quora.com/Best-SERP-checker'],
    ],
    videos: [
      ['How to Track Rankings, Video, watch on YouTube', 'https://www.youtube.com/watch?v=vid000001&list=x'],
      ['Rank Tracker Tutorial, Video, watch on YouTube', 'https://www.youtube.com/watch?v=vid000002'],
    ],
    news: [
      ['Google changes rank tracking', 'https://searchengineland.com/google-rank-tracking-2026'],
      ['AI Overviews update', 'https://www.theverge.com/ai-overviews-update'],
    ],
  };
  if (vertical === 'videos') {
    // Video cards carry the YouTube id (data-vid), as on Google's videos tab.
    const cards = sets.videos.map(([t, u], i) => {
      const id = new URL(u).searchParams.get('v');
      return `<div class="v"><div data-surl="https://www.youtube.com/watch?v=${id}" data-vid="${id}"><a href="${link(u, 40 + i, signedIn)}"><div role="heading">${t}</div></a></div><cite>YouTube</cite></div>`;
    });
    return page(`<div id="rso">${cards.join('')}</div>`, signedIn);
  }
  return page(`<div id="rso">${sets[vertical].map(([t, u], i) => result(t, u, 40 + i, signedIn)).join('')}</div>`, signedIn);
}

function start(port = 443) {
  const log = [];
  const server = https.createServer({ key: fs.readFileSync(path.join(__dirname, 'key.pem')), cert: fs.readFileSync(path.join(__dirname, 'cert.pem')) }, (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    const cookies = cookiesOf(req);
    log.push({ host: req.headers.host, path: url.pathname, query: url.search, cookies, dest: req.headers['sec-fetch-dest'] || '', at: Date.now() });
    const signedIn = !!cookies.SID;
    const html = (code, body, headers) => {
      res.writeHead(code, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, headers || {}));
      res.end(body);
    };
    if (req.headers.host && req.headers.host.startsWith('target-site')) return html(200, '<h1>target</h1>');
    if (url.pathname === '/search') {
      const q = url.searchParams.get('q') || '';
      if (/robotcheck/.test(q) && !cookies.GOOGLE_ABUSE_EXEMPTION) {
        return html(302, '', { Location: `/sorry/index?continue=${encodeURIComponent(url.pathname + url.search)}` });
      }
      const udm = url.searchParams.get('udm');
      const tbm = url.searchParams.get('tbm');
      const vertical = udm === '18' || udm === 'forums' ? 'forums' : udm === '7' || udm === 'vids' ? 'videos' : tbm === 'nws' ? 'news' : 'all';
      return html(200, vertical === 'all' ? mainPage(q, signedIn) : tabPage(vertical, signedIn));
    }
    if (url.pathname === '/__setup') {
      // Plants a "signed-in" browser the way Google itself would: through Set-Cookie.
      const c = (n, v) => `${n}=${v}; Domain=.google.com; Path=/; Secure; Max-Age=86400`;
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': [c('SID', 'secret-sid'), `${c('NID', 'my-own-nid')}; SameSite=None`, `${c('__Secure-3PSID', 'third-party-id')}; SameSite=None`, c('AEC', 'aec-keep'), c('SOCS', 'socs-keep')] });
      return res.end('<p>cookies set</p>');
    }
    if (url.pathname === '/__signout') {
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': 'SID=; Domain=.google.com; Path=/; Secure; Max-Age=0' });
      return res.end('<p>signed out</p>');
    }
    if (url.pathname === '/s2/favicons') {
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#6d55ec"/></svg>');
    }
    if (url.pathname === '/sorry/index') {
      return html(200, `<html><body><form id="captcha-form" action="/sorry/solve"><input type="hidden" name="continue" value="${url.searchParams.get('continue') || '/'}"><p>Our systems have detected unusual traffic from your computer network.</p><button id="solve" type="submit">I'm not a robot</button></form></body></html>`);
    }
    if (url.pathname === '/sorry/solve') {
      return html(302, '', { Location: url.searchParams.get('continue') || '/', 'Set-Cookie': 'GOOGLE_ABUSE_EXEMPTION=pass123; Domain=.google.com; Path=/; Secure; SameSite=None' });
    }
    if (url.pathname === '/goto') {
      const target = Buffer.from(url.searchParams.get('u') || '', 'base64').toString('utf8') || 'https://target-site.test/unknown';
      const t = new URL(target);
      t.searchParams.set('utm_source', 'google');
      return html(302, '', { Location: t.toString() });
    }
    return html(404, 'not found');
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, log, close: () => server.close() })));
}

module.exports = { start, ORGANIC };
if (require.main === module) start().then(() => console.log('mock google on 443'));
