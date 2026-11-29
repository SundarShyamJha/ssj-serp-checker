# Privacy

SSJ Serp Checker collects nothing. It has no accounts, no analytics, no tracking and no servers of its own.

## What the extension does with data

| Data | Where it goes | Where it is kept |
|---|---|---|
| Your keywords and chosen location | Sent to Google as normal searches, from your own browser | Your browser's extension storage, in your check history |
| Google's results pages | Read inside the extension's own search tab | Only the ranked results are kept, in your check history (latest 30 checks) |
| Google cookies | Read to work out which ones a third-party frame would get (those marked for third-party use, plus your consent choice, Google's anti-abuse session and any robot-check pass). Only those go to Google from the clean view's frame. | Never stored by the extension, and never sent anywhere except to Google |
| Your Google sign-in cookies | Left out of the clean view's frame, so Google shows the signed-out page | Untouched in your browser; Google can't write over them from the frame |
| Google's hidden result links | Followed only as far as Google's own redirect, to read where they lead; the destination page is not opened | Only the destination address is kept |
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
