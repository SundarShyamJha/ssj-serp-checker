**SSJ Serp Checker 1.2.1** reads the AI Overview sources in the clean view (Google hides them behind its own redirect when signed out) and builds on 1.2.0, which loads Google embedded and signed out, the way SERP simulators show it, so checks no longer hit a robot check on every search. See the [changelog](https://github.com/SundarShyamJha/ssj-serp-checker/blob/main/CHANGELOG.md).

SSJ Serp Checker is a free, open-source Google rank checker for any country or city.

## Downloads

| File | What it is | How to install |
|---|---|---|
| `ssj-serp-checker-extension.zip` | The Chrome extension | Unzip, open `chrome://extensions`, switch on Developer mode, click **Load unpacked**, pick the folder |
| `ssj-serp-checker.mcpb` | The Claude Desktop connector | Double-click it, then click **Install** in Claude Desktop |

Install either one, or both: together, Claude runs checks through the extension in one step.

## What it does

- Every section of Google's results page, in ranking order: AI Overview sources, organic results, People also ask, Videos, News and Forums
- Signed-out "clean view": the extension's search tab sends Google none of your sign-in or history cookies
- 48 countries and any city, set with Google's own location code and confirmed from Google's footer
- Hidden result links looked up, a copy button on every link, Copy links per section, CSV export and a Markdown report
- Robot checks are handed to you, never bypassed

See the [README](https://github.com/SundarShyamJha/ssj-serp-checker#readme) for the full guide.
