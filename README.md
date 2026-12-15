# Mailsieve

[![CI](https://github.com/t0mer/mailsieve/actions/workflows/ci.yml/badge.svg)](https://github.com/t0mer/mailsieve/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

Mailsieve checks whether an email address really exists. Every address passes through a series of filters: format, domain, MX records and mailbox. Only real mailboxes make it all the way through.

It runs as a single **Cloudflare Worker** that serves both the JSON API and a React dashboard. The Worker talks to [mailboxlayer](https://mailboxlayer.com/) on the server side, so the browser never contacts mailboxlayer directly.

The **Check** page is open to everyone. **Bulk**, **History**, **API** and **Settings** are behind a single admin login. API calls need an API token, which the admin generates in **Settings**. Checks made while signed in, and API calls made with a token, are saved to a server-side history in Cloudflare D1. Signed-out checks are never saved. A usage dashboard shows which token (integration) calls the API most, and how its calls go over time.

![Check view](assets/screenshots/check-light.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Requirements](#requirements)
- [Deploy](#deploy)
- [Configuration](#configuration)
- [API](#api)
- [Security](#security)
- [Limitations](#limitations)
- [Development](#development)
- [Releases](#releases)
- [License](#license)

## Features

- **Single check:**
  - a verdict (deliverable, undeliverable, risky or unknown) with the reason and a 0–100 score
  - the individual checks: format, MX, SMTP, catch-all, role, disposable and free provider
  - "did you mean" suggestions, plus the raw upstream response with a Copy JSON button
  - `+tag` addresses (`name+tag@example.com`) are checked as their base mailbox (`name@example.com`), and the result says so (Check view, Bulk results and exports)
- **Bulk check:**
  - paste addresses or drop a `.txt`/`.csv` file
  - pre-flight trimming, case-insensitive de-duplication and validation, up to 500 addresses per run
  - a paced sequential runner with pause, resume and cancel that waits out `429` responses automatically
  - CSV and JSON export
- **Admin login:** one username and password, set as Worker secrets. Signing in sets a signed, `HttpOnly` session cookie. Signed-out visitors can only use the Check page, and their checks aren't saved.
- **History:** stored on the server in Cloudflare D1, up to 1,000 entries (the oldest are dropped). It holds checks made while signed in (marked **Web**) and API checks made with a token (marked **API**). You can search it, filter it by verdict, re-check an entry, delete entries, clear it and export the list.
- **API tokens:** generate named tokens in **Settings**, each shown once and stored only as a SHA-256 hash. The list shows each token's first characters, when it was created and when it was last used, and any token can be revoked on its own.
- **API page:** renders the live OpenAPI document with copy-ready `curl` snippets for the current origin.
- **API usage:** a **Usage** tab on the API page shows every call made with an API token: totals, success rate, errors and cache hits; calls over time stacked by token; a ranking of tokens by calls; and a breakdown of outcomes (success or error code). Filter by range (24 hours, 7, 30 or 90 days, or custom dates), by token and by call type (checks, History calls or all). Filters are kept in the URL, so a view can be bookmarked. Revoked tokens stay listed under their name for their past calls.
- **Settings:** API tokens, theme, bulk pacing, a "bypass cache by default" option, sign out, and a reset for the preferences stored in this browser.
- **Server-side features:**
  - result caching through the Cache API
  - per-IP rate limiting
  - API tokens for programmatic access
  - an opt-in CORS allow-list
  - strict security headers
  - structured JSON logs with masked addresses
- **Interface:**
  - light, dark and system themes with no flash on load
  - a collapsible sidebar on desktop and a bottom nav on mobile, with no horizontal scrolling from 320 px up
  - keyboard and screen-reader friendly: WCAG 2.1 AA contrast in both themes, Lighthouse accessibility score of 100

## Screenshots

### Check

| Light                                               | Dark                                              |
| --------------------------------------------------- | ------------------------------------------------- |
| ![Check, light](assets/screenshots/check-light.png) | ![Check, dark](assets/screenshots/check-dark.png) |

### Sign in

| Light                                                 | Dark                                                |
| ----------------------------------------------------- | --------------------------------------------------- |
| ![Sign in, light](assets/screenshots/login-light.png) | ![Sign in, dark](assets/screenshots/login-dark.png) |

### Bulk

| Light                                             | Dark                                            |
| ------------------------------------------------- | ----------------------------------------------- |
| ![Bulk, light](assets/screenshots/bulk-light.png) | ![Bulk, dark](assets/screenshots/bulk-dark.png) |

### History

| Light                                                   | Dark                                                  |
| ------------------------------------------------------- | ----------------------------------------------------- |
| ![History, light](assets/screenshots/history-light.png) | ![History, dark](assets/screenshots/history-dark.png) |

### API

| Light                                           | Dark                                          |
| ----------------------------------------------- | --------------------------------------------- |
| ![API, light](assets/screenshots/api-light.png) | ![API, dark](assets/screenshots/api-dark.png) |

### API usage

| Light                                                   | Dark                                                  |
| ------------------------------------------------------- | ----------------------------------------------------- |
| ![API usage, light](assets/screenshots/usage-light.png) | ![API usage, dark](assets/screenshots/usage-dark.png) |

### Settings

| Light                                                     | Dark                                                    |
| --------------------------------------------------------- | ------------------------------------------------------- |
| ![Settings, light](assets/screenshots/settings-light.png) | ![Settings, dark](assets/screenshots/settings-dark.png) |

### Mobile

| Light                                                                                       | Dark                                                                                      |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| <img src="assets/screenshots/mobile-check-light.png" alt="Mobile check, light" width="300"> | <img src="assets/screenshots/mobile-check-dark.png" alt="Mobile check, dark" width="300"> |

## How it works

```mermaid
flowchart LR
  B["Browser<br/>(React SPA)"] -- "same-origin /api/*" --> W["Cloudflare Worker<br/>(Hono)"]
  W -- "everything else" --> A["Static assets<br/>(SPA fallback)"]
  W -- "cache hit?" --> C[("Cache API")]
  W -- "signed-in / token checks" --> D[("D1<br/>history")]
  W -- "1. GET homepage secret<br/>2. GET email_api_n.php" --> M["mailboxlayer.com"]
```

1. `run_worker_first` sends `/api/*` to the Worker. Every other path is served from the Vite build in `dist/client`, and unknown paths fall back to `index.html`, so deep links work.
2. For a check, the Worker:
   1. Strips any `+tag` from the local part (`name+tag@example.com` → `name@example.com`), because upstream can't check sub-addresses. A leading `+`, a base ending in `.` and quoted local parts are left as they are. The response keeps the address you sent in `email` and adds `checkedAs` with the base address.
   2. Reads mailboxlayer's homepage and extracts `scl_request_secret` with `HTMLRewriter`.
   3. Computes `md5(email + secret)`.
   4. Calls the check endpoint, with every parameter URL-encoded.

   The secret is global and rotates roughly every 40–60 s. Each isolate caches it for `SECRET_TTL_SECONDS`, and concurrent requests share one in-flight fetch. An `Unauthorized` reply refreshes the secret and retries once.

3. The upstream payload is turned into a verdict:

   | Order | Condition                                            | Verdict                     |
   | ----- | ---------------------------------------------------- | --------------------------- |
   | 1     | No MX records                                        | `undeliverable`             |
   | 2     | `sub_status` is `mailbox_not_found` / `smtp_blocked` | `undeliverable` / `unknown` |
   | 3     | Catch-all domain                                     | `risky`                     |
   | 4     | Disposable address                                   | `risky`                     |
   | 5     | SMTP check passed                                    | `deliverable`               |
   | 6     | Otherwise                                            | `undeliverable`             |

   Missing or ambiguous fields give `unknown`. Addresses that fail the format check never get a verdict: they come back as an `INVALID_EMAIL` (400) or `UNSUPPORTED_ADDRESS` (422) error.

4. Successful results are cached for `CACHE_TTL_SECONDS`, keyed by the SHA-256 of the lower-cased base address, so `name+a@…` and `name+b@…` share one entry. Errors are never cached.

5. If the caller is signed in (session cookie) or sent an API token, the result is saved to D1 before the response goes out. The response header `X-Mailsieve-Saved: true|false` says whether it was saved. A failed save is logged and never fails the check.

**Bulk checks run in the browser.** The browser calls `/api/check` once per address, one at a time, with a configurable delay (default 500 ms). There is deliberately no server-side bulk endpoint, which would run into Workers subrequest limits and hammer upstream.

## Requirements

- A Cloudflare account. The Workers free plan is enough.
- Node.js **22.22.2+, 24.15+ or 26+** (`.nvmrc` pins 24) and npm.

## Deploy

```bash
npm ci
npx wrangler login
npm run deploy
```

`npm run deploy` builds the SPA into `dist/client` and runs `wrangler deploy`. The D1 database for history (`mailsieve-history`) is created automatically on the first deploy, including deploys from the Cloudflare dashboard's Git integration. Its table is created on first use, so there is no migration step.

Then set the admin login. Use a long random value for `SESSION_SECRET` (for example `openssl rand -base64 32`):

```bash
npx wrangler secret put ADMIN_USERNAME
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET
```

Until all three are set, the Check page works but sign-in is disabled, so the other pages can't be opened.

To call the API, sign in, open **Settings → API tokens**, generate a token and send it as `Authorization: Bearer <token>`. Tokens can only be created while signed in, so API access needs the admin login to be set up. Earlier versions used an `API_TOKEN` secret; it is no longer read, so delete it if you set one.

You can also set the secrets under **Workers & Pages → mailsieve → Settings → Variables and Secrets** in the Cloudflare dashboard.

## Configuration

Variables live under `vars` in [`wrangler.jsonc`](wrangler.jsonc). Secrets are set with `wrangler secret put` (or in `.dev.vars` for local development) and never go in the config file.

| Name                  | Kind    | Default             | Description                                                                                                                                                                                                                                                                                                                  |
| --------------------- | ------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SECRET_TTL_SECONDS`  | var     | `30`                | How long each isolate reuses the mailboxlayer homepage secret.                                                                                                                                                                                                                                                               |
| `CACHE_TTL_SECONDS`   | var     | `86400`             | Result cache lifetime in seconds. `0` disables caching.                                                                                                                                                                                                                                                                      |
| `ALLOWED_ORIGINS`     | var     | `""`                | Comma-separated origins allowed to call the API cross-origin (CORS, including preflight). Empty means same-origin only.                                                                                                                                                                                                      |
| `LOG_LEVEL`           | var     | `info`              | `debug`, `info`, `warn` or `error`.                                                                                                                                                                                                                                                                                          |
| `ADMIN_USERNAME`      | secret  | unset               | Admin username. Sign-in is disabled until `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `SESSION_SECRET` are all set.                                                                                                                                                                                                               |
| `ADMIN_PASSWORD`      | secret  | unset               | Admin password. Changing it signs out every session.                                                                                                                                                                                                                                                                         |
| `SESSION_SECRET`      | secret  | unset               | Key that signs session cookies. Use a long random value. Changing it signs out every session.                                                                                                                                                                                                                                |
| `SESSION_TTL_SECONDS` | var     | `604800`            | How long a sign-in lasts (7 days).                                                                                                                                                                                                                                                                                           |
| `HISTORY_DB`          | binding | `mailsieve-history` | D1 database that stores history and the hashed API tokens. Created automatically on deploy.                                                                                                                                                                                                                                  |
| `LOGIN_LIMITER`       | binding | 5 requests / 60 s   | Per-IP limit on sign-in attempts.                                                                                                                                                                                                                                                                                            |
| `RATE_LIMITER`        | binding | 30 requests / 60 s  | Per-IP limit on `/api/check` (and, in separate buckets, on `/api/history`, `/api/tokens` and `/api/usage`), set under `ratelimits[0].simple` in `wrangler.jsonc`. `period` must be `10` or `60`. If you change it, also change `RATE_LIMIT_PERIOD_SECONDS` in `worker/lib/ratelimit.ts`, which sets the `Retry-After` value. |

Observability is enabled, so logs appear in the Cloudflare dashboard. Each log line is JSON with `level`, `msg` and `requestId`. Depending on the event, it may also include a masked address (`j***@example.com`), the upstream latency and the cache hit or miss.

## API

Open the dashboard's **API** page for the full reference with ready-to-run `curl` commands, or fetch the OpenAPI 3.1 document from `/api/openapi.json`.

| Method   | Path                                | Description                                                                                                                                                              |
| -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET`    | `/api/check?email=…[&fresh=1]`      | Check one address. Needs an API token. `fresh=1` skips the cache read; the fresh result is still written to the cache.                                                   |
| `POST`   | `/api/check`                        | Same as the GET version, with the body `{ "email": "…", "fresh": true }`.                                                                                                |
| `GET`    | `/api/health`                       | `{ "status": "ok", "version": "…", "upstream": "reachable" \| "unreachable" }`. The upstream probe result is cached for 60 s.                                            |
| `GET`    | `/api/openapi.json`                 | OpenAPI 3.1 document.                                                                                                                                                    |
| `GET`    | `/api/history`                      | Saved checks, newest first. Needs the session cookie or an API token.                                                                                                    |
| `DELETE` | `/api/history/{id}`                 | Delete one saved check. Needs the session cookie or an API token.                                                                                                        |
| `DELETE` | `/api/history`                      | Delete every saved check. Needs the session cookie or an API token.                                                                                                      |
| `GET`    | `/api/auth/session`                 | `{ "authenticated": …, "username": …, "loginEnabled": … }`. Used by the dashboard.                                                                                       |
| `POST`   | `/api/auth/login`                   | `{ "username": "…", "password": "…" }`. Sets the session cookie. Same-origin only.                                                                                       |
| `POST`   | `/api/auth/logout`                  | Clears the session cookie. Same-origin only.                                                                                                                             |
| `GET`    | `/api/usage?from=…&to=…[&tokens=…]` | API-token usage in a range of up to 90 days: hourly UTC buckets and outcome counts per token, plus every token to filter by. Session cookie only; used by the Usage tab. |
| `GET`    | `/api/tokens`                       | API tokens (name, first characters, dates). Session cookie only; used by Settings.                                                                                       |
| `POST`   | `/api/tokens`                       | `{ "name": "…" }`. Returns the new token once. Session cookie only, same-origin only.                                                                                    |
| `DELETE` | `/api/tokens/{id}`                  | Revokes a token. Session cookie only, same-origin only.                                                                                                                  |

```bash
curl "https://<your-worker>/api/check?email=someone@example.com" \
  -H "Authorization: Bearer $MAILSIEVE_TOKEN"   # required; the check is saved to history
```

```json
{
  "email": "someone@example.com",
  "verdict": "risky",
  "reason": "Catch-all domain — mailbox can't be confirmed",
  "score": 0.32,
  "didYouMean": null,
  "checks": {
    "formatValid": true,
    "mxFound": true,
    "smtpCheck": false,
    "catchAll": true,
    "role": false,
    "disposable": false,
    "free": false
  },
  "user": "someone",
  "domain": "example.com",
  "cached": false,
  "checkedAt": "2026-12-15T12:00:00.000Z",
  "raw": { "…": "untouched upstream payload" }
}
```

For a `+tag` address the response also has `"checkedAs": "name@example.com"`: the base address that was actually checked. The field is absent otherwise. CSV exports carry it in a `checked_as` column.

Errors always use one envelope: `{ "error": { "code": "…", "message": "…" } }`.

| Code                  | HTTP | When                                                                                     |
| --------------------- | ---- | ---------------------------------------------------------------------------------------- |
| `INVALID_EMAIL`       | 400  | Missing, longer than 254 characters, not a valid address, or a malformed POST body.      |
| `INVALID_REQUEST`     | 400  | A bad token name, the limit of 20 API tokens is reached, or a bad usage range.           |
| `UNAUTHORIZED`        | 401  | No API token, a wrong or revoked one, wrong sign-in details, or no session where needed. |
| `FORBIDDEN`           | 403  | A sign-in, sign-out, history or token change with the session cookie from another site.  |
| `NOT_FOUND`           | 404  | Unknown `/api/*` path.                                                                   |
| `UNSUPPORTED_ADDRESS` | 422  | Upstream echoed a different address or rejected one that passed local validation.        |
| `RATE_LIMITED`        | 429  | The per-IP limit was hit. Includes a `Retry-After` header.                               |
| `INTERNAL`            | 500  | Anything unexpected. Stack traces are never returned.                                    |
| `UPSTREAM_SECRET`     | 502  | The homepage secret couldn't be obtained.                                                |
| `UPSTREAM_ERROR`      | 502  | Upstream failed: unreachable, rate-limited, or still rejected after one secret refresh.  |
| `UPSTREAM_TIMEOUT`    | 504  | Upstream didn't answer within 15 s.                                                      |
| `LOGIN_DISABLED`      | 503  | Sign-in was tried but the three login secrets aren't all set.                            |

## Security

- **Upstream use:** mailboxlayer has **approved** Mailsieve's use of its homepage demo endpoint. Mailsieve uses no proxies and no user-agent rotation. It sends one fixed User-Agent and paces bulk runs the same way the original script did.
- **Sign-in and sessions:**
  - The username and password are compared in constant time, and sign-in is limited to 5 attempts per minute per IP.
  - The session cookie is `__Host-`, `Secure`, `HttpOnly` and `SameSite=Strict`, and is signed with HMAC-SHA256. Sign-in, sign-out and history changes made with the cookie must come from the same origin (CSRF protection).
  - Sessions are stateless. Signing out clears the cookie in that browser, but a copied cookie stays valid until it expires (`SESSION_TTL_SECONDS`). To end every session at once, change `SESSION_SECRET` or `ADMIN_PASSWORD`.
- **API tokens:**
  - Each token is 256 random bits (`ms_…`). It is shown once when generated and stored only as a SHA-256 hash, so a leaked database doesn't reveal working tokens. The list keeps the first 7 characters so you can tell tokens apart.
  - Only the signed-in admin can create or revoke tokens; a token can't manage tokens. Revoking takes effect on the next request.
  - Tokens are independent of the admin password: changing `ADMIN_PASSWORD` or `SESSION_SECRET` signs out every session but doesn't revoke tokens. Revoke them in Settings if you suspect a leak.
  - A token is admin-equivalent for history: whoever holds it can read, delete and clear all saved checks, including those made in the dashboard. Give each integration its own token and revoke any you no longer use.
- **Signed-out checks:** `/api/check` without a token or session is answered only when the browser marks the request as coming from Mailsieve's own page (`Sec-Fetch-Site: same-origin`), so the public Check page keeps working. Browsers set this header themselves and page scripts can't change it, but a non-browser client can fake it. It keeps casual API use off the token-less path and is not an authentication check; the per-IP rate limit still applies.
- **Privacy:** history stores the full addresses and the upstream response in D1. Clear it from the History page or with `DELETE /api/history`.
- **Usage records:** each call made with a valid API token (to `/api/check` or `/api/history`) adds one row with the token's id, the time, the endpoint, the outcome (`ok` or the error code) and, for checks, the verdict and whether the cache answered. No address is stored. Rows are deleted after 90 days. Calls with a wrong or revoked token, and calls the rate limit refused, are not recorded: there is no valid token to attribute them to. Only the signed-in admin can read usage.
- **Revoked tokens:** revoking marks a token as revoked instead of deleting it, so its name still labels its past calls. A revoked token stops working at once, no longer counts toward the limit of 20, and keeps only its SHA-256 hash.
- **Rate limiting:** the limit runs before the auth check, so token guessing is throttled too.
- **Security headers:** every response carries:
  - a strict Content Security Policy: scripts from `'self'` only, no inline scripts, `frame-ancestors 'none'`
  - `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` and `X-Frame-Options: DENY`

  Static assets get them from [`public/_headers`](public/_headers), API responses from the Worker. `style-src` allows `'unsafe-inline'` because the toast and dialog libraries inject `<style>` tags at runtime.

- **Logging:** addresses are masked at `info` level and above.
- **Exports:** CSV exports neutralise spreadsheet formula prefixes (`=`, `+`, `-`, `@`).
- **Exposure:** the Check page is public by design, limited only by the per-IP rate limit. If that's too open for your deployment, put the Worker behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/).

## Limitations

- **Catch-all detection is unreliable upstream:** mailboxlayer sometimes reports `catch_all: true` for non-existent Gmail mailboxes and for domains without MX records. Mailsieve gives priority to the more specific `sub_status` (`mailbox_not_found`, `smtp_blocked`) when it is present.
- **`+` addresses are checked as their base mailbox:** upstream can't verify sub-addresses, so Mailsieve strips the `+tag` first. The verdict tells you whether `name@example.com` exists. It can't tell you whether the provider accepts sub-addressing, or whether it filters a particular tag.
- **Upstream dependency:** results depend entirely on mailboxlayer's demo endpoint. If it changes or goes down, checks fail with `UPSTREAM_*` errors and the health dot turns amber ("Upstream unreachable").
- **Caching needs a custom domain:** the [Cache API](https://developers.cloudflare.com/workers/runtime-apis/cache/) doesn't persist on `*.workers.dev` subdomains, so result caching only takes effect on a custom domain or route.
- **Mailsieve does no SMTP probing of its own.** Outbound port 25 is blocked on Workers.
- **D1 writes on the free plan:** the free Workers plan allows 100,000 D1 rows written per day. A check made with an API token writes about four to five rows (the History entry, the usage row and their indexes), so one integration running at the full rate limit for most of a day can reach the cap. When it does, History saves and usage records fail until the next day; checks themselves keep working. The Workers Paid plan raises the limit to 50 million rows a month.

## Development

```bash
npm ci
npm run dev        # wrangler dev on :8787 + Vite dev server (proxies /api to the Worker)
```

Put local secrets in `.dev.vars`, which is gitignored: `ADMIN_USERNAME`, `ADMIN_PASSWORD` and `SESSION_SECRET` to sign in locally. `wrangler dev` uses a local D1 database; generate a local API token in Settings.

| Script              | What it does                                                                                                                                         |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`       | Runs `wrangler dev` (port 8787) and Vite together. Vite proxies `/api`.                                                                              |
| `npm run build`     | `tsc -b && vite build`, outputs to `dist/client`.                                                                                                    |
| `npm run preview`   | Builds, then serves the real Worker and assets with `wrangler dev`.                                                                                  |
| `npm test`          | Vitest. Worker tests run in the Workers runtime with outbound `fetch` mocked (mailboxlayer is never called). UI tests use jsdom and Testing Library. |
| `npm run lint`      | ESLint (typescript-eslint, react-hooks, jsx-a11y) and a Prettier check.                                                                              |
| `npm run typecheck` | `tsc -b --noEmit` across the app, Worker and shared projects.                                                                                        |
| `npm run deploy`    | Builds, then runs `wrangler deploy`.                                                                                                                 |

### Project layout

```
shared/types.ts            Types shared by the Worker and the UI (CheckResult, error codes, …)
worker/index.ts            Hono app: middleware, /api routes, static-asset fallback
worker/routes/             check, health, auth (login/logout/session), history, tokens, usage
worker/upstream/           mailboxlayer.ts (secret, md5, retry) behind a Provider interface
worker/lib/                verdict, cache, rate limit, auth, session, db (D1 schema), history, tokens, usage, validation, errors, logging, headers
worker/openapi.ts          OpenAPI 3.1 document
src/routes/                Check, Login, Bulk, History, Api, Settings views (non-landing views lazy-loaded)
src/components/            Layout shell, result card, sieve loader, bulk widgets, usage dashboard, shadcn/ui primitives
src/hooks/ src/lib/        Session, theme, history, API tokens, usage, bulk runner, health, API client, parsing, export
public/                    _headers, theme-init.js (pre-paint theme), favicon
test/worker/ test/ui/      Vitest suites and sanitized upstream fixtures
```

### Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm run typecheck && npm run lint && npm test`. CI runs the same checks, plus a build, `wrangler deploy --dry-run`, `npm audit` and a Trivy scan.

## Releases

Versions follow `YYYY.M.PATCH`, with no leading zero on the month (for example `2026.12.0`). `/api/health` reports the version from `package.json`. Pushing a tag `v<version>` that matches `package.json` runs the [release workflow](.github/workflows/release.yml), which:

1. runs CI;
2. deploys with `cloudflare/wrangler-action`;
3. creates a GitHub Release.

The workflow needs two repository secrets: `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

## License

[Apache License 2.0](LICENSE)
