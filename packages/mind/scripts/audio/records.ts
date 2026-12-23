import { z } from "zod"
import type { AudioManifest } from "../../src/deck/audioManifest.ts"
import { clipFile } from "./clip.ts"

/**
 * Bump it when the voice, the lead-ins, or the screen change. Every stored clip
 * is then rendered and judged again.
 */
export const RECIPE = 3

const sha256 = z.string().regex(/^[0-9a-f]{64}$/)

/** What `render.py` measured on the best attempt at one text. */
const measureSchema = z.object({
	file: z.string(),
	text: z.string(),
	/** What the voice was given, when spelling hides the pronunciation. */
	spoken: z.string(),
	/** Digest of the screened file, so a pass cannot vouch for another. */
	sha256,
	attempt: z.number(),
	ms: z.number(),
	/** Words the voice was not about to say as written. */
	misread: z.array(z.string()),
	/** Sounds held too long or too short for their spelling. */
	mistimed: z.array(z.string()),
	/** How clearly the text beats its nearest `neighbour`, one length away. */
	margin: z.number(),
	neighbour: z.string(),
	ctc: z.string(),
	whisper: z.string(),
	/** Asked only when the first two agreed on no attempt. */
	referee: z.string(),
	/** Recognisers that wrote the text back letter for letter: a pass needs 2. */
	agreement: z.number(),
	passed: z.boolean(),
})

const recordSchema = measureSchema.extend({
	recipe: z.number(),
	/** Why a clip the screen refused is used anyway. */
	accepted: z.string().optional(),
})

export type Measure = z.infer<typeof measureSchema>
export type ClipRecord = z.infer<typeof recordSchema>

/** Texts that need a hand, by exact text. */
export const overridesSchema = z.record(
	z.string(),
	z.strictObject({
		/** What to say when spelling hides it: "WC" is said "vee see". */
		spoken: z.string().min(1).optional(),
		/** Vouches for one refused file, never for whatever is rendered next. */
		accepted: z.strictObject({ sha256, reason: z.string().min(1) }).optional(),
	}),
)

export type Overrides = z.infer<typeof overridesSchema>

const parseLines = <T>(jsonl: string, schema: z.ZodType<T>): T[] =>
	jsonl
		.split("\n")
		.filter((line) => line !== "")
		.map((line) => schema.parse(JSON.parse(line)))

export const parseMeasures = (jsonl: string): Measure[] =>
	parseLines(jsonl, measureSchema)

export const parseRecords = (jsonl: string): ClipRecord[] =>
	parseLines(jsonl, recordSchema)

const byText = (a: ClipRecord, b: ClipRecord): number =>
	a.text < b.text ? -1 : a.text > b.text ? 1 : 0

export const formatRecords = (records: readonly ClipRecord[]): string =>
	records
		.toSorted(byText)
		.map((record) => `${JSON.stringify(record)}\n`)
		.join("")

export const spokenForm = (text: string, overrides: Overrides): string =>
	overrides[text]?.spoken ?? text

/**
 * The record a text can keep, with today's overrides applied, or `null` when
 * it has to be rendered again.
 */
export function currentRecord(
	voice: string,
	text: string,
	overrides: Overrides,
	record: ClipRecord | undefined,
): ClipRecord | null {
	if (
		record?.recipe !== RECIPE ||
		record.file !== clipFile(voice, text) ||
		record.spoken !== spokenForm(text, overrides)
	)
		return null
	const { accepted: _withdrawn, ...measured } = record
	const accepted = overrides[text]?.accepted
	return !record.passed && accepted?.sha256 === record.sha256
		? { ...measured, accepted: accepted.reason }
		: measured
}

export const isUsable = (record: ClipRecord): boolean =>
	record.passed || record.accepted !== undefined

/** The refusal on record, unless it is out of date or has been overruled. */
export function standingRefusal(
	...known: Parameters<typeof currentRecord>
): ClipRecord | null {
	const record = currentRecord(...known)
	return record && !isUsable(record) ? record : null
}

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
