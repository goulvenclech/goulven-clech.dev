import { z } from "zod"
import type { AudioManifest } from "../../src/deck/audioManifest.ts"

/** What the screen measured on one clip, one JSON line each. */
const recordSchema = z.object({
	file: z.string(),
	text: z.string(),
	/** What the voice was given, when spelling hides the pronunciation. */
	spoken: z.string(),
	/** Digest of the file that was screened, so a pass cannot vouch for another. */
	sha256: z.string(),
	attempt: z.number(),
	ms: z.number(),
	/** Words the phonemizer did not read as written. */
	misread: z.array(z.string()),
	/** Sounds held too long or too short for their spelling. */
	mistimed: z.array(z.string()),
	/** How clearly the text beats its nearest `neighbour`, one length away. */
	margin: z.number(),
	neighbour: z.string(),
	ctc: z.string(),
	whisper: z.string(),
	/** Recognisers that wrote the text back letter for letter, 0 to 2. */
	agreement: z.number(),
	passed: z.boolean(),
	/** Why a clip the screen refused is used anyway. */
	accepted: z.string().optional(),
})

/** Texts that need a hand, by exact text. */
export const overridesSchema = z.record(
	z.string(),
	z.strictObject({
		/** What to say when spelling hides it: "WC" is said "vee see". */
		spoken: z.string().optional(),
		/** Evidence for using a clip the screen refuses. */
		accepted: z.string().optional(),
	}),
)

export type ClipRecord = z.infer<typeof recordSchema>

export const parseRecords = (jsonl: string): ClipRecord[] =>
	jsonl
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => recordSchema.parse(JSON.parse(line)))

const byText = (a: ClipRecord, b: ClipRecord): number =>
	a.text < b.text ? -1 : a.text > b.text ? 1 : 0

export const formatRecords = (records: readonly ClipRecord[]): string =>
	records
		.toSorted(byText)
		.map((record) => `${JSON.stringify(record)}\n`)
		.join("")

export const isUsable = (record: ClipRecord): boolean =>
	record.passed || record.accepted !== undefined

export const manifestOf = (
	voice: string,
	records: readonly ClipRecord[],
): AudioManifest => ({
	voice,
	clips: Object.fromEntries(
		records
			.filter(isUsable)
			.toSorted(byText)
			.map(({ text, file }) => [text, file]),
	),
})
