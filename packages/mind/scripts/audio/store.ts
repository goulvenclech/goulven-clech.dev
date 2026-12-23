import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { CACHE } from "./python.ts"
import { parseRecords, type ClipRecord } from "./records.ts"

/** Must name the voice `engine.py` speaks with; the render checks it. */
export const VOICE = "fi_FI-harri-medium"

const path = (relative: string): string =>
	fileURLToPath(new URL(relative, import.meta.url))

export const MANIFEST = path("../../data/fi/audio.generated.json")

/** A folder of clips and the records of their screens. */
export interface Shelf {
	clips: string
	records: string
}

/** The audio repository, mounted as a submodule and served by the site. */
const REPOSITORY = path("../../public/audio/")
export const STORE: Shelf = {
	clips: `${REPOSITORY}fi/`,
	records: `${REPOSITORY}fi.screen.jsonl`,
}

/** Every clip rendered on this machine, the refused ones included. */
export const WORKSHOP: Shelf = {
	clips: `${CACHE}/fi/`,
	records: `${CACHE}/fi.screen.jsonl`,
}

/**
 * Why each silent text is silent. Committed here, so that a known silence can
 * be told from a forgotten run without the clips, and is not rendered again.
 */
export const REFUSED = { records: path("refused.fi.jsonl") }

export function requireStore(): void {
	if (existsSync(`${REPOSITORY}.git`)) return
	throw new Error(
		"The audio submodule is not checked out. Run once from the repository root:\n" +
			"git submodule update --init packages/mind/public/audio\n" +
			"While its GitHub repository does not exist, fetch the local one:\n" +
			"git -c protocol.file.allow=always" +
			" -c submodule.packages/mind/public/audio.url=<path to goulven-clech.dev-mind-audio>" +
			" submodule update --init packages/mind/public/audio",
	)
}

/** Records by text. A text rendered twice keeps its last record. */
export const readRecords = ({
	records,
}: Pick<Shelf, "records">): Map<string, ClipRecord> =>
	new Map(
		existsSync(records)
			? parseRecords(readFileSync(records, "utf8")).map((record) => [
					record.text,
					record,
				])
			: [],
	)

/** Whether the shelf still holds the very file that was screened. */
export const holds = ({ clips }: Shelf, record: ClipRecord): boolean =>
	existsSync(clips + record.file) &&
	createHash("sha256")
		.update(readFileSync(clips + record.file))
		.digest("hex") === record.sha256
