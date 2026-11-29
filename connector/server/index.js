#!/usr/bin/env node
// SSJ Serp Checker: MCP server (the connector).
// Written from scratch, no SDK, no libraries. Speaks the Model Context Protocol
// (JSON-RPC 2.0, one message per line on stdin/stdout).
//
// Two ways a check runs, picked automatically:
//   1. With the SSJ Serp Checker extension (fast, every link): the connector hands the
//      searches to the extension over a local bridge on this computer, the extension runs
//      them in a background tab of the user's Chrome (personal results off, location set)
//      and sends the results back.
//   2. Without the extension (always works): the connector returns the search URLs and a
//      page reader, and Claude runs them in the user's browser itself.
// The connector never contacts Google itself.

'use strict';

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const serp = require('./serp');
const { COUNTRIES, CITIES } = require('./locations');
const { Bridge } = require('./bridge');

const SERVER_NAME = 'sundar-serp-checker';
const SERVER_TITLE = 'SSJ Serp Checker';
const SERVER_VERSION = '1.4.0';
const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const READER = `${fs.readFileSync(path.join(__dirname, 'shared', 'reader-core.js'), 'utf8').trim()}\n\nawait ssjReadPage('parts');`;
const WAIT_MS = Number(process.env.SSJ_WAIT_MS) || 40000;
const EXTENSION_URL = 'https://github.com/SundarShyamJha/ssj-serp-checker';

const log = (...a) => process.stderr.write(`[${SERVER_NAME}] ${a.join(' ')}\n`);
const bridge = new Bridge({ version: SERVER_VERSION, log });

// The most recent finished check, so copy_links works without running it again.
let latest = null;
const remember = (runs, opts) => {
  if (runs && runs.length) latest = { runs, sections: opts.sections, region_label: opts.region_label, at: Date.now() };
};

const WORKFLOW = [
  'How to run this check (follow in order):',
  '1. Use the browser that is available (Claude in Chrome preferred; Claude Desktop\'s built-in browser also works). Open ONE new tab for this run.',
  '2. For each search below, in order: navigate the tab to its URL, wait about 3 seconds, then run the page reader with the browser\'s JavaScript tool (paste the reader exactly as given).',
  '3. The reader returns text starting "SERP|<id>|1/N|". The browser tool only returns about 1,000 characters at a time, so when N is more than 1, run window.__sundarSerpPart(2) ... window.__sundarSerpPart(N) in the same tab. Keep every part exactly as returned, without editing it.',
  '4. If the reader data shows "s":"bot_check" or "consent": STOP. Tell the user Google is asking them to confirm in the open tab, wait for them to do it, then run the reader again on the same page. Never try to solve or get around the check yourself.',
  '5. If it shows "s":"nothing_read", wait 2 seconds and run it once more. If it still fails, read the tab with get_page_text and report what you can from it.',
  '6. Do not open the result links, click ads, or change Google settings. Leave about 3 to 5 seconds between searches.',
  '7. When all searches are done, close the tab you opened and call build_serp_report with ALL parts from ALL pages in one list (order does not matter), plus the same sections and the region label{JOB}. Show the user that report as it comes back.',
].join('\n');

const sectionsSchema = {
  type: 'array',
  items: { type: 'string', enum: serp.SECTION_NAMES },
  description:
    'What to return. "all" (default) = AI Overview + organic + People also ask + any video, news or forum blocks on the main page. Name "videos", "news" or "forums" to also read that Google tab for a full ranked list. Name a single section to get only that section.',
};
const checkProps = {
  keywords: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Keywords or prompts to check, exactly as a person would type them into Google' },
  country: { type: 'string', description: 'Country name or two-letter code, e.g. "United States", "us", "UK", "India". Leave out if the user did not say; the tool will ask for it.' },
  city: { type: 'string', description: 'Optional city, e.g. "New York", "London", "Bengaluru", or the full Google form "City,Region,Country".' },
  language: { type: 'string', description: 'Optional Google interface language code. Defaults to "en" (recommended: the page reader recognises section headings in English).' },
  sections: sectionsSchema,
  pages: { type: 'integer', minimum: 1, maximum: 3, description: 'How many result pages to read per search (1 to 3). Default 1, which is the top 10.' },
};

const TOOLS = [
  {
    name: 'run_serp_check',
    title: 'Check Google rankings',
    description:
      'Start here for any request like "check Google rankings for X in the US". If the SSJ Serp Checker browser extension is connected, it runs the whole check in a background tab of the user\'s Chrome (personal results off, location set) and returns the finished report with every link. If the extension is not connected, it returns the search plan and page reader so you can run the check in the browser yourself (then follow the steps it gives). ' +
      'If the user did not give a country, call this without country: it returns REGION_NEEDED, then ask the user which country (and optionally city). ' +
      'To read what the ranking videos say, pass the video links from the report to the SSJ YouTube Transcript connector\'s get_transcripts tool, if it is installed.',
    inputSchema: {
      type: 'object',
      properties: {
        ...checkProps,
        view: { type: 'string', description: 'No longer used (kept so older requests still work). The extension always searches with the browser\'s own Google session, personal results off.' },
        format: { type: 'string', enum: ['markdown', 'csv', 'links'], description: 'markdown (default) report, csv for a spreadsheet, or links for only the link lists' },
      },
      required: ['keywords'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'get_check_results',
    title: 'Get a running check\'s results',
    description: 'Waits for a check that run_serp_check started through the extension and returns its report, or its progress if it is still running. Use the job_id that run_serp_check gave.',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'string', description: 'The job id from run_serp_check' },
        format: { type: 'string', enum: ['markdown', 'csv', 'links'], description: 'Report format. Default markdown.' },
      },
      required: ['job_id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'copy_links',
    title: 'Copy ranking links',
    description:
      'Copies the links of the ranking pages from the latest check (or a given job) to the user\'s clipboard, and returns them as copy-ready lists. Sections: all (the All tab\'s organic results), ai_overview, videos, news, forums. Default: every section that has links.',
    inputSchema: {
      type: 'object',
      properties: {
        sections: { type: 'array', items: { type: 'string', enum: ['all', 'ai_overview', 'videos', 'news', 'forums'] }, description: 'Which sections to copy. Default all sections.' },
        keyword: { type: 'string', description: 'Only this keyword. Default every keyword in the check.' },
        job_id: { type: 'string', description: 'A job id from run_serp_check. Default: the latest check.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
  {
    name: 'extension_status',
    title: 'Is the browser extension connected',
    description: 'Says whether the SSJ Serp Checker browser extension is connected to this connector, and how to install it if not.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'plan_serp_check',
    title: 'Plan a ranking check to run in the browser',
    description:
      'Builds unbiased, location-specific Google search URLs and returns the page reader plus step-by-step instructions for running the check in the browser yourself. run_serp_check does this automatically when the extension is not connected; use this only when you want the browser route on purpose.',
    inputSchema: { type: 'object', properties: checkProps, required: ['keywords'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'get_page_reader_script',
    title: 'Get the page reader',
    description: 'Returns the JavaScript page reader on its own, to run in a Google results tab with the browser\'s JavaScript tool. The plan already includes it; use this if you need it again.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'build_serp_report',
    title: 'Build the ranking report',
    description:
      'Turns the page reader output into a clean report: AI Overview cited sources, organic results, People also ask, videos, news and forums, each in ranking order with links, plus copy-ready link lists. Pass every "SERP|..." part from every page; it reassembles them and says if any part is missing. If you are finishing a check the extension started, also pass its job_id to merge both.',
    inputSchema: {
      type: 'object',
      properties: {
        parts: { type: 'array', items: { type: 'string' }, description: 'Every "SERP|..." part the page reader returned, from every page, exactly as returned. Order does not matter.' },
        job_id: { type: 'string', description: 'Optional: an extension job whose pages should be included too' },
        sections: { type: 'array', items: { type: 'string', enum: serp.SECTION_NAMES }, description: 'Same sections as the plan. Default "all".' },
        format: { type: 'string', enum: ['markdown', 'csv', 'links'], description: 'markdown (default), csv for a spreadsheet, or links for only the link lists' },
        region_label: { type: 'string', description: 'Optional label for the region, e.g. "United States (New York)". The plan returns this label.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'list_locations',
    title: 'List supported countries and cities',
    description: 'Lists the countries and cities this connector can simulate. Any other city works too if given in Google\'s form "City,Region,Country".',
    inputSchema: { type: 'object', properties: { search: { type: 'string', description: 'Optional filter, e.g. "india" or "texas"' } }, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'build_search_url',
    title: 'Build one unbiased Google search URL',
    description: 'Builds a single unbiased, location-specific Google search URL for one keyword, for when the user just wants to open the results themselves.',
    inputSchema: {
      type: 'object',
      properties: {
        keyword: { type: 'string', description: 'The search' },
        country: { type: 'string', description: 'Country name or two-letter code' },
        city: { type: 'string', description: 'Optional city' },
        language: { type: 'string', description: 'Optional language code' },
        tab: { type: 'string', enum: ['all', 'videos', 'news', 'forums'], description: 'Which Google tab. Default all.' },
      },
      required: ['keyword', 'country'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

const POPULAR = 'United States (us), United Kingdom (gb), India (in), Canada (ca), Australia (au), Germany (de), Singapore (sg), United Arab Emirates (ae)';

function regionNeeded(tool) {
  return (
    'REGION_NEEDED: the user did not say which country to check.\n' +
    `Ask the user before searching (one short question). Popular choices: ${POPULAR}. They can also add a city (e.g. New York, London, Bengaluru).\n` +
    `Then call ${tool} again with the same keywords plus country (and city if given).`
  );
}

function makePlan(a, tool) {
  try {
    return { plan: serp.planSearches(a) };
  } catch (err) {
    if (err.code === 'REGION_NEEDED') return { text: regionNeeded(tool) };
    throw err;
  }
}

/** The browser route: search URLs, steps and the page reader for Claude to run. */
function planText(plan, { intro, searches, jobId } = {}) {
  const r = plan.region;
  const list = searches || plan.searches;
  const lines = [
    intro || null,
    `Plan ready: ${list.length} page(s) to read for ${[...new Set(list.map((s) => s.keyword))].length} keyword(s).`,
    `Region: ${r.label} · Google country gl=${r.countryCode} · language hl=${r.language} · personalisation off (pws=0) · location code set${r.city ? ` for ${r.city}` : ` for ${r.countryName}`}.`,
    r.language !== 'en' ? `Note: language "${r.language}" is set. The page reader recognises Google's section headings in English, so AI Overview and feature blocks may be missed; organic results still work.` : null,
    r.city && r.cityKnown === false ? `Note: "${r.city}" is not in the built-in city list; Google may ignore it if the spelling differs from its own.` : null,
    `Sections: ${plan.sections.join(', ')} · pages per search: ${plan.pages}`,
    `Region label for the report: ${r.label}`,
    '',
    'Searches:',
    ...list.map((s, i) => `${i + 1}. "${s.keyword}" · ${s.vertical === 'all' ? 'main results page' : `${s.vertical} tab`} · page ${s.page}\n   ${s.url}`),
    '',
    WORKFLOW.replace('{JOB}', jobId ? `, and job_id "${jobId}" so the pages the extension already read are included` : ''),
    '',
    'Page reader (run as-is with the browser JavaScript tool in each results tab; it only reads the page):',
    '```js',
    READER,
    '```',
  ];
  return lines.filter((l) => l !== null).filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

const NOT_CONNECTED_INTRO =
  'The SSJ Serp Checker browser extension is not connected, so run this check through the browser now (steps below). Do not stop or ask the user first. ' +
  'Mention to the user once, after the report: installing the free SSJ Serp Checker extension makes checks faster, in one step, with every link.';

function outdatedIntro() {
  const s = bridge.status();
  const v = s.copies.map((c) => `v${c.version}`).join(', ');
  return `The SSJ Serp Checker extension in Chrome is out of date (${v}; checks need v${s.minVersion} or newer), so run this check through the browser now (steps below). Do not stop or ask the user first. ` +
    `After the report, tell the user once: update the extension from ${EXTENSION_URL}/releases/latest (replace the folder's contents, then click the reload arrow on its card in chrome://extensions), and remove any older copy of SSJ Serp Checker there.`;
}

/** A page the extension actually read (not empty, not stopped by a robot check). */
const usable = (r) => !!r && typeof r === 'object' && ['ok', 'no_results'].includes(r.s);

function jobRuns(job) {
  return job.results.filter(usable);
}

function progressLine(job) {
  const done = job.results.filter(Boolean).length;
  const cur = job.current ? ` Now reading "${job.current.keyword}" (${job.current.vertical === 'all' ? 'main results' : `${job.current.vertical} tab`}, page ${job.current.page}).` : '';
  return `${done} of ${job.searches.length} page(s) read.${cur}`;
}

/** What Claude gets back for an extension job, whatever state it is in. */
function jobReply(job, format, plan) {
  const runs = jobRuns(job);
  const opts = { sections: job.sections, region_label: job.region_label, format };
  if (job.status === 'queued' || job.status === 'running') {
    const human = job.waitingHuman
      ? `\nWaiting for the user: ${job.waitingHuman} Tell the user to answer it in the Google tab the extension brought to the front; the check carries on by itself afterwards.`
      : '';
    return `Still running in the SSJ Serp Checker extension (job_id "${job.id}"). ${job.status === 'queued' ? 'Waiting for the extension to start it.' : progressLine(job)}${human}\nCall get_check_results with job_id "${job.id}" to wait for the rest. Do not start the same check again.`;
  }
  // Pages the extension could not read go to the browser route, so the check always finishes.
  const missing = job.searches.filter((s) => !usable(job.results[s.index]));
  const report = runs.length ? serp.render(runs, opts) : '';
  if (runs.length) remember(runs, opts);
  if (job.status === 'done' && !missing.length) {
    return `${report}\n\nChecked by the SSJ Serp Checker extension (job_id "${job.id}"). The user can also open the extension to see and copy these results. Use copy_links to copy links to the clipboard.`;
  }
  // Stopped, lost or failed: give what was read, plus the browser route for the rest.
  const why = {
    stopped: job.message || 'Google asked the user to confirm they are human and the check was not completed in time.',
    lost: job.message,
    failed: `The extension reported a problem: ${job.message}`,
    cancelled: job.message,
    done: 'The extension could not read some pages.',
  }[job.status] || job.message;
  const head = report ? `${report}\n\n---\n\n` : '';
  if (!missing.length) return `${head}Note: ${why}`;
  const rest = plan
    ? planText(plan, {
      searches: missing,
      jobId: job.id,
      intro: `The extension read ${runs.length} of ${job.searches.length} page(s). ${why} Do not stop here and do not ask the user: read the remaining ${missing.length} page(s) in the browser now, with the steps below, so the user gets the full result.`,
    })
    : '';
  return `${head}${rest || `Note: ${why} ${missing.length} page(s) were not read.`}`;
}

// Plans are kept with their job so a stopped job can hand the rest to the browser route.
const jobPlans = new Map();

/** Copies text to this computer's clipboard. Resolves true if it worked. */
function copyToClipboard(text) {
  const tries =
    process.platform === 'win32'
      ? [['clip', []]]
      : process.platform === 'darwin'
        ? [['pbcopy', []]]
        : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']], ['xsel', ['--clipboard', '--input']]];
  const attempt = (i) =>
    new Promise((resolve) => {
      if (i >= tries.length) return resolve(false);
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      try {
        const child = spawn(tries[i][0], tries[i][1], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
        const timer = setTimeout(() => {
          child.kill();
          finish(false);
        }, 3000);
        child.on('error', () => {
          clearTimeout(timer);
          finish(null);
        });
        child.on('exit', (code) => {
          clearTimeout(timer);
          finish(code === 0);
        });
        child.stdin.on('error', () => {});
        child.stdin.end(text);
      } catch (e) {
        finish(null);
      }
    }).then((ok) => (ok === null ? attempt(i + 1) : ok));
  return attempt(0);
}

const HANDLERS = {
  async run_serp_check(a) {
    const made = makePlan(a, 'run_serp_check');
    if (made.text) return made.text;
    const { plan } = made;
    if (!bridge.connected()) return planText(plan, { intro: bridge.outdated() ? outdatedIntro() : NOT_CONNECTED_INTRO });
    const job = bridge.createJob({
      searches: plan.searches,
      sections: plan.sections,
      region_label: plan.region.label,
      keywords: [...new Set(plan.searches.map((s) => s.keyword))],
    });
    jobPlans.set(job.id, plan);
    await bridge.waitForJob(job.id, WAIT_MS);
    // The extension never picked it up (busy, or Chrome closed just now): use the browser route.
    if (job.status === 'queued' && !bridge.connected()) {
      bridge.cancelJob(job.id, 'The extension did not pick up the check.');
      return planText(plan, { intro: bridge.outdated() ? outdatedIntro() : NOT_CONNECTED_INTRO });
    }
    return jobReply(job, a.format, plan);
  },

  async get_check_results(a) {
    const job = bridge.getJob(a.job_id);
    if (!job) throw new serp.SerpError(`No check with job_id "${a.job_id}" in this session. Start it again with run_serp_check.`, 'BAD_INPUT');
    await bridge.waitForJob(job.id, WAIT_MS);
    return jobReply(job, a.format, jobPlans.get(job.id));
  },

  async copy_links(a) {
    let source = latest;
    if (a.job_id) {
      const job = bridge.getJob(a.job_id);
      if (!job) throw new serp.SerpError(`No check with job_id "${a.job_id}" in this session.`, 'BAD_INPUT');
      source = { runs: jobRuns(job), sections: job.sections };
    }
    if (!source || !source.runs.length) throw new serp.SerpError('There is no finished check to copy links from yet. Run a check first.', 'NO_CHECK');
    const R = require('./shared/report');
    let summaries = R.summarise(source.runs, { sections: source.sections });
    if (a.keyword) {
      const k = String(a.keyword).trim().toLowerCase();
      summaries = summaries.filter((s) => s.keyword.toLowerCase() === k);
      if (!summaries.length) throw new serp.SerpError(`The check has no keyword "${a.keyword}".`, 'BAD_INPUT');
    }
    const groups = R.renderLinks(summaries, a.sections);
    if (!groups.length) return 'No links were found for those sections.';
    const multi = summaries.length > 1;
    const plain = groups.map((g) => `${multi ? `${g.keyword} · ` : ''}${g.label}\n${R.linksText(g.links)}`).join('\n\n');
    const copied = await copyToClipboard(plain);
    const total = groups.reduce((n, g) => n + g.links.length, 0);
    const blocks = groups.map((g) => `**${multi ? `"${g.keyword}" · ` : ''}${g.label}** (${g.links.length})\n\`\`\`text\n${R.linksText(g.links)}\n\`\`\``).join('\n\n');
    return `${copied ? `Copied ${total} link(s) to the clipboard.` : 'Could not reach the clipboard on this computer, so here are the links to copy.'}\n\n${blocks}`;
  },

  async extension_status() {
    const s = bridge.status();
    const extra = s.copies.length > 1
      ? ` Note: ${s.copies.length} copies of the extension are running in Chrome (${s.copies.map((c) => `v${c.version}`).join(', ')}). Checks go to the newest one; tell the user to remove the older copies in chrome://extensions.`
      : '';
    if (s.connected) {
      return `The SSJ Serp Checker extension is connected (extension v${s.extension.version}, local bridge port ${s.port}). run_serp_check will use it.${extra}`;
    }
    if (s.outdated) {
      return `The SSJ Serp Checker extension is linked but out of date (${s.copies.map((c) => `v${c.version}`).join(', ')}; checks need v${s.minVersion} or newer). run_serp_check still works through the browser route. To update: download the extension from ${EXTENSION_URL}/releases/latest, replace the folder's contents, then click the reload arrow on its card in chrome://extensions. Remove any older copy of SSJ Serp Checker there.`;
    }
    return [
      'The SSJ Serp Checker extension is not connected. run_serp_check still works through the browser route.',
      s.port ? `The connector is ready for it on local port ${s.port}.` : 'The connector could not open its local bridge (all ports 47615 to 47619 are busy), so the extension cannot connect to this window.',
      `To install it: download the extension from ${EXTENSION_URL}, open chrome://extensions, switch on Developer mode, click "Load unpacked" and pick the extension folder. Keep Chrome open while checks run.`,
    ].join('\n');
  },

  async plan_serp_check(a) {
    const made = makePlan(a, 'plan_serp_check');
    return made.text || planText(made.plan);
  },

  async get_page_reader_script() {
    return `Run this as-is with the browser JavaScript tool in a Google results tab. It returns text starting "SERP|".\n\n\`\`\`js\n${READER}\n\`\`\``;
  },

  async build_serp_report(a) {
    const job = a.job_id ? bridge.getJob(a.job_id) : null;
    if (a.job_id && !job) throw new serp.SerpError(`No check with job_id "${a.job_id}" in this session.`, 'BAD_INPUT');
    const runs = [...(job ? jobRuns(job) : []), ...serp.collectRuns({ parts: a.parts })];
    if (!runs.length) throw new serp.SerpError('Pass every page reader output (all "SERP|..." parts) as a list in "parts".', 'BAD_INPUT');
    const opts = { sections: a.sections || (job && job.sections), format: a.format, region_label: a.region_label || (job && job.region_label) };
    const text = serp.render(runs, opts);
    remember(runs, opts);
    return text;
  },

  async list_locations(a) {
    const q = String(a.search || '').toLowerCase().trim();
    const countries = COUNTRIES.filter((c) => !q || c.name.toLowerCase().includes(q) || c.code === q);
    const cities = CITIES.filter((c) => !q || c.canonical.toLowerCase().includes(q) || c.city.toLowerCase().includes(q) || c.country === q);
    return [
      `Countries (${countries.length}): ${countries.map((c) => `${c.name} (${c.code}, local language ${c.hl})`).join('; ') || 'none match'}`,
      '',
      `Cities (${cities.length}):`,
      ...cities.map((c) => `- ${c.city}: ${c.canonical}`),
      '',
      'Any other city works if given as "City,Region,Country" in Google\'s spelling, e.g. "Austin,Texas,United States".',
    ].join('\n');
  },

  async build_search_url(a) {
    if (!String(a.keyword || '').trim()) throw new serp.SerpError('Give a keyword.', 'BAD_INPUT');
    const region = serp.resolveRegion({ country: a.country, city: a.city, language: a.language });
    return serp.buildSearchUrl(String(a.keyword || '').trim(), region, a.tab || 'all', 1);
  },
};

// ---------- JSON-RPC plumbing ----------

const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const replyError = (id, code, message) => send({ jsonrpc: '2.0', id: id === undefined ? null : id, error: { code, message } });

async function handleRequest(msg) {
  const { id, method } = msg;
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  switch (method) {
    case 'initialize': {
      const v = SUPPORTED_PROTOCOLS.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED_PROTOCOLS[0];
      return reply(id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: SERVER_TITLE, version: SERVER_VERSION },
        instructions:
          'SSJ Serp Checker. For any Google ranking check call run_serp_check (ask the user for a country if it returns REGION_NEEDED). ' +
          'If the SSJ Serp Checker extension is connected it returns the finished report; if it says the check is still running, call get_check_results with the job_id. ' +
          'If the extension is not connected it returns a browser plan: open each URL in the user\'s browser, run the page reader there, then call build_serp_report. ' +
          'Show the report\'s "Links to copy" lists as code blocks so the user can copy them; copy_links puts links on the clipboard. ' +
          'Never solve or get around Google\'s bot checks: the user does that. For hundreds of keywords, suggest a bulk SERP service instead.',
      });
    }
    case 'ping':
      return reply(id, {});
    case 'tools/list':
      return reply(id, { tools: TOOLS });
    case 'tools/call': {
      const handler = HANDLERS[params.name];
      if (!handler) return replyError(id, -32602, `Unknown tool: ${params.name}`);
      const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
      try {
        const text = await handler(args);
        log(`${params.name} ok`);
        return reply(id, { content: [{ type: 'text', text }], isError: false });
      } catch (err) {
        log(`${params.name} failed: ${err && err.message}`);
        const message = err instanceof serp.SerpError ? err.message : `Unexpected problem: ${err && err.message}`;
        return reply(id, { content: [{ type: 'text', text: message }], isError: true });
      }
    }
    case 'resources/list':
      return reply(id, { resources: [] });
    case 'prompts/list':
      return reply(id, { prompts: [] });
    default:
      return replyError(id, -32601, `Method not found: ${method}`);
  }
}

let pending = 0;
let inputClosed = false;
const shutdown = () => {
  bridge.stop();
  process.exit(0);
};
function handleLine(line) {
  const t = line.trim();
  if (!t) return;
  let msg;
  try {
    msg = JSON.parse(t);
  } catch {
    return replyError(null, -32700, 'Parse error: message was not valid JSON');
  }
  if (Array.isArray(msg) && !msg.length) return replyError(null, -32600, 'Invalid request: empty batch');
  for (const m of Array.isArray(msg) ? msg : [msg]) {
    if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') {
      if (m && m.id !== undefined && (m.result !== undefined || m.error !== undefined)) continue;
      replyError(m && m.id, -32600, 'Invalid request');
      continue;
    }
    if (m.id === undefined || m.id === null) continue;
    pending++;
    handleRequest(m)
      .catch((err) => replyError(m.id, -32603, `Internal error: ${err && err.message}`))
      .finally(() => {
        pending--;
        if (inputClosed && pending === 0) shutdown();
      });
  }
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on('line', handleLine);
rl.on('close', () => {
  inputClosed = true;
  if (pending === 0) shutdown();
});
process.on('uncaughtException', (e) => log('uncaught:', e && e.stack));
process.on('unhandledRejection', (e) => log('unhandled:', e && (e.stack || e)));
if (process.env.SSJ_NO_BRIDGE !== '1') {
  const ports = process.env.SSJ_PORTS ? process.env.SSJ_PORTS.split(',').map(Number) : undefined;
  bridge.start(ports);
}
log(`started v${SERVER_VERSION} (node ${process.version})`);
