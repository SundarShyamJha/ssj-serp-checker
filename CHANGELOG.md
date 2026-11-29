# Changelog

## 1.4.0 (30 November 2026)

**New**

- Transcripts button in the Videos section (side panel and full report). One click sends every ranking YouTube video for that keyword to the free [SSJ YouTube Transcript](https://github.com/SundarShyamJha/ssj-youtube-transcript) extension, which reads each video's full transcript as a batch. If that extension is not installed, the button opens its page instead. Nothing else changes.
- The connector tells Claude it can pass the ranking video links to SSJ YouTube Transcript's `get_transcripts` tool, so "check what ranks, then read the videos" works in one request.

## 1.3.1 (29 November 2026)

**Fixed**

- Claude's checks could still come back empty when an older copy of the extension (1.2.x) was installed next to the new one. Both copies linked to the connector, and the old one could pick up the check. The connector now sends checks only to the newest copy, never to a copy older than 1.3.0, and `extension_status` says when more than one copy is running so you can remove the old one.
- A check from Claude now always ends with results. Any page the extension could not read (or every page, if only an out-of-date copy is linked) comes back with browser steps for just those pages, and Claude is told to read them straight away instead of stopping.

## 1.3.0 (29 November 2026)

**Fixed**

- Most links came back as "link hidden by Google". The extension read Google signed out in a hidden frame, where Google sends every result through its own redirect, and that redirect stops on a "Verifying your request" page, so the lookup could never finish. Searches now run in your own Chrome session with personal results off, where Google links every result straight to its page: AI Overview sources, organic results, videos, news and forums all come back with their real links.
- Checks Claude started could come back empty ("No results could be read"). The hidden frame in a minimised window sometimes never handed the page to the reader. Searches now run in a normal tab, and the reader waits until the tab shows that exact search before it reads.
- Google's new tab codes (`udm=vids`, `udm=forums`, `udm=web`) are recognised.

**New**

- Side panel. Click the extension's icon and it opens beside the page. Run a check there and Google opens in the tab next to it; the panel lists every section the way Google shows it (site, address, title), with a copy button on every link, Copy per section, Copy all links, a Google button per section to show that tab of the search, and Expand for the full report page.
- One window. Checks you start open Google in a tab of your window (reused for the next check). Checks Claude starts run in a background tab that closes when done. No extra windows.
- Signed out of Google, video links are filled in from the YouTube ids on the page, and AI Overview sources from the links Google embeds in it. Anything still hidden is flagged with a note to sign in.
- Faster: 2 to 4 seconds between pages by default, and the reader starts as soon as the results are on the page.

**Changed**

- The Clean (embedded, signed-out) view is gone, with the `cookies`, `declarativeNetRequest`, `webNavigation` and `webRequest` permissions it needed. New permission: `sidePanel`.
- Closing the Google tab during a check stops it cleanly and keeps the pages already read.

## 1.2.1 (29 November 2026)

**Fixed**

- AI Overview sources were missing in the clean view. Signed out, Google hides them behind its own redirect with no domain shown; they are now kept with their names and looked up like every other link.
- An AI Overview source could be labelled with the domain of a nearby organic result. AI Overview sources now never borrow a domain.
- Rows Google hid with no domain read "Link hidden by Google" instead of an empty cell, and empty rows are left out of copied link lists.

## 1.2.0 (29 November 2026)

**Fixed**

- Clean view no longer triggers Google's robot check on every search. Google now loads inside the extension's own page in an embedded frame, the way SERP simulators show it, with the cookies a third-party frame gets: no sign-in, but a normal browser.
- A robot-check page could be read as results, which showed a scrambled keyword. The keyword, tab and page now always come from the check itself.
- Empty "Not recorded" and "Read:" labels are hidden; pages blocked by a robot check are named on the results screen.

**Changed**

- New `webNavigation` permission, used to find the Google frame in the extension's search page.

## 1.1.0 (29 November 2026)

First public release.

**Chrome extension**

- Runs checks in its own minimised window, one search at a time, at a human pace
- Clean view: the search tab sends Google no sign-in or history cookies and keeps only the consent choice and robot-check pass
- Looks up Google's hidden result links without opening the pages
- Reads AI Overview sources, organic results, People also ask, and the Videos, News and Forums tabs
- Full view with history, a copy button on every link, Copy links per section, Copy all links, CSV export and a Markdown report
- Brings the window forward when Google asks for a robot check, then carries on once you answer it
- 48 countries and any city

**Claude connector**

- `run_serp_check` hands checks to the extension when it is linked and falls back to Claude's browser tools when it isn't
- `get_check_results` for long checks, `copy_links` to put links on the clipboard, `extension_status`
- Reports include copy-ready link lists for every section
- Local bridge to the extension on `127.0.0.1`, open to browser extensions only
