# Mind

Personal flashcard app at [mind.goulven-clech.dev](https://mind.goulven-clech.dev), with two packs: Finnish at level A1, and the countries of the world. A static Astro site. Each pack is JSON compiled at build time, sounds, maps, flags and photos are small static files, and the runtime state is an append-only log of reviews in the browser's IndexedDB.

## How it works

- `data/fi/` holds the Finnish pack: 644 words and 302 expressions, each with up to three short sentences, and the patterns that generate more sentences from a list of nouns. [src/deck/compile.ts](./src/deck/compile.ts) parses it against the Zod schemas in [src/deck/schema.ts](./src/deck/schema.ts) and [src/pages/decks/fi.json.ts](./src/pages/decks/fi.json.ts) serves the result as `/decks/fi.json`. An invalid file breaks the build.
- A Finnish note gives three cards, each with its own memory: hear it and recall the meaning, write it from English, and fill the gap in a sentence. A town has two: find it on the map when its name is asked aloud, then fill the gap. A lake or a river has the map card alone, and a building or a natural place is written from its photo. The English name of a place would give the other cards away. A dish or an object with a photo keeps its three cards, and the photo takes the place of the English on the one to write. Typed answers are compared letter by letter ([src/engine/answer.ts](./src/engine/answer.ts)), so `tuli` is not `tuuli`, and the card shows where they differ. « I was right » overrules a refusal.
- The listening card takes what was heard before it shows the answer. That text is kept in the log and never grades the card. Once the word alone has passed twice, one review in three plays one of its sentences ([src/engine/variants.ts](./src/engine/variants.ts)).
- One review in two, the gap card asks for more than its word. The blank also takes in the words beside it that the learner can write, one more with each pass, up to the whole sentence ([src/deck/blank.ts](./src/deck/blank.ts)). A word is known once it was written from its English, or passed its last card when it has no such card, and a form once a sentence asked for it. The note's word decides the grade ([src/deck/sentence.ts](./src/deck/sentence.ts)). A subject pronoun more or less passes, another word misspelled or left out passes with its mark, and another order or another sentence is the learner's to grade.
- A correction adds one line when the pack is certain of it: the answer is another word of the pack, or the right word in another form ([src/deck/explain.ts](./src/deck/explain.ts)). The forms come from the morphology check of `data/fi/attestation.generated.json`, compiled into the pack.
- The only runtime state is the log ([src/store/logStore.ts](./src/store/logStore.ts), entries in [src/log/schema.ts](./src/log/schema.ts)). A correction appends too. [src/engine](./src/engine) replays the log on every load: FSRS at 90% retention with two grades ([scheduler.ts](./src/engine/scheduler.ts)), a lesson chosen when the day starts to last about 20 minutes at the pace of the last lessons, with at most 20 new cards ([queue.ts](./src/engine/queue.ts), [pace.ts](./src/engine/pace.ts)), and the fire on the home page, which dies down over three days without a lesson ([flame.ts](./src/engine/flame.ts)).
- A new Finnish note starts with its first card, shown with its answer. Each of the next opens once the one before has passed on an earlier day.
- Sync goes through [Mind API](../mind-api), the Cloudflare Worker that also serves the site, in front of a Turso database ([src/store/sync.ts](./src/store/sync.ts)). The first lesson of a browser asks for the shared catalogue password and keeps a token in localStorage. IndexedDB takes every answer first, and a finished lesson pushes its entries and pulls the other devices'.
- `data/fi/map.json` holds the map of Finland: its towns, its lakes, its rivers, and the question asked about them. A place is a note whose first card is `find`, asked among the places of its kind, and the build refuses one that the map does not have.
- `data/fi/pictures.json` lists the photos: the note each one shows, its file on Wikimedia Commons, and its crop. `pictures.generated.json` is what the pack reads. The credit comes with the answer, so that it never gives the name away.
- [src/map](./src/map) draws the maps of both packs and takes the taps. A question opens on the part of the map that has the places to pick from. A tap that could mean several of them brings the map closer instead of picking one. A tap on another country is a mistake, but one just off a coast, a river, a range or a town still counts, within the pixels `TOLERANCE` gives ([src/map/view.ts](./src/map/view.ts)).
- `public/audio/fi` holds one AAC clip per Finnish text, named by a hash of the voice and the text. `data/fi/audio.generated.json` lists them, and a sentence whose clip failed screening stays silent.
- A pack is one entry of [src/client/packs.ts](./src/client/packs.ts): what home needs to count its cards, then a `CardSet` ([src/client/card.ts](./src/client/card.ts)) that judges its answers and draws its cards. The engine, the log and the shell of the lesson are the same for all of them.

### Geography

- `data/geography/` holds the pack: the 193 members and 2 observers of the United Nations, 13 countries that no longer exist, and the best known cities, rivers, deserts and mountain ranges of each continent. What gets in, and what stays out, is written at the top of `selection.json` and `former.json`.
- A country gives up to four cards: find it on the map, name it once it is highlighted, give its capital, and name it from its flag. A city, a river, a desert or a range gives the first two, and a former country all but the first. [src/geography/compile.ts](./src/geography/compile.ts) orders them, the best known countries first and those that are easy to mix up some way apart. At most four new cards come in a row ([src/engine/order.ts](./src/engine/order.ts)).
- A typed name passes with a slip or two, unless it is as close to another name that kind of card can ask for ([src/geography/names.ts](./src/geography/names.ts)). A wrong answer shows the place, the flag or the country it belongs to beside the right one. `lookalikes.json` has one line for each flag that is easy to take for another.
- The answer about a city, a river, a desert or a range adds one line: its countries, where it rises and ends, or its highest peak. The map tints the country of a city, never on the question. `about.json` holds the facts, and leaves out what two sources do not agree on.
- Borders follow the resolutions of the United Nations. `borders.json` lists each area this moves, with the resolution or the reason.
- Home loads only the list of places. The code of the pack, its maps and its flags wait for the first geography lesson.

## Local development

```sh
pnpm install          # from the repository root
pnpm dev              # from packages/mind, http://localhost:4324
pnpm typecheck        # astro sync + tsc (checks .astro files too)
pnpm test             # vitest
```

A lesson needs the sync backend. Start it from `packages/mind-api` as its [README](../mind-api/README.md) says (`pnpm db`, then `pnpm dev`): the development server of Mind passes `/api` on to `http://localhost:8787` and the password is the one in `.dev.vars`. That address also serves the production build of Mind, as the deployed Worker does.

## Editing the Finnish pack

The notes are in `data/fi/notes/`. The tests refuse a note that no tool has attested or that no reviewer has read since its last edit. A note is read twice, in a `finnish` pass and an `english` pass.

```sh
sh scripts/deck/setup-tools.sh   # once: Voikko and Omorfi in ~/.cache/mind-tools
pnpm deck:attest                 # freezes what the tools say about every word
mkdir -p /tmp/mind-review
pnpm deck:review pending finnish /tmp/mind-review                 # writes what is left to read
pnpm deck:review record finnish /tmp/mind-review/approved.txt     # keeps its `<item> <hash> ok` lines
pnpm deck:pictures               # fetches, crops and credits the photos
pnpm audio:generate              # renders and screens the missing clips
pnpm audio:check                 # compares the clips with the pack and the manifest
```

`pnpm deck:pictures` resizes with the `sharp` installed for the geography pack, below. `pnpm audio:generate` needs a Mac with Apple silicon and `uv`. Its first run downloads about 9 GB of models into `~/.cache/mind-tools/audio`. The voice is Piper's `fi_FI-harri-medium`, and a clip is kept only when speech recognisers hear the text it was made from. Commit the new clips with the manifest, `scripts/audio/screen.fi.jsonl` and `scripts/audio/refused.fi.jsonl`. `screen.fi.jsonl` holds what the screen measured on each clip, and `refused.fi.jsonl` lists the sentences left without a clip. The tests fail while a Finnish text has neither a clip nor a refusal.

## Editing the geography pack

The tests refuse a country that the United Nations does not list, a capital that two of three sources do not give, and a city, a river, a desert or a range that is not where both sources put it, unless `settled.json` says why. A former country also needs a page of `witnesses.json` for its years and its capital. `attested.json` keeps what each source says. The scripts download what they read into `~/.cache/mind-tools/geo`.

```sh
npm install --prefix ~/.cache/mind-tools/geo/tool mapshaper@0.8.23 sharp@0.35.6   # once
pnpm geography:select   # applies the rule of selection.json, writes places.json
pnpm geography:maps     # draws public/maps, the map of Finland included
pnpm geography:about    # writes about.json, what an answer adds about a place
pnpm geography:attest   # freezes what the sources say about every fact
pnpm geography:flags    # renders public/flags
```

The id of a place is in the review log, so it never changes.

## Deployment

The [Mind API](../mind-api/README.md#deployment) Worker serves the build of this package next to its API, on one origin. A push to `main` deploys both, once the checks have passed.

## Licence of the clips

The clips are synthetic speech from the Piper voice [`fi_FI-harri-medium`](https://huggingface.co/rhasspy/piper-voices/tree/main/fi/fi_FI/harri/medium), trained on the [Finnish Single Speaker Speech Dataset](https://www.kaggle.com/bryanpark/finnish-single-speaker-speech-dataset) (CC0).

## Sources of the places

- Maps, cities, lakes, rivers, deserts and ranges: [Natural Earth](https://www.naturalearthdata.com) 5.1.2, public domain. The Mojave Desert comes from the [ecoregions of the EPA](https://www.epa.gov/eco-research/level-iii-and-iv-ecoregions-continental-united-states), public domain.
- Names, dates and capitals: [Wikidata](https://www.wikidata.org) (CC0), checked against the [United Nations](https://www.un.org/en/about-us/member-states), Natural Earth and [GeoNames](https://www.geonames.org) (CC BY 4.0).
- Populations of the countries, which weigh in their order, and coordinates of the Finnish towns: GeoNames.
- Former countries: the pages of the US State Department, the Library of Congress, the CIA World Factbook and the 1911 Encyclopædia Britannica that `witnesses.json` quotes, all in the public domain.
- Heights of the peaks: Wikidata and Natural Earth, checked against [OpenStreetMap](https://www.openstreetmap.org/copyright), from which nothing is copied.
- Flags: [Wikimedia Commons](https://commons.wikimedia.org). Most are in the public domain, and [public/flags/LICENSE.txt](./public/flags/LICENSE.txt) credits the others.
- Photos of the Finnish pack: Wikimedia Commons, each under its own free licence, credited in [public/pictures/fi/LICENSE.txt](./public/pictures/fi/LICENSE.txt).
