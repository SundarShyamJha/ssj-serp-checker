# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's [private vulnerability reporting](https://github.com/SundarShyamJha/ssj-serp-checker/security/advisories/new), not in a public issue. You'll get a reply within a few days.

## What is in scope

- The local bridge between the connector and the extension (`127.0.0.1`, ports 47615 to 47619)
- How the extension opens and reads Google tabs in your browser
- Anything that could let a web page, another extension or another program misuse either part

## How the local bridge is protected

- It listens on `127.0.0.1` only, never on the network.
- It accepts requests only from browser extensions; requests from web pages are refused.
- It checks the `Host` header, which blocks DNS rebinding.
- Every request must carry an `X-SSJ` header, which forces the browser's permission check for anything web-based.
- The extension only runs Google search URLs it receives from the connector.
