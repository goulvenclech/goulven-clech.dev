# Mind API

Sync backend of [Mind](../mind), the flashcard app at `mind.goulven-clech.dev`. A Cloudflare Worker with three routes in front of a Turso database: it holds the two secrets a static site cannot, the shared password and the database token.

## How it works

- `POST /auth` trades the shared catalogue password for a token ([src/auth.ts](./src/auth.ts)). The token is an HMAC of the password, so nothing is stored, and rotating `MIND_SYNC_SECRET` or `CATALOGUE_PASSWORD` revokes every token.
- `GET /log?since=<cursor>` returns up to 500 entries after the cursor, and `POST /log` appends up to 500. Both need the token, unlike Body, whose log is public.
- Entries are opaque JSON in an append-only `mind_log` table, which the first request creates ([src/log.ts](./src/log.ts)). The Worker checks ids and sizes, and the client's Zod schemas do the rest. A replayed push inserts nothing.
- Only the Mind site and its local servers can call it from a browser ([src/cors.ts](./src/cors.ts)).
- Password attempts are limited to 10 per minute and per IP (per /64 in IPv6) by the [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). The count is approximate, and each Cloudflare location keeps its own.

## Cost

The Workers Free plan gives 100,000 requests a day and 10 ms of CPU per request. A push or a pull costs one request, two when the browser sends a CORS preflight first, and one round trip to Turso. A day of 100 reviews, each pushed and pulled on its own, takes at most 400 requests, or 0.4% of the daily allowance. Nothing runs between requests.

Cloudflare's documentation does not say whether the rate limiting binding is part of the Free plan or has a price. [Upstash's benchmark](https://upstash.com/kb/cloudflare-workers-rate-limiting-benchmark) (December 2026) ran it on that plan. The first deployment will confirm it.

## Local development

`pnpm db` needs Docker. It runs libSQL's own server on port 8089 and keeps its data in a Docker volume named `mind-libsql`, since Docker cannot always mount a folder of the repository (`docker volume rm mind-libsql` empties it).

```sh
pnpm install                      # from the repository root
cp .dev.vars.example .dev.vars    # from packages/mind-api, throwaway values
pnpm db                           # pnpm db:stop to stop it
pnpm dev                          # http://localhost:8787
pnpm typecheck
pnpm test                         # vitest, in-memory database
pnpm test:e2e                     # wrangler dev + Docker, with pnpm db and pnpm dev stopped
```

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

3. Deploy, and check that the output lists `AUTH_RATE_LIMIT`:

   ```sh
   pnpm wrangler deploy
   ```

4. Note the `workers.dev` URL it prints. The Mind site needs it as a build variable.

A new `CATALOGUE_PASSWORD` on the main site has to be set here too.
