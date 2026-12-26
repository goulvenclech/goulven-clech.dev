# Body

Personal workout tracker at [body.goulven-clech.dev](https://body.goulven-clech.dev). An Astro site on a Cloudflare Worker, static but for its sync API and three Markdown pages: the training programme is JSON baked in at build time, and the runtime state is an append-only log in the browser's IndexedDB. The rationale is explained on [/health#physical_activity](https://goulven-clech.dev/health#physical_activity).

## How it works

- `data/` holds the programme: the exercise catalogue, one JSON template per session, and the weekly plan. [src/program.ts](./src/program.ts) parses it all against the Zod schemas in [src/schemas.ts](./src/schemas.ts) at build time — an invalid file breaks CI, never a session at the gym. The field-level semantics live in the schemas' comments.
- The only runtime state is an append-only log in IndexedDB ([src/logStore.ts](./src/logStore.ts)). Entries reference exercises by slug, never sessions, so history survives programme redesigns. Corrections append too: a retraction entry withdraws an earlier one by id, and every reader applies them ([src/corrections.ts](./src/corrections.ts)).
- Nothing else is stored: [src/engine.ts](./src/engine.ts) recomputes today's targets from the log — double progression with automatic deloads, and a display-only Epley 1RM.
- Cross-device sync runs over the site's own `/api/auth` and `/api/log` ([src/client/sync.ts](./src/client/sync.ts)), in front of a Turso database. [sync-api](../sync-api) serves both routes, for Mind too, and [src/server/backend.ts](./src/server/backend.ts) sets what is Body's own. Sync is required for writing: logging trades the shared catalogue password — typed once per browser — for a token in localStorage. Reads need nothing: the log is public. Once a token is stored, IndexedDB still absorbs everything first: the outbox pushes in the background, pulls union entries by id, and being offline mid-session is a normal state.
- Three markdown twins serve crawlers, LLMs, and no-JS readers, server-rendered on request from the database: [/index.md](https://body.goulven-clech.dev/index.md) (entry point plus today's session and targets), [/log.md](https://body.goulven-clech.dev/log.md) (the log grouped by day, paginated via URL params), and [/stats.md](https://body.goulven-clech.dev/stats.md) (adherence, wellness, 1RM, tonnage). The free plan gives a request 10 ms of CPU, too little to parse the whole log, so the database picks the entries that a page needs ([src/server/log.ts](./src/server/log.ts)). Discovery: [/llms.txt](https://body.goulven-clech.dev/llms.txt) and a `rel="alternate"` link on each of the three.

## Local development

`pnpm db` needs Docker. It runs libSQL's own server on port 8091 and keeps its data in a Docker volume named `body-libsql` (`docker volume rm body-libsql` empties it). Without it the app still opens, but it cannot sign in or sync.

```sh
pnpm install                      # from the repository root
cp .dev.vars.example .dev.vars    # from packages/body, throwaway values
pnpm db                           # pnpm db:stop to stop it
pnpm dev                          # pnpm build && pnpm preview for the built site
pnpm typecheck                    # astro sync + tsc (checks .astro files too)
pnpm test                         # vitest, in-memory database
```

## Deployment

A push to `main` deploys Body, in the same job as Mind. How a deployment is refused, followed, and rolled back is in [Mind API's README](../mind-api/README.md#deployment).

### Setting up the Worker

The token of the CI can neither create a Worker nor change its addresses, so the first release is done by hand, from `packages/body`:

1. Create a database for Body alone with the [Turso CLI](https://docs.turso.tech/cli/installation), then note its URL and a token:

   ```sh
   turso db create body
   turso db show body --url
   turso db tokens create body
   ```

2. Write `CATALOGUE_PASSWORD`, `BODY_SYNC_SECRET`, `TURSO_URL`, and `TURSO_TOKEN` in a JSON file outside the repository. `CATALOGUE_PASSWORD` is the value the main site already uses, and `BODY_SYNC_SECRET` is random (`openssl rand -hex 32`).

3. Build Body and deploy it with its secrets, then delete the file:

   ```sh
   pnpm cf auth login
   pnpm release --secrets-file <file>.json
   ```

4. In the dashboard, add the Route `body.goulven-clech.dev/*` to the Worker, then turn on the proxy of the `body` record in the DNS zone.

A log that moves to another database keeps its rowids, gaps included, because each device remembers the last one it pulled. Stop the writes on the old database before the copy.

A new `CATALOGUE_PASSWORD` on the main site has to be set here too, with `pnpm cf workers secrets update CATALOGUE_PASSWORD --worker body`.
