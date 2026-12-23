# Mind

Personal flashcard app at [mind.goulven-clech.dev](https://mind.goulven-clech.dev), with one pack for now: Finnish at level A1. A static Astro site. The pack is JSON compiled at build time, the sound is one small file per text, and the runtime state is an append-only log of reviews in the browser's IndexedDB.

## How it works

- `data/fi/` holds the Finnish pack: 604 words and 294 expressions, each with two or three short sentences, and the patterns that generate more sentences from a list of nouns. [src/deck/compile.ts](./src/deck/compile.ts) parses it against the Zod schemas in [src/deck/schema.ts](./src/deck/schema.ts) and [src/pages/decks/fi.json.ts](./src/pages/decks/fi.json.ts) serves the result as `/decks/fi.json`. An invalid file breaks the build.
- A note gives three cards, each with its own memory: hear it and recall the meaning, write it from English, and fill the gap in a sentence. Typed answers are compared letter by letter ([src/engine/answer.ts](./src/engine/answer.ts)), so `tuli` is not `tuuli`, and the card shows where they differ. « I was right » overrules a refusal.
- The only runtime state is the log ([src/store/logStore.ts](./src/store/logStore.ts), entries in [src/log/schema.ts](./src/log/schema.ts)). A correction appends too. [src/engine](./src/engine) replays the log on every load: FSRS at 90% retention with two grades ([scheduler.ts](./src/engine/scheduler.ts)), a lesson of at most 30 cards a day with at most 10 new ones ([queue.ts](./src/engine/queue.ts)), and the fire on the home page, which dies down over three days without a lesson ([flame.ts](./src/engine/flame.ts)).
- A new note starts with its listening card. Each of the next two, writing then the gap, opens once the one before has passed on an earlier day.
- Sync goes through [Mind API](../mind-api), a Cloudflare Worker in front of a Turso database ([src/store/sync.ts](./src/store/sync.ts)). The first lesson of a browser asks for the shared catalogue password and keeps a token in localStorage. IndexedDB takes every answer first, and a finished lesson pushes its entries and pulls the other devices'.
- `public/audio/fi` holds one AAC clip per Finnish text, named by a hash of the voice and the text. `data/fi/audio.generated.json` lists them, and a sentence whose clip failed screening stays silent.

## Local development

```sh
pnpm install          # from the repository root
pnpm dev              # from packages/mind, http://localhost:4324
pnpm typecheck        # astro sync + tsc (checks .astro files too)
pnpm test             # vitest
```

A lesson needs the sync backend. Start it from `packages/mind-api` as its [README](../mind-api/README.md) says (`pnpm db`, then `pnpm dev`): the development server of Mind calls `http://localhost:8787` and the password is the one in `.dev.vars`. `pnpm build && pnpm preview` serves the production build on port 4325, with `PUBLIC_MIND_API_URL=http://localhost:8787` set for the build.

## Editing the pack

The notes are in `data/fi/notes/`. The tests refuse a note that no tool has attested or that no reviewer has read since its last edit. A note is read twice, in a `finnish` pass and an `english` pass.

```sh
sh scripts/deck/setup-tools.sh   # once: Voikko and Omorfi in ~/.cache/mind-tools
pnpm deck:attest                 # freezes what the tools say about every word
mkdir -p /tmp/mind-review
pnpm deck:review pending finnish /tmp/mind-review                 # writes what is left to read
pnpm deck:review record finnish /tmp/mind-review/approved.txt     # keeps its `<item> <hash> ok` lines
pnpm audio:generate              # renders and screens the missing clips
pnpm audio:check                 # compares the clips with the pack and the manifest
```

`pnpm audio:generate` needs a Mac with Apple silicon and `uv`. Its first run downloads about 9 GB of models into `~/.cache/mind-tools/audio`. The voice is Piper's `fi_FI-harri-medium`, and a clip is kept only when speech recognisers hear the text it was made from. Commit the new clips with the manifest, `scripts/audio/screen.fi.jsonl` and `scripts/audio/refused.fi.jsonl`. `screen.fi.jsonl` holds what the screen measured on each clip, and `refused.fi.jsonl` lists the sentences left without a clip. The tests fail while a Finnish text has neither a clip nor a refusal.

## Deployment

Its own Netlify site, from the same repository: set the site's **Base directory** to `packages/mind` (the [netlify.toml](./netlify.toml) there takes over), attach the `mind.goulven-clech.dev` domain, and set `PUBLIC_MIND_API_URL` to the URL of the deployed [Mind API](../mind-api/README.md#deployment). Netlify clones the repository's submodule too, and fails the deploy when it cannot read it. Add the site's deploy key to the private `goulven-clech.dev-blog` repository, as for Body.

## Licence of the clips

The clips are synthetic speech from the Piper voice [`fi_FI-harri-medium`](https://huggingface.co/rhasspy/piper-voices/tree/main/fi/fi_FI/harri/medium), trained on the [Finnish Single Speaker Speech Dataset](https://www.kaggle.com/bryanpark/finnish-single-speaker-speech-dataset) (CC0).
