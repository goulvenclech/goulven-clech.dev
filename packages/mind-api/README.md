# Mind API

The Cloudflare Worker behind [Mind](../mind), the flashcard app at `mind.goulven-clech.dev`. It serves the built site and runs three API routes in front of a Turso database: it holds the two secrets a static site cannot, the shared password and the database token.

## How it works

- [wrangler.jsonc](./wrangler.jsonc) serves `packages/mind/dist` as [static assets](https://developers.cloudflare.com/workers/static-assets/). Only an address under `/api/` runs the Worker. Cloudflare answers every other one itself, with a file or with the site's 404 page.
- `POST /api/auth` trades the shared catalogue password for a token ([src/auth.ts](./src/auth.ts)). The token is an HMAC of the password, so nothing is stored, and rotating `MIND_SYNC_SECRET` or `CATALOGUE_PASSWORD` revokes every token.
- `GET /api/log?since=<cursor>` returns up to 500 entries after the cursor, and `POST /api/log` appends up to 500. Both need the token, unlike Body, whose log is public.
- Entries are opaque JSON in an append-only `mind_log` table, which the first request creates ([src/log.ts](./src/log.ts)). The Worker checks ids and sizes, and the client's Zod schemas do the rest. A replayed push inserts nothing.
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
pnpm test:e2e                     # wrangler dev + Docker, on ports 8788 and 8090
```

`pnpm dev` serves the site as production does, from the build it has just made. To work on Mind itself, run its own `pnpm dev` too, which passes `/api` on to this one.

## Deployment

From `packages/mind-api`, with the [Turso CLI](https://docs.turso.tech/cli/installation) installed:

1. Create a database for Mind alone, then note its URL and a token:

   ```sh
   turso db create mind
   turso db show mind --url
   turso db tokens create mind
   ```

2. Log in to Cloudflare, then set the four secrets. The first command offers to create the Worker. `CATALOGUE_PASSWORD` is the value the main site already uses, and `MIND_SYNC_SECRET` is random (`openssl rand -hex 32`).

   ```sh
   pnpm wrangler login
   pnpm wrangler secret put CATALOGUE_PASSWORD
   pnpm wrangler secret put MIND_SYNC_SECRET
   pnpm wrangler secret put TURSO_URL
   pnpm wrangler secret put TURSO_TOKEN
   ```

3. Build Mind and deploy it with the Worker. Check that the output lists `AUTH_RATE_LIMIT` and both [addresses](#addresses).

   ```sh
   pnpm release
   ```

A later `pnpm release` uploads only the files that changed. A new `CATALOGUE_PASSWORD` on the main site has to be set here too.

## Addresses

Mind lives at `mind.goulven-clech.dev`, a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) in [wrangler.jsonc](./wrangler.jsonc). A release creates its DNS record and its certificate, as long as the `goulven-clech.dev` zone is on the same Cloudflare account. To remove it, delete it in the dashboard: a release without the line leaves it in place.

`mind.goulvenclech.workers.dev`, the first address, still serves the same app and the same log. It does not redirect, because a browser keeps its log and its token per address: answers it has not synced can only leave through the old one. To move a device, open the old address online and enter the password there if it says that sync is off. Once the page has had a few seconds and no message says that answers haven't synced, enter the password at the new address. The whole log comes back.
