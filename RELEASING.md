# Releasing @zanoo/n8n-nodes-zanoo

Notes for the Zanoo team. Users don't need this file.

## Develop

```bash
npm ci
npm run build   # n8n-node build (tsc, plus icons and codex files)
npm run lint    # n8n-node lint (n8n's community-node rules, strict mode)
npm test        # build, then node:test on dist/ with fake n8n contexts
npm run dev     # a local n8n with these nodes linked
```

Rules n8n checks for verification. Keep to them:

- no runtime dependencies (only `n8n-workflow` as a peer, and Node's `crypto`)
- no environment variables and no file access
- English only
- lint clean

## How it talks to Zanoo

- Every call goes to the Developer API (`/v1`) with the key as a bearer token. The credential test is `GET /v1/me`.
- Lists in the editor come from:
  - `GET /v1/tags`
  - `GET /v1/lead-stages`
  - `GET /v1/team-members`
  - flows with `?status=published`
- Sends and flow starts take an optional Unique Key. It is sent as `Idempotency-Key: n8n:<workflow id>:<action>:<key>`.

### The trigger

**On activate**

- It creates a webhook endpoint: `POST /v1/webhook-endpoints`.
  - one event type
  - the node's production or test URL
  - `source: "n8n"`
  - the endpoint `filters` Zanoo applies itself: button replies → `message_types`; a status or "failed" → `message_statuses`; a stage or "won" → `lead_stages`
- The node checks only a button's exact title itself.

**On deactivate:** it deletes the endpoint.

**`checkExists`:** it re-creates the endpoint when it was deleted in Zanoo, or when the node's event or filters changed.

**Limits:** `source: "n8n"` endpoints don't count toward the plan's endpoint limit. A workspace can have up to 50 of them.

**Signing**

- The signing secret is kept in the node's static data.
- Every delivery's `Zanoo-Signature` is verified:
  - HMAC-SHA256 over the raw body
  - a 5-minute window
  - either of two secrets during a rotation
- A bad signature gets a 401.

## Publish a version

n8n requires community nodes to be published from GitHub Actions with npm provenance. Never publish from your own machine; `npm publish` there is blocked on purpose.

1. Bump `version` in `package.json` and commit it on `main`.
2. Push a tag with the same version, with or without a `v`. For example:
   ```bash
   git tag 0.1.1 && git push origin 0.1.1
   ```
3. `.github/workflows/publish.yml` checks that the tag matches, then lints, builds, tests and publishes with provenance.

## npm sign-in for the workflow

**First publish only** (the package doesn't exist on npm yet). It is published in the `zanoo` npm organisation, so the token must be able to publish to the `@zanoo` scope:

1. On npmjs.com, create a granular access token with read and write on packages.
2. In the GitHub repo, save it as the Actions secret `NPM_TOKEN`.
3. Push the first tag.

**After the first publish:**

1. On npmjs.com, open the package → **Settings** → **Trusted Publisher** → **GitHub Actions**.
2. Enter:
   - owner `Codexlab-Enterprise`
   - repository `n8n-nodes-zanoo`
   - workflow `publish.yml`
   - no environment
3. Delete the `NPM_TOKEN` secret and the token on npm.
4. Optional: in the package's publishing access settings, require trusted publishing and turn tokens off.

## After publishing

- Self-hosted users can install it from **Settings → Community Nodes → Install → `@zanoo/n8n-nodes-zanoo`**.
- Check the package with n8n's scanner:
  ```bash
  npx @n8n/scan-community-package @zanoo/n8n-nodes-zanoo
  ```
- To have it verified, so it can be used on n8n Cloud and found in the node panel, submit it in the n8n Creator Portal: https://creators.n8n.io/nodes.
  - Give the reviewers a Zanoo test workspace with the Developer API turned on, plus an API key for it.
  - Use only demo data.
  - Review can take a few weeks.
- Optional: publish workflow templates on n8n.io. For example, "Form → Zanoo Create Lead + Send Template" or "Zanoo Lead Won → Google Sheets".
