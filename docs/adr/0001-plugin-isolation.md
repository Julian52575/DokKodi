# ADR 0001: how plugins are isolated

- Status: accepted (decision log of the project: one file per decision in `docs/adr/`)
- Context: the brief asks for a plugin system designed by the group, where a faulty or malicious
  plugin can neither crash the product nor leave its permissions, and where a plugin that crashes,
  freezes or uses too many resources is stopped and the user is told.

## Options

| Option | For | Against |
| ------ | --- | ------- |
| A. Run plugins in the main webview (iframe or direct) | simplest | no isolation: a plugin can read the UI and the IPC |
| B. One Web Worker per plugin + a permission broker | no DOM, no Tauri IPC, killable (`terminate`), same language as the UI | memory cannot be capped; relies on the webview for the network barrier |
| C. A JS engine embedded in Rust (QuickJS) | hard memory and CPU limits, no webview involved | a lot more work: a bridge for every API, a second runtime to test and package |
| D. One OS process per plugin | strongest | heavy, hard to package on two OSes |

## Decision

Option B, plus defence in depth so that the network does not depend on the webview alone:

- the webview has no HTTP permission; plugins reach the network only through the Rust command
  `plugin_fetch`, which checks its own copy of the consent (see `docs/plugins/README.md`);
- a CSP forbids external connections and string evaluation, with a test on the configuration;
- the UI of a plugin is data (a validated component tree), never HTML.

## Evidence

An attack suite run in a real Chromium (`docs/plugins/sandbox-probe/`) showed that the first
sandbox leaked `fetch` through the prototype chain and `import()` when there was no CSP, and nothing
with the CSP. Both holes were closed independently of the CSP (prototype cleanup, refusal of
`import()` at start-up) and the CSP is now guarded by a test.

## Consequences

- A plugin that freezes or floods is stopped (heartbeat counting missed pings, not clock time).
- Memory and "busy but yielding" CPU are **not** limited. If this matters for the product, move to
  option C: the broker, the manifest and the Rust commands stay, only `Plugin.ts` changes.
- The attack suite ran in Chromium and in WebKitGTK 2.52.6 with the same result (the CSP applies to blob
  Workers in both). macOS (WKWebView) was not tested. The Rust network door and the syntax check do
  not depend on the webview's CSP handling.
