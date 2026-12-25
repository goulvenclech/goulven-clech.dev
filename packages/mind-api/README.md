# Mind API

The Cloudflare Worker behind [Mind](../mind), the flashcard app at `mind.goulven-clech.dev`. It serves the built site and runs three API routes in front of a Turso database: it holds the two secrets a static site cannot, the shared password and the database token.

## How it works

- [cloudflare.config.ts](./cloudflare.config.ts) serves `packages/mind/dist` as [static assets](https://developers.cloudflare.com/workers/static-assets/). Only an address under `/api/` runs the Worker. Cloudflare answers every other one itself, with a file or with the site's 404 page.
- The routes come from [sync-api](../sync-api), which [Body](../body) serves too. [src/backend.ts](./src/backend.ts) sets what is Mind's own.
- `POST /api/auth` trades the shared catalogue password for a token ([auth.ts](../sync-api/src/auth.ts)). The token is an HMAC of the password, so nothing is stored, and rotating `MIND_SYNC_SECRET` or `CATALOGUE_PASSWORD` revokes every token.
- `GET /api/log?since=<cursor>` returns up to 500 entries after the cursor, and `POST /api/log` appends up to 500. Both need the token, unlike Body, whose log is public.
- Entries are opaque JSON in an append-only `mind_log` table, which the first request creates ([log.ts](../sync-api/src/log.ts)). The Worker checks ids and sizes, and the client's Zod schemas do the rest. A replayed push inserts nothing.
- The site and its API share one origin. The Worker sends no CORS header, so a page of another site cannot read its answers.
- Password attempts are limited to 10 per minute and per IP (per /64 in IPv6) by the [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). The count is approximate, and each Cloudflare location keeps its own.

## Cost

The Workers Free plan gives 100,000 requests a day and 10 ms of CPU per request. Only the API counts against it: a push or a pull costs one request and one round trip to Turso. A day of 100 reviews, each pushed and pulled on its own, takes 200 requests, or 0.2% of the daily allowance. Nothing runs between requests.

[Static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) are free and unlimited. A deployment holds up to 20,000 files on this plan, and Mind has about 3,000.

The first deployment showed that the rate limiting binding works on the Free plan, which Cloudflare's documentation does not say.

## Local development

`pnpm db` needs Docker. It runs libSQL's own server on port 8089 and keeps its data in a Docker volume named `mind-libsql`, since Docker cannot always mount a folder of the repository (`docker volume rm mind-libsql` empties it).

```sh
pnpm install                      # from the repository root
cp .dev.vars.example .dev.vars    # from packages/mind-api, throwaway values
pnpm db                           # pnpm db:stop to stop it
pnpm dev                          # builds Mind, then http://localhost:8787
pnpm typecheck
pnpm test                         # vitest, in-memory database
pnpm test:e2e                     # cf dev + Docker, on ports 8788 and 8090
```

`pnpm dev` serves the site as production does, from the build it has just made. To work on Mind itself, run its own `pnpm dev` too, which passes `/api` on to this one.

`cf` sends usage data unless the machine opts out once, with `pnpm cf cli telemetry disable`.

## Deployment

A push to `main` deploys Mind. The `deploy` job of [ci.yml](../../.github/workflows/ci.yml) runs once the checks and the tests have passed, with the [`cf` CLI](https://developers.cloudflare.com/cf/). Each deployment shows on [the repository's deployments page](https://github.com/goulvenclech/goulven-clech.dev/deployments), and the version at Cloudflare carries the title and the hash of its commit.

A deploy keeps the Worker's four secrets. It fails and leaves the site as it is if one of them is missing, or if settings changed in the dashboard differ from [cloudflare.config.ts](./cloudflare.config.ts). In the second case, `pnpm release` from a terminal shows the difference and asks before it overwrites it.

To go back, open the Worker at Cloudflare, then **Deployments**, and choose **Rollback** on an earlier version. The next push to `main` deploys again, so revert the faulty commit before it. A version also carries the secrets of its time, so Cloudflare asks for a confirmation when one has changed since.

### Setting up the Worker

From `packages/mind-api`, with the [Turso CLI](https://docs.turso.tech/cli/installation) installed:

1. Create a database for Mind alone, then note its URL and a token:

   ```sh
   turso db create mind
   turso db show mind --url
   turso db tokens create mind
   ```

2. Write `CATALOGUE_PASSWORD`, `MIND_SYNC_SECRET`, `TURSO_URL`, and `TURSO_TOKEN` in a JSON file outside the repository (in a `.env` file, `cf` would expand a `$` in the password). `CATALOGUE_PASSWORD` is the value the main site already uses, and `MIND_SYNC_SECRET` is random (`openssl rand -hex 32`).

3. Build Mind and deploy it with its secrets, then delete the file:

   ```sh
   pnpm cf auth login
   pnpm release --secrets-file <file>.json
   ```

`pnpm release` also deploys by hand if GitHub is down. A new `CATALOGUE_PASSWORD` on the main site has to be set here too, with `pnpm cf workers secrets update CATALOGUE_PASSWORD --worker mind`.

### Setting up the pipeline

The `deploy` job is skipped until the repository variable `CLOUDFLARE_ACCOUNT_ID` exists, so create it last. From `packages/mind-api`, once the Worker is deployed:

1. Limit the `production` environment to the branch `main`:

   ```sh
   gh api -X PUT 'repos/{owner}/{repo}/environments/production' -F 'deployment_branch_policy[protected_branches]=false' -F 'deployment_branch_policy[custom_branch_policies]=true'
   gh api 'repos/{owner}/{repo}/environments/production/deployment-branch-policies' -f name=main
   ```

2. Create an [account API token](https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/) with the [`Editor` role](https://developers.cloudflare.com/workers/authorization/workers/) on all the Workers of the account. It cannot create a Worker or change its domains: `pnpm release` from a terminal does both. Paste the token when asked:

   ```sh
   gh secret set CLOUDFLARE_API_TOKEN --env production
   ```

3. Turn the job on with the account id, which `pnpm cf auth whoami` shows:

   ```sh
   gh variable set CLOUDFLARE_ACCOUNT_ID
   ```

## Addresses

Mind lives at `mind.goulven-clech.dev`, a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) in [cloudflare.config.ts](./cloudflare.config.ts). `pnpm release` from a terminal creates its DNS record and its certificate, as long as the `goulven-clech.dev` zone is on the same Cloudflare account. To remove it, delete it in the dashboard: a deploy without the line leaves it in place.

`mind.goulvenclech.workers.dev`, the first address, still serves the same app and the same log. It does not redirect, because a browser keeps its log and its token per address: answers it has not synced can only leave through the old one. To move a device, open the old address online and enter the password there if it says that sync is off. Once the page has had a few seconds and no message says that answers haven't synced, enter the password at the new address. The whole log comes back.
