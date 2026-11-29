# Contributing to SSJ Serp Checker

Thanks for helping. Bug reports, fixes for Google layout changes and new features are all welcome.

## Reporting a problem

- **Google changed its page and a section comes back empty:** open a [Google layout change](https://github.com/SundarShyamJha/ssj-serp-checker/issues/new?template=google_layout_change.yml) issue with the keyword, country and which section broke.
- **Anything else broken:** open a [bug report](https://github.com/SundarShyamJha/ssj-serp-checker/issues/new?template=bug_report.yml).
- **An idea:** open a [feature request](https://github.com/SundarShyamJha/ssj-serp-checker/issues/new?template=feature_request.yml).

## Making a change

1. Fork the repo and create a branch.
2. Edit code in `shared/` when the change affects both parts (locations, search URLs, the page reader, the report). Then run `npm run sync` to copy it into `connector/` and `extension/`.
3. Run the tests: `npm test`. If you changed the extension or the page reader, also run `npm run test:e2e` (needs Playwright and Chrome for Testing).
4. Open a pull request that says what changed and how you tested it.

## Releasing

Bump the version in `connector/manifest.json`, `extension/manifest.json`, `package.json` and `CHANGELOG.md`, update `.github/release-notes.md`, and push to `main`. The Release workflow sees the new version, tests, builds both downloads and publishes the release.

## Ground rules

- **No runtime dependencies.** Both parts are plain JavaScript with no libraries, so they are easy to audit and nothing breaks when a package changes.
- **Never get around Google's robot checks.** The user answers them. Pull requests that try to solve, skip or hide them won't be merged.
- **Keep it human-paced.** No parallel searching, no lowering the default pause between searches.
- **Respect privacy.** No analytics, no outside servers, no new data leaving the user's computer.
- **Page reader changes** should key on page structure (headings, links, titles, data attributes), not Google's scrambled class names.

## Code of conduct

Be kind and constructive. Harassment or abuse of any kind isn't tolerated; see [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
