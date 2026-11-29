**SSJ Serp Checker 1.3.1** makes Claude's checks always finish: the connector sends checks only to the newest copy of the extension, and hands any page the extension could not read to Claude's browser. It builds on 1.3.0, which gets every link. Searches now run in your own Chrome session with personal results off, so Google links every result straight to its page, and the extension works from a new side panel right beside the Google tab. See the [changelog](https://github.com/SundarShyamJha/ssj-serp-checker/blob/main/CHANGELOG.md).

SSJ Serp Checker is a free, open-source Google rank checker for any country or city.

## Downloads

| File | What it is | How to install |
|---|---|---|
| `ssj-serp-checker-extension.zip` | The Chrome extension | Unzip, open `chrome://extensions`, switch on Developer mode, click **Load unpacked**, pick the folder. Updating: replace the folder's contents and click the reload arrow on the extension's card |
| `ssj-serp-checker.mcpb` | The Claude Desktop connector | Double-click it, then click **Install** in Claude Desktop |

Install either one, or both: together, Claude runs checks through the extension in one step.

## What it does

- Every section of Google's results page, in ranking order: AI Overview sources, organic results, People also ask, Videos, News and Forums
- Every link: signed in to Google in Chrome, every result comes with its real link
- A side panel beside the real Google results page, with a copy button on every link, Copy per section and Copy all links
- 48 countries and any city, set with Google's own location code and confirmed from Google's footer
- CSV export and a Markdown report on the full report page
- Robot checks are handed to you, never bypassed

See the [README](https://github.com/SundarShyamJha/ssj-serp-checker#readme) for the full guide.
