/**
 * Keeps track of what an independent reviewer has read. `data/fi/
 * review.generated.json` holds, per pass, the hash of the text approved: an
 * edited note no longer matches and the tests ask for a new review.
 *
 *     pnpm deck:review pending finnish out/ 60   # what is left, in files of 60
 *     pnpm deck:review record finnish a.txt …    # `<item> <hash> ok` lines
 */
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { readData, readDeck, writeData } from "./files.ts"
import {
	pendingReviews,
	reviewItems,
	REVIEW_PASSES,
	type ReviewPass,
	type ReviewRecord,
} from "./reviewItems.ts"

const [command, pass, ...args] = process.argv.slice(2)
if (!isPass(pass)) throw new Error(`The pass is ${REVIEW_PASSES.join(" or ")}`)

const deck = readDeck()
const record = readData<ReviewRecord>("review.generated.json")

if (command === "pending") {
	const [folder, size = "60"] = args
	const pending = pendingReviews(deck, record, pass)
	const files = Math.ceil(pending.length / Number(size))
	for (let index = 0; index < files; index++) {
		const batch = pending.slice(
			index * Number(size),
			(index + 1) * Number(size),
		)
		writeFileSync(
			join(folder, `${pass}-${String(index + 1).padStart(2, "0")}.txt`),
			batch
				.map(({ key, hash, text }) => `## ${key} ${hash}\n${text}\n`)
				.join("\n"),
		)
	}
	console.log(`${pending.length} items to review in ${files} files`)
} else if (command === "record") {
	const items = new Map(
		reviewItems(deck, pass).map((item) => [item.key, item.hash]),
	)
	const approved = args
		.flatMap((file) => readFileSync(file, "utf8").split("\n"))
		.map((line) => line.trim().split(/\s+/))
		.filter(([, , verdict]) => verdict === "ok")
	const current = approved.filter(([key, hash]) => items.get(key) === hash)
	const entries: Record<string, string> = { ...record[pass] }
	for (const [key, hash] of current) entries[key] = hash
	record[pass] = Object.fromEntries(
		Object.entries(entries)
			.filter(([key]) => items.has(key))
			.sort(([a], [b]) => (a < b ? -1 : 1)),
	)
	writeData("review.generated.json", record)
	console.log(
		`${current.length} approvals recorded, ${approved.length - current.length} for a text that has changed, ${pendingReviews(deck, record, pass).length} items left`,
	)
} else {
	throw new Error("The command is pending or record")
}

function isPass(value: string | undefined): value is ReviewPass {
	return REVIEW_PASSES.some((known) => known === value)
}
