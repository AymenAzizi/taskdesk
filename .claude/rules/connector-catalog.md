---
paths:
  - "web/connectorCatalog.ts"
  - "web/ConnectorCatalog.tsx"
  - "kit/lib/catalog.mjs"
  - "web/public/connectors/**"
  - "web/public/channels/SOURCES.md"
  - "web/public/connectors/SOURCES.md"
---

Connector catalog: `web/connectorCatalog.ts` (the common services, each with how it signs in: browser login, API key or Google/Microsoft account, and the `taskdesk add` id or the vendor's MCP address) and `web/ConnectorCatalog.tsx` (one Connect button each on the Connectors page and on Connectors per folder); `kit/lib/catalog.mjs` is where the kit finds connectors (our tested recipes, Anthropic's connector directory, the official MCP Registry). Icons in `web/public/connectors/` (sources in `SOURCES.md`).

A `how: "login"` entry must let Taskdesk register itself (dynamic client registration) for every return address it uses: the kit's `http://localhost:53682/callback`, the desktop app's `http://127.0.0.1:<port>/oauth/cb` and a server's `https://<name>/oauth/cb/…`. Check a new one by hand: its `/.well-known/oauth-protected-resource` names the authorization server, whose `/.well-known/oauth-authorization-server` gives `registration_endpoint`; POST there the body `startLogin` in `kit/lib/gateway.mjs` sends, once per kind of address. Checked 2026-12 (#1320): Dropbox (only pre-registered partners, localhost aside) and Figma (refuses all) are out; Vercel, Intercom and Square take only loopback addresses, so on a server with a public name the in-page Connect fails and the agent task (`connectPrompt`, shared) falls back to the kit's localhost sign-in in the server browser.
