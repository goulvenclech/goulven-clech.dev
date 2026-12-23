/**
 * Every clip the manifest names is in the audio submodule, and is the very
 * file that passed the screen. Needs the binaries, so CI does not run it.
 *
 *     node scripts/audio/check.ts
 */

import { readFileSync, readdirSync } from "node:fs"
import { audioManifestSchema } from "../../src/deck/audioManifest.ts"
import { isUsable } from "./records.ts"
import { MANIFEST, STORE, holds, readRecords, requireStore } from "./store.ts"

requireStore()
const { clips } = audioManifestSchema.parse(
	JSON.parse(readFileSync(MANIFEST, "utf8")),
)
const records = readRecords(STORE)

const problems = Object.entries(clips).flatMap(([text, file]) => {
	const record = records.get(text)
	if (record?.file !== file || !isUsable(record))
		return [`"${text}": ${file} has no passing screen`]
	return holds(STORE, record)
		? []
		: [`"${text}": ${file} is missing or changed since its screen`]
})
if (Object.keys(clips).length > 0) {
	const named = new Set(Object.values(clips))
	for (const file of readdirSync(STORE.clips))
		if (!named.has(file)) problems.push(`${file} is not in the manifest`)
}

console.log(`${Object.keys(clips).length} clips, ${problems.length} problems`)
for (const problem of problems) console.log(problem)
if (problems.length > 0) process.exitCode = 1
