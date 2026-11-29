<div align="center">

<img src="docs/banner.png" alt="SSJ Serp Checker: every Google ranking link, for any country or city" width="100%">

# SSJ Serp Checker

**See exactly what Google ranks for any keyword, in any country or city, signed out of Google.**<br>
AI Overview sources, organic results, People also ask, videos, news and forums, in ranking order, with every link ready to copy.

[![License: MIT](https://img.shields.io/badge/license-MIT-6d55ec?style=flat-square)](LICENSE)
[![Chrome extension](https://img.shields.io/badge/Chrome-Manifest%20V3-121117?style=flat-square&logo=googlechrome&logoColor=white)](#install-the-chrome-extension)
[![Claude connector](https://img.shields.io/badge/Claude-MCP%20connector-121117?style=flat-square)](#install-the-claude-connector)
[![No API key](https://img.shields.io/badge/API%20key-not%20needed-c2e5b2?style=flat-square)](#how-it-stays-free)
[![Zero dependencies](https://img.shields.io/badge/dependencies-0-e9ff8c?style=flat-square)](#for-developers)

[Download](https://github.com/SundarShyamJha/ssj-serp-checker/releases/latest) · [Quick start](#quick-start) · [Use cases](#what-marketers-use-it-for) · [How it works](#how-the-two-parts-work-together) · [Privacy](#privacy-and-permissions) · [FAQ](#faq)

</div>

---

Your own Google results are personalised. They follow your sign-in, your search history and where you are. If you write content, run SEO or GEO, or report rankings to clients, you need the results your audience sees in their market.

SSJ Serp Checker gives you those results. Type a keyword, pick a country (and a city if you want), and it returns every section of the results page in order, from a clean, signed-out search. Run it from a Chrome extension, or ask Claude to run it for you.

It is free, open source and written from scratch with no third-party libraries. There is no SERP API, no account and no server in the middle.

## What marketers use it for

| You want to | Run | What you get |
|---|---|---|
| **Find the pages that rank** for a keyword in your target market | Main results | The top 10, 20 or 30 organic pages in order, ads left out |
| **Write content that can outrank them** | Main results | Pages to beat, plus the People also ask questions to answer in your FAQ |
| **See what Google's AI Overview cites** (GEO, AI visibility) | Main results | Every source the AI Overview links to, in the order it cites them |
| **Find videos that perform** for a topic | Videos tab | The YouTube and other videos Google ranks, in order, as short links |
| **Track the latest news** on a topic | News tab | The articles Google ranks right now and the outlets covering it |
| **Find forum threads to join** (Reddit, Quora and others) | Forums tab | The discussions Google ranks, which also feed AI answers |
| **Compare markets** | Same keyword, different countries | How the US, UK, India or any of 48 countries differ |
| **Check a city** | Any city, such as Austin or London | Local results as Google shows them there |
| **Monitor competitors and clients** | The same keywords on a schedule you keep | Positions to log over time; export to CSV |

## What a check returns

For every keyword:

1. **AI Overview sources** in the order Google cites them
2. **Organic results** from the All tab, in ranking order, ads left out
3. **People also ask** questions
4. **Videos, News and Forums**: the full ranking from each of those Google tabs, plus any block shown on the main page
5. **Copy-ready links** for each section, a copy button on every link, CSV export and a Markdown report

Each check also says how it ran: signed in or signed out, and the location Google confirmed in its own footer. That way you know the ranking is clean.

<p align="center"><img src="docs/results.png" alt="The results screen: AI Overview sources, organic results, People also ask, videos and forums, each with copy buttons" width="92%"></p>

## Quick start

1. **Download** `ssj-serp-checker-extension.zip` (and `ssj-serp-checker.mcpb` if you use Claude Desktop) from the [latest release](https://github.com/SundarShyamJha/ssj-serp-checker/releases/latest).
2. **Install the extension:** unzip it, open `chrome://extensions`, switch on **Developer mode**, click **Load unpacked** and pick the folder.
3. **Run a check:** click the SSJ Serp Checker icon, type a keyword, pick a country and click **Run check**.

For Claude, double-click the `.mcpb` file to add the connector to Claude Desktop, then ask: *"Use SSJ Serp Checker to check best rank checker in the United States."*

## How the two parts work together

<p align="center"><img src="docs/how-it-works.png" alt="You or Claude, then the SSJ connector, the SSJ extension, and Google" width="100%"></p>

| What you install | How a check runs |
|---|---|
| **Extension only** | Type keywords into the extension and see results on its own screen. No Claude needed. |
| **Connector only** | Claude opens each search in your browser, reads the page with the connector's page reader and builds the report. |
| **Both (recommended)** | Ask Claude. The connector hands the check to the extension, which runs it signed out in a minimised window and sends the results straight back. One step for Claude, with full links. |

The connector and the extension talk over a small server on your own computer (`127.0.0.1`, ports 47615 to 47619). Nothing between them goes over the internet, and web pages cannot use that connection.

## Install the Chrome extension

1. Download `ssj-serp-checker-extension.zip` from the [latest release](https://github.com/SundarShyamJha/ssj-serp-checker/releases/latest).
2. Unzip it somewhere permanent, such as your Documents folder. You get a folder called `ssj-serp-checker-extension`. Chrome loads the extension from this folder, so keep it.
3. Open `chrome://extensions` in Chrome.
4. Switch on **Developer mode** (top right).
5. Click **Load unpacked** and pick the `ssj-serp-checker-extension` folder.
6. Click the puzzle-piece icon in the toolbar and pin **SSJ Serp Checker**.

**To update:** download the new zip, replace the folder's contents, and click the reload arrow on the extension's card in `chrome://extensions`. Your saved checks stay.

The extension isn't on the Chrome Web Store yet, which is why it loads through Developer mode. It should also work in other Chromium browsers such as Edge and Brave; only Chrome is tested.

## Install the Claude connector

**Claude Desktop (recommended):**

1. Download `ssj-serp-checker.mcpb` from the [latest release](https://github.com/SundarShyamJha/ssj-serp-checker/releases/latest).
2. Double-click it. Claude Desktop opens its install screen. Click **Install**.
3. If double-clicking does nothing, open Claude Desktop, go to **Settings > Extensions > Advanced settings**, click **Install Extension...** and pick the file.

Claude Desktop warns that the connector isn't from its official directory. That is normal for a connector you install yourself.

**Other MCP clients (Claude Code, Cursor and others):** download the source, then point your client at the connector's server file. It needs Node.js 18 or newer. For Claude Code:

```bash
claude mcp add ssj-serp-checker -- node /path/to/ssj-serp-checker/connector/server/index.js
```

For clients that use a JSON config:

```json
{
  "mcpServers": {
    "ssj-serp-checker": {
      "command": "node",
      "args": ["/path/to/ssj-serp-checker/connector/server/index.js"]
    }
  }
}
```

With the extension installed, checks run the same way in any of these clients. Without it, the client needs its own browser tool to run the searches.

## Check the link

Open the extension's popup. With Claude Desktop running and the connector installed, the top right says **Linked to Claude**. **Standalone** means the connector isn't running; the extension still works on its own.

You can also ask Claude: *"Is my SSJ Serp Checker extension connected?"*

## Run a check from Claude

Ask in plain words. Name the country; if you leave it out, Claude asks.

```text
Use SSJ Serp Checker to check "best rank checker" in the United States, with the forums and videos tabs.
```

```text
Check these keywords in the UK, top 20, and give me only the AI Overview sources:
ai visibility tool, llm rank tracker, geo software
```

```text
Run SSJ Serp Checker for "kubernetes cost optimization" in Austin, Texas, and copy the forum links.
```

With the extension linked, the check runs in a minimised Chrome window and the report comes back with a table per section and a **Links to copy** block for each. Say *"copy the video links"* and Claude puts them on your clipboard. Long checks keep running while Claude waits and checks back.

## Run a check from the extension

<p align="center"><img src="docs/popup.png" alt="The popup: keywords, country, city, what to read, depth and view" width="360"></p>

1. Click the SSJ Serp Checker icon.
2. Type keywords, one per line (up to 20).
3. Pick a country, and a city if you want one.
4. Choose what to read: **Main results**, and the **Videos**, **News** or **Forums** tabs for their full rankings.
5. Pick **Clean** (Google embedded and signed out, like SERP simulators show it) or **My Google** (your own signed-in view).
6. Click **Run check**. The full view opens and fills in as each page is read.

<p align="center"><img src="docs/new-check.png" alt="The full view with the new check form" width="92%"></p>

## Copy links and export

- **Every link** has its own copy button.
- **Every section** has a **Copy links** button that copies its links in ranking order, one per line.
- **Copy all links** copies every section at once, grouped under headings.
- **Export CSV** downloads keyword, section, position, title, URL and domain, ready for Google Sheets or Excel.
- **Copy report (Markdown)** copies the whole report for docs, Notion or Slack.
- **History** keeps your last 30 checks, including the ones Claude ran.

## Why results differ from your own Google

Google ranks results differently for signed-in accounts, even with personalisation switched off. In a side-by-side test of the same keyword, a signed-in check and a signed-out check shared only 4 or 5 of their top 9 results.

In **Clean** view, Google loads inside the extension's own page, in an embedded frame, the same way SERP simulator extensions show it:

- the frame gets only the cookies a third-party frame would get, so your sign-in is left out and Google shows the signed-out page
- your other browser cookies still go along, so Google sees a normal browser and robot checks stay rare
- Google can't write cookies back into your browser

Your other tabs and your Google sign-in stay exactly as they are.

Every search also carries the country (`gl`), the language (`hl`), the exact location in Google's own location code (`uule`), personalisation off (`pws=0`) and no auto-correction (`nfpr=1`). The report then reads the location Google shows in its footer and confirms it matches.

Signed out, Google hides result links behind its own redirect. The extension asks that redirect where it leads, without opening the page, so you still get full links.

## Locations

48 countries, plus any city. Pick a listed city, or type any city in Google's format: `City,Region,Country` (for example `Portland,Oregon,United States`).

<details>
<summary><b>All countries and listed cities</b></summary>

**Countries:** United States, United Kingdom, India, Canada, Australia, New Zealand, Ireland, Singapore, United Arab Emirates, Saudi Arabia, Israel, South Africa, Nigeria, Kenya, Philippines, Malaysia, Indonesia, Thailand, Vietnam, Japan, South Korea, China, Hong Kong, Taiwan, Pakistan, Bangladesh, Germany, France, Spain, Italy, Netherlands, Belgium, Switzerland, Austria, Sweden, Norway, Denmark, Finland, Poland, Portugal, Turkey, Ukraine, Brazil, Mexico, Argentina, Colombia, Chile, Egypt

**Listed cities:**

- **United States:** New York, Los Angeles, San Francisco, San Jose, Seattle, Austin, Dallas, Houston, Chicago, Boston, Miami, Atlanta, Denver, Washington DC
- **United Kingdom:** London, Manchester, Birmingham, Edinburgh
- **Canada:** Toronto, Vancouver, Montreal
- **Australia:** Sydney, Melbourne, Brisbane
- **New Zealand:** Auckland
- **Ireland:** Dublin
- **India:** Bengaluru, Mumbai, New Delhi, Hyderabad, Chennai, Pune
- **Germany:** Berlin, Munich
- **France:** Paris
- **Netherlands:** Amsterdam
- **Spain:** Madrid, Barcelona
- **Sweden:** Stockholm
- **Israel:** Tel Aviv
- **United Arab Emirates:** Dubai
- **Japan:** Tokyo
- **South Korea:** Seoul
- **Brazil:** Sao Paulo
- **Mexico:** Mexico City

</details>

## Privacy and permissions

SSJ Serp Checker has no accounts, analytics or servers. Searches go from your browser to Google, exactly as if you typed them. Results stay in your browser's extension storage, and with Claude when Claude ran the check. Full details are in [PRIVACY.md](PRIVACY.md).

Chrome shows these permissions when you load the extension:

| Permission | Why it is needed |
|---|---|
| Read and change data on `www.google.com`, `google.com`, `consent.google.com` | Open searches, read the results page, and keep the search signed out |
| Read and change data on `127.0.0.1` | Talk to the Claude connector on your own computer |
| `cookies` | Work out which Google cookies a third-party frame would get, so the clean view leaves your sign-in out. They are never stored or sent anywhere except Google. |
| `declarativeNetRequest` | Apply those cookies to the extension's own search frame only |
| `webNavigation` | Find the Google frame inside the extension's search page |
| `webRequest` | Read where Google's hidden result links lead |
| `scripting` | Run the page reader in the extension's search tab |
| `storage` | Keep your checks and settings in your browser |
| `offscreen`, `alarms` | Keep the link to the connector alive in the background |
| `notifications` | Tell you when Google asks for a robot check |

## Robot checks

SSJ Serp Checker never tries to answer or get around Google's checks. If Google asks "are you a robot?", the search window comes to the front and you get a notification. Complete it yourself and the check carries on by itself. If nobody answers within 5 minutes, the check stops and keeps what it already read.

The extension waits 3 to 6 seconds between searches by default, which keeps these rare. You can change the pace in **Settings**.

## How it stays free

There are no paid parts. Searches run in your own Chrome, from your own connection, so there is no SERP API to pay for and no server to host. The trade-off is volume: it is built for research batches (up to 20 keywords per check), not for tracking thousands of keywords a day.

## Limits

- **Built for research batches.** Up to 20 keywords per check. For thousands of keywords a day, use a bulk SERP data service.
- **Your connection still counts a little.** The location code tells Google where to search from, and the report confirms it, but your real network can still nudge a few results.
- **English headings.** Section names like "People also ask" are read in English, so keep the language on English (the default) for full results.
- **Results move.** Google's ranking shifts between refreshes and data centres. Two checks a minute apart can differ by a place or two.
- **Google changes its pages.** The reader keys on page structure (headings, links and titles) rather than Google's scrambled class names, so it survives most changes. If a section comes back empty after a redesign, please [open an issue](https://github.com/SundarShyamJha/ssj-serp-checker/issues).
- **Chrome must be open** while the extension runs a check.

## FAQ

<details>
<summary><b>Is it really free?</b></summary>

Yes. It is MIT-licensed open source with no paid tier, no account and no API key. Everything runs in your browser and on your computer.
</details>

<details>
<summary><b>Do I need Claude to use it?</b></summary>

No. The Chrome extension works on its own. The Claude connector adds the option of asking Claude to run checks and build reports for you.
</details>

<details>
<summary><b>Do I need the extension to use the Claude connector?</b></summary>

No, but it helps. Without it, Claude runs each search in your browser itself, which is slower and uses your signed-in view. With it, checks run signed out in one step, with full links.
</details>

<details>
<summary><b>How is this different from a SERP simulator extension?</b></summary>

A simulator shows you Google's page for a location. SSJ Serp Checker reads the whole page and hands you the data: AI Overview sources, organic results, People also ask and the Videos, News and Forums tabs, in order, with copy buttons, CSV export and history. It also keeps your sign-in out of the search, confirms the location Google used, and lets Claude run checks for you.
</details>

<details>
<summary><b>Will Google block me?</b></summary>

Used at a human pace, robot checks are rare. When one appears, you answer it and the check continues. The extension never tries to get around it.
</details>

<details>
<summary><b>Does it work on mobile results?</b></summary>

Not yet. It reads Google's desktop results page.
</details>

<details>
<summary><b>Does it store my data anywhere?</b></summary>

Only in your own browser. See [PRIVACY.md](PRIVACY.md).
</details>

## Troubleshooting

| What you see | What to do |
|---|---|
| Popup says **Standalone** | Start Claude Desktop. The link comes up within a few seconds. |
| Claude says the extension isn't connected | Make sure Chrome is open with the extension switched on. Claude runs the check through the browser in the meantime. |
| A check says **Needs you** | Click **Show the search window** and answer Google's question. |
| A section says the tab wasn't read | Tick that tab (Videos, News or Forums) before running the check. |
| A row says "link hidden by Google" | Google hid that link and the lookup was off or failed. Turn on **Find hidden links** in Settings and run the check again, or use the **My Google** view. |
| Nothing happens after **Load unpacked** | Pick the folder that contains `manifest.json`, not the zip or its parent folder. |

## Disclaimer and trademarks

SSJ Serp Checker is an independent open-source project. It is not affiliated with, endorsed by or sponsored by Google LLC or Anthropic PBC. Google, Chrome and YouTube are trademarks of Google LLC. Claude is a trademark of Anthropic PBC.

Google's Terms of Service limit automated access to its services. SSJ Serp Checker runs searches in your own browser, one at a time, at a human pace, for personal research, and it never gets around Google's robot checks. You are responsible for how you use it. Please don't use it for bulk scraping.

The software is provided "as is", without warranty of any kind (see [LICENSE](LICENSE)). Rankings change constantly, and results are a snapshot of what Google showed at the time of the check.

## For developers

The whole project has no runtime dependencies.

```text
shared/      used by both parts: locations, search URLs, page reader, report
connector/   the Claude connector (MCP server over stdio, Node 18+)
extension/   the Chrome extension (Manifest V3)
scripts/     sync-shared.js copies shared/ into both parts; pack.js builds the downloads
test/e2e/    end-to-end tests: the real extension in Chrome for Testing against a pretend Google
docs/        README images and the HTML they are rendered from
```

```bash
npm run sync       # after editing anything in shared/
npm test           # connector, report, bridge and page reader tests
npm run test:e2e   # real extension + connector against a pretend Google (Playwright, Chrome for Testing, port 443)
npm run pack       # builds dist/ssj-serp-checker.mcpb and dist/ssj-serp-checker-extension.zip
```

The page reader tests use jsdom (`npm i -D jsdom`); they skip if it isn't installed. The end-to-end suite runs the actual extension against a local copy of Google's page structure. It checks the clean view's cookies, hidden-link lookups, the robot-check hand-off and the connector link, so changes can be tested without touching Google.

**Connector tools:** `run_serp_check`, `get_check_results`, `copy_links`, `extension_status`, `plan_serp_check`, `get_page_reader_script`, `build_serp_report`, `list_locations`, `build_search_url`.

## Contributing

Bug reports, Google layout changes and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; for security issues, see [SECURITY.md](SECURITY.md).

If SSJ Serp Checker saves you time, a star helps other marketers find it.

## License

[MIT](LICENSE). Made by [Sundar Shyam Jha](https://github.com/SundarShyamJha).

The extension bundles the Anton and Inter fonts, both under the SIL Open Font License (see `extension/fonts`).
