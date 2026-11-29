# Changelog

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
