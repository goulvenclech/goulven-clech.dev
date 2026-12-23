/**
 * Brings the audio store in line with the deck's Finnish texts: renders and
 * screens what is missing, drops what is no longer asked for, then writes the
 * manifest. macOS only (`afconvert`, MLX). A text whose clip is refused stays
 * out of the manifest until `overrides.fi.json` respells it or accepts the
 * file, by digest. Only a refused entry is an error: a sentence may stay
 * silent, with its refusal kept in `refused.fi.jsonl`. An interrupted run
 * resumes where it stopped.
 *
 *     node scripts/audio/generate.ts
 */

import {
	appendFileSync,
	copyFileSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { clipTexts } from "../../src/deck/compile.ts"
import { readDeck } from "../deck/files.ts"
import { clipFile } from "./clip.ts"
import { CACHE, runPython } from "./python.ts"
import {
	RECIPE,
	currentRecord,
	formatRecords,
	isUsable,
	manifestOf,
	overridesSchema,
	parseMeasures,
	spokenForm,
	standingRefusal,
	type ClipRecord,
} from "./records.ts"
import {
	MANIFEST,
	REFUSED,
	STORE,
	VOICE,
	WORKSHOP,
	holds,
	readRecords,
	requireStore,
	type Shelf,
} from "./store.ts"
import overridesJson from "./overrides.fi.json" with { type: "json" }

const BATCH = 300

const overrides = overridesSchema.parse(overridesJson)

/** Leaves the clips and their records in the workshop. */
function render(texts: readonly string[]): void {
	const jobs = texts.map((text) => ({
		file: clipFile(VOICE, text),
		text,
		spoken: spokenForm(text, overrides),
	}))
	const output = `${CACHE}/measures.jsonl`
	runPython("render.py", [VOICE, WORKSHOP.clips, output], JSON.stringify(jobs))
	const records = parseMeasures(readFileSync(output, "utf8")).map(
		(measure): ClipRecord => ({ ...measure, recipe: RECIPE }),
	)
	appendFileSync(WORKSHOP.records, formatRecords(records))
}

requireStore()
const { entries, sentences } = clipTexts(readDeck().notes)
const entryTexts = new Set(entries)
const texts = [...new Set([...entries, ...sentences])]

for (const { clips } of [STORE, WORKSHOP]) mkdirSync(clips, { recursive: true })

const recordOn = (
	shelf: Shelf,
	known: ReadonlyMap<string, ClipRecord>,
	text: string,
): ClipRecord | null => {
	const record = currentRecord(VOICE, text, overrides, known.get(text))
	return record && holds(shelf, record) ? record : null
}

const stored = readRecords(STORE)
const kept = texts.flatMap((text) => {
	const record = recordOn(STORE, stored, text)
	return record && isUsable(record) ? [record] : []
})
const keptTexts = new Set(kept.map(({ text }) => text))
const wanting = texts.filter((text) => !keptTexts.has(text))

const refusals = readRecords(REFUSED)
const judged = (
	rendered: ReadonlyMap<string, ClipRecord>,
	text: string,
): ClipRecord | null =>
	recordOn(WORKSHOP, rendered, text) ??
	standingRefusal(VOICE, text, overrides, refusals.get(text))

const rendered = readRecords(WORKSHOP)
const missing = wanting.filter((text) => !judged(rendered, text))
for (let at = 0; at < missing.length; at += BATCH) {
	const batch = missing.slice(at, at + BATCH)
	console.log(
		`rendering ${at + 1} to ${at + batch.length} of ${missing.length}`,
	)
	render(batch)
}

const screened = readRecords(WORKSHOP)
const fresh = wanting.map((text) => {
	const record = judged(screened, text)
	if (!record) throw new Error(`"${text}" was not rendered`)
	return record
})
const added = fresh.filter(isUsable)
const refused = fresh.filter((record) => !isUsable(record))
const refusedEntries = refused.filter(({ text }) => entryTexts.has(text))
for (const { file } of added)
	copyFileSync(WORKSHOP.clips + file, STORE.clips + file)

const records = [...kept, ...added]
const files = new Set(records.map(({ file }) => file))
const stale = readdirSync(STORE.clips).filter((file) => !files.has(file))
for (const file of stale) rmSync(STORE.clips + file)

writeFileSync(STORE.records, formatRecords(records))
writeFileSync(REFUSED.records, formatRecords(refused))
writeFileSync(
	MANIFEST,
	`${JSON.stringify(manifestOf(VOICE, records), null, "\t")}\n`,
)

console.log(
	`${kept.length} kept, ${added.length} added, ${stale.length} removed, ${refused.length} refused, ${refusedEntries.length} of them entries`,
)
const split = added.filter(({ passed, referee }) => passed && referee !== "")
if (split.length > 0) {
	console.log("\nto listen to, passed by the referee against one recogniser:")
	for (const { text, ctc, whisper, file } of split)
		console.log(
			`  "${text}" heard "${ctc}", "${whisper}": ${STORE.clips}${file}`,
		)
}
for (const record of refused) {
	const sounds = [...record.misread, ...record.mistimed].join(", ")
	console.log(
		[
			`\nrefused ${entryTexts.has(record.text) ? "entry" : "sentence"} "${record.text}"`,
			`heard "${[record.ctc, record.whisper, record.referee].filter(Boolean).join('", "')}"`,
			`beats "${record.neighbour}" by ${record.margin}`,
			...(sounds ? [`sounds: ${sounds}`] : []),
			holds(WORKSHOP, record)
				? WORKSHOP.clips + record.file
				: "not on this machine: drop its line from refused.fi.jsonl to render it",
			`sha256 ${record.sha256}`,
		].join("\n  "),
	)
}
if (refusedEntries.length > 0) process.exitCode = 1
