import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { formatRecords, parseRecords, type ClipRecord } from "./records.ts"

/** Must name the voice `engine.py` speaks with; the render checks it. */
export const VOICE = "fi_FI-harri-medium"

const path = (relative: string): string =>
	fileURLToPath(new URL(relative, import.meta.url))

/** The audio repository, mounted as a submodule and served by the site. */
export const STORE = path("../../public/audio/")
export const CLIPS = `${STORE}fi/`
export const MANIFEST = path("../../data/fi/audio.generated.json")
const RECORDS = `${STORE}fi.screen.jsonl`

export function requireStore(): void {
	if (existsSync(`${STORE}.git`)) return
	throw new Error(
		"The audio submodule is not checked out. Run once from the repository root:\n" +
			"git submodule update --init packages/mind/public/audio\n" +
			"While its GitHub repository does not exist, fetch the local one:\n" +
			"git -c protocol.file.allow=always" +
			" -c submodule.packages/mind/public/audio.url=<path to goulven-clech.dev-mind-audio>" +
			" submodule update --init packages/mind/public/audio",
	)
}

export const readRecords = (): ClipRecord[] =>
	existsSync(RECORDS) ? parseRecords(readFileSync(RECORDS, "utf8")) : []

export const writeRecords = (records: readonly ClipRecord[]): void =>
	writeFileSync(RECORDS, formatRecords(records))
