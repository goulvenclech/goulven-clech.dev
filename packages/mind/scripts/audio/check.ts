/**
 * The deck, the manifest and the audio submodule agree: every text has a clip
 * or a refusal on record, and every clip is the very file that passed today's
 * screen. `tests/audio-check.test.ts` runs the half that needs no clip.
 *
 *     node scripts/audio/check.ts
 */

import { readFileSync, readdirSync } from "node:fs"
import { audioManifestSchema } from "../../src/deck/audioManifest.ts"
import { clipTexts } from "../../src/deck/compile.ts"
import { readDeck } from "../deck/files.ts"
import { coverageProblems, screenProblems, silentTexts } from "./audit.ts"
import { overridesSchema } from "./records.ts"
import {
	MANIFEST,
	REFUSED,
	STORE,
	VOICE,
	holds,
	readRecords,
	requireStore,
} from "./store.ts"
import overridesJson from "./overrides.fi.json" with { type: "json" }

requireStore()
const overrides = overridesSchema.parse(overridesJson)
const texts = clipTexts(readDeck().notes)
const manifest = audioManifestSchema.parse(
	JSON.parse(readFileSync(MANIFEST, "utf8")),
)
const records = readRecords(STORE)

const named = new Set(Object.values(manifest.clips))
const problems = [
	...coverageProblems(VOICE, texts, manifest, readRecords(REFUSED), overrides),
	...screenProblems(VOICE, manifest, records, overrides),
	...Object.entries(manifest.clips).flatMap(([text, file]) => {
		const record = records.get(text)
		return !record || holds(STORE, record)
			? []
			: [`"${text}": ${file} is missing or changed since its screen`]
	}),
	...readdirSync(STORE.clips)
		.filter((file) => file.endsWith(".m4a") && !named.has(file))
		.map((file) => `${file} is not in the manifest`),
]

const silent = silentTexts(texts, manifest)
console.log(
	`${named.size} clips, ${silent.length} silent texts, ${problems.length} problems`,
)
for (const problem of problems) console.log(problem)
if (silent.length > 0) console.log("\nsilent:")
for (const text of silent) console.log(`  ${text}`)
if (problems.length > 0) process.exitCode = 1
