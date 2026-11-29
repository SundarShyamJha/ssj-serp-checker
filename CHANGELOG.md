# Changelog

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
