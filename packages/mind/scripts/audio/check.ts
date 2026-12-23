/**
 * Every clip the manifest names is in the audio submodule, and is the very
 * file that passed the screen. Needs the binaries, so CI does not run it.
 *
 *     node scripts/audio/check.ts
 */

import { createHash } from "node:crypto"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { audioManifestSchema } from "../../src/deck/audioManifest.ts"
import { isUsable } from "./records.ts"
import { CLIPS, MANIFEST, readRecords, requireStore } from "./store.ts"

requireStore()
const { clips } = audioManifestSchema.parse(
	JSON.parse(readFileSync(MANIFEST, "utf8")),
)
const records = new Map(readRecords().map((record) => [record.file, record]))
const files = new Set(existsSync(CLIPS) ? readdirSync(CLIPS) : [])

const problems = Object.entries(clips).flatMap(([text, file]) => {
	if (!files.delete(file)) return [`"${text}": ${file} is missing`]
	const record = records.get(file)
	if (!record || record.text !== text || !isUsable(record))
		return [`"${text}": ${file} has no passing screen`]
	const digest = createHash("sha256")
		.update(readFileSync(CLIPS + file))
		.digest("hex")
	return digest === record.sha256
		? []
		: [`"${text}": ${file} changed since its screen`]
})
for (const file of files) problems.push(`${file} is not in the manifest`)

console.log(`${Object.keys(clips).length} clips, ${problems.length} problems`)
for (const problem of problems) console.log(problem)
if (problems.length > 0) process.exitCode = 1
