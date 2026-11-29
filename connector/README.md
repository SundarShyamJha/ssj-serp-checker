# SSJ Serp Checker connector

The Claude Desktop connector (MCP server) for SSJ Serp Checker. No dependencies.

It runs checks through the SSJ Serp Checker Chrome extension when that is linked, and through Claude's own browser tools when it isn't. See the main [README](../README.md) for install steps and how it works.

Tools: `run_serp_check`, `get_check_results`, `copy_links`, `extension_status`, `plan_serp_check`, `get_page_reader_script`, `build_serp_report`, `list_locations`, `build_search_url`.

```bash
node test/offline.test.js   # protocol, report and bridge tests
```
