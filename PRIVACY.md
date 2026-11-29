# Privacy

SSJ Serp Checker collects nothing. It has no accounts, no analytics, no tracking and no servers of its own.

## What the extension does with data

| Data | Where it goes | Where it is kept |
|---|---|---|
| Your keywords and chosen location | Sent to Google as normal searches, from your own browser | Your browser's extension storage, in your check history |
| Google's results pages | Opened in a normal tab of your Chrome, with your own Google session, and read there | Only the ranked results are kept, in your check history (latest 30 checks) |
| Your Google cookies and sign-in | Not read, copied or changed by the extension. Chrome sends them to Google with the search, as with any search you make | Untouched in your browser |
| Site icons in the side panel | Shown with Google's public favicon service (`www.google.com/s2/favicons`), which receives the domain of each result | Not kept |
| Settings | Nowhere | Your browser's extension storage |

You can delete any check from the full view's menu, and removing the extension deletes everything it stored.

## What the connector does with data

The connector runs inside Claude Desktop (or your MCP client) on your computer.

- It never contacts Google. Searches always run in your browser.
- It talks to the extension over `127.0.0.1` on your own computer. It accepts requests only from browser extensions, never from web pages.
- It keeps the latest checks in memory while it runs, so Claude can copy their links. Nothing is written to disk.
- When Claude runs a check, the report goes to Claude as part of your conversation, like any other tool result.

## Third parties

- **Google** receives your searches, as with any search you make in Chrome.
- **Anthropic** (Claude) receives the reports for checks you ask Claude to run.
- No one else receives anything.

Questions: [open an issue](https://github.com/SundarShyamJha/ssj-serp-checker/issues).
