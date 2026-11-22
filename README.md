# n8n-nodes-zanoo

n8n community nodes for [Zanoo](https://zanoo.in): WhatsApp, Instagram, Web Chat and Telegram messaging, contacts and leads, on the Zanoo Developer API (`https://api.zanoo.in/v1`).

Built like n8n's official starter (`@n8n/node-cli`: `n8n-node build` / `n8n-node lint`, strict mode, no runtime dependencies — only `n8n-workflow` and Node's `crypto`), so it can be submitted for n8n Cloud verification.

## Nodes

**Zanoo** (action node, usable as an AI tool)

| Resource | Operations |
|---|---|
| Message | **Send Template** (approved WhatsApp template; template and placeholder dropdowns; header file; link-button endings) · **Send** (text, quick-reply buttons, image/video/audio/document) |
| Flow | **Start** a published flow for a number, Instagram ID or conversation, with variables |
| Contact | **Create or Update** (by phone) · **Get** · **Get Many** (exact phone `?phone=+91…`, search, tag from `GET /v1/tags`) |
| Lead | **Create** (name optional: Zanoo names it after the phone, else the email) · **Get** · **Get Many** (exact phone, search, stage, tag) · **Move Stage** (stages from `GET /v1/lead-stages`, optional expected version) · **Assign** (team from `GET /v1/team-members`, empty = unassign) |

Flow lists ask for published flows only (`?status=published`). Sends take an optional **Unique Key**, sent as `Idempotency-Key` (`n8n:<workflow id>:<action>:<key>`), so a re-run never messages a customer twice.

**Zanoo Trigger** — Message Received, Button Reply, Message Status Changed, Message Failed, Lead Created, Lead Stage Changed, Lead Won, with channel / number / reply / status / stage options.

- Activating the workflow creates a webhook endpoint in Zanoo (`POST /v1/webhook-endpoints`, one event type, the node's production or test URL, `source: "n8n"`) with the endpoint `filters` Zanoo applies itself (button replies → `message_types`, a status or "failed" → `message_statuses`, a stage or "won" → `lead_stages`); deactivating deletes it. `checkExists` re-creates it when it was deleted in Zanoo's dashboard or when the node's event or filters changed. Only a button's exact title is checked in the node.
- `source: "n8n"` endpoints don't count toward the plan's endpoint limit; a workspace may have 50 app endpoints.
- **Never roll the secret of an n8n endpoint** in Settings → Developers: the node keeps the secret from activation. Deactivate and activate the workflow instead (a new endpoint, a new secret).
- The endpoint's signing secret is kept in the node's static data and **every delivery's `Zanoo-Signature` is verified** (HMAC-SHA256 over the raw body, 5-minute window, either of two secrets during a rotation). A bad signature gets 401 and doesn't run the workflow.
- Zanoo refuses webhook URLs on private addresses: a self-hosted n8n must be reachable on a public https URL (set `WEBHOOK_URL`, or use a tunnel while developing).

## Credentials

**Zanoo API**: the API key (`zk_live_…`) from Zanoo → Settings → Developers → API keys (preset "Full access", or the scopes the nodes use: messages:send, messages:read, templates:read, contacts:read, contacts:write, leads:read, leads:write, flows:run, conversations:read, webhooks:manage). Tested with `GET /v1/me`. **API Base URL** stays `https://api.zanoo.in` except for a test environment.

## Develop

```bash
cd n8n
npm install
npm run build   # n8n-node build (tsc + icons/codex files)
npm run lint    # n8n-node lint (n8n's community-node rules)
npm test        # build, then node:test on dist/ with fake n8n contexts (11 tests)
npm run dev     # n8n-node dev: runs a local n8n with these nodes linked
```

## Publish (to-dos for the Zanoo team)

1. Replace `icons/zanoo.svg` / `zanoo.dark.svg` with the real logo (square SVG, light and dark).
2. Set `author`, `repository` and `homepage` in `package.json` to the real ones, and put this folder in a **public GitHub repo** (n8n's verification requires it), with this README.
3. `npm login` with the Zanoo npm account, then `npm run release` (n8n-node release: lint, build, version bump, `npm publish` with provenance from GitHub Actions is recommended).
4. Self-hosted users can then install it from **Settings → Community Nodes → Install → `n8n-nodes-zanoo`**.
5. For n8n Cloud, submit it in the **n8n Creator Portal** for verification (they check: lint clean in strict mode, no runtime dependencies, docs, a test account). Give the reviewers a Zanoo test workspace and key.
6. Optional: publish workflow templates on n8n.io (e.g. "Typeform → Zanoo Create Lead + Send Template", "Zanoo Lead Stage Changed → Google Sheets").
