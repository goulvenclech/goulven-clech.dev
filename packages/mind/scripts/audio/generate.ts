/**
 * Brings the clip store in line with a list of Finnish texts: renders what is
 * missing, screens it, drops what is no longer asked for, then writes the
 * manifest. macOS only (`afconvert`, MLX). A clip the screen refuses stays
 * out of the store until `overrides.fi.json` respells or accepts its text.
 *
 *     node scripts/audio/generate.ts texts.json
 */

import {
	copyFileSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	writeFileSync,
} from "node:fs"
import { clipFile } from "./clip.ts"
import { CACHE, runPython } from "./python.ts"
import {
	isUsable,
	manifestOf,
	overridesSchema,
	parseRecords,
	type ClipRecord,
} from "./records.ts"
import {
	CLIPS,
	MANIFEST,
	VOICE,
	readRecords,
	requireStore,
	writeRecords,
} from "./store.ts"
import overridesJson from "./overrides.fi.json" with { type: "json" }

const overrides = overridesSchema.parse(overridesJson)
const RENDERED = `${CACHE}/rendered`

function render(texts: readonly string[]): ClipRecord[] {
	const jobs = texts.map((text) => ({
		file: clipFile(VOICE, text),
		text,
		spoken: overrides[text]?.spoken ?? text,
	}))
	const output = `${RENDERED}/records.jsonl`
	rmSync(RENDERED, { recursive: true, force: true })
	mkdirSync(RENDERED, { recursive: true })
	runPython("render.py", [VOICE, RENDERED, output], JSON.stringify(jobs))
	return parseRecords(readFileSync(output, "utf8")).map((record) => {
		const accepted = overrides[record.text]?.accepted
		return record.passed || !accepted ? record : { ...record, accepted }
	})
}

requireStore()
const [source] = process.argv.slice(2)
if (!source) throw new Error("Usage: generate.ts <texts.json>")
const texts: string[] = [
	...new Set<string>(JSON.parse(readFileSync(source, "utf8"))),
]

const stored = new Map(readRecords().map((record) => [record.text, record]))
const kept = texts.flatMap((text) => {
	const record = stored.get(text)
	const current =
		record?.spoken === (overrides[text]?.spoken ?? text) &&
		record.file === clipFile(VOICE, text) &&
		existsSync(CLIPS + record.file)
	return record && current ? [record] : []
})
const known = new Set(kept.map(({ text }) => text))
const missing = texts.filter((text) => !known.has(text))

const rendered = missing.length > 0 ? render(missing) : []
const usable = rendered.filter(isUsable)
const refused = rendered.filter((record) => !isUsable(record))

mkdirSync(CLIPS, { recursive: true })
for (const { file } of usable) copyFileSync(`${RENDERED}/${file}`, CLIPS + file)

const records = [...kept, ...usable]
const wanted = new Set(records.map(({ file }) => file))
const stale = readdirSync(CLIPS).filter((file) => !wanted.has(file))
for (const file of stale) rmSync(CLIPS + file)

writeRecords(records)
writeFileSync(
	MANIFEST,
	`${JSON.stringify(manifestOf(VOICE, records), null, "\t")}\n`,
)

console.log(
	`${kept.length} kept, ${usable.length} rendered, ${stale.length} removed, ${refused.length} refused`,
)
for (const {
	file,
	text,
	ctc,
	whisper,
	margin,
	neighbour,
	...rest
} of refused) {
	const sounds = [...rest.misread, ...rest.mistimed].join(", ")
	console.log(
		`refused "${text}" (${RENDERED}/${file}): heard "${ctc}" and "${whisper}", ${margin} against "${neighbour}"${sounds && `, ${sounds}`}`,
	)
}
if (refused.length > 0) process.exitCode = 1
