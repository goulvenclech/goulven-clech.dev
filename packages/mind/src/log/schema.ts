import { z } from "zod"
import { isDateString } from "$src/dates"
import { CARD_TYPES } from "$src/deck/exercise"

/**
 * The review log is the only runtime state: FSRS tracks, queues and the
 * flame are all recomputed from it. Entries are written once; the sync
 * backend stores them as opaque JSON, so this schema is the gate.
 */
export const LOG_SCHEMA_VERSION = 1

const slug = z
	.string()
	.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
	.max(64)
const dateString = z.string().refine(isDateString, { error: "not a date" })

const entryBase = {
	schemaVersion: z.literal(LOG_SCHEMA_VERSION),
	/** Client-generated identity; cross-device sync unions entries by it. */
	id: z.uuid(),
	/** When it happened. Replay orders by `at`, then `id`. */
	at: z.iso.datetime(),
	/** The device's calendar day at that instant, fixed at write time. */
	day: dateString,
}

export const GRADES = ["again", "good"] as const
export type Grade = (typeof GRADES)[number]

export const reviewEntrySchema = z.strictObject({
	kind: z.literal("review"),
	...entryBase,
	deck: slug,
	note: slug,
	type: z.enum(CARD_TYPES),
	/** Which of the note's exercises was shown. */
	variant: z.string().min(1).max(64),
	grade: z.enum(GRADES),
	// Bounded so client-valid always implies acceptable to the sync gate.
	/** What was typed: the answer of a typed card, what was heard on a listen card. */
	answer: z.string().max(200).optional(),
	/** Time from prompt to answer. */
	ms: z.number().int().nonnegative().max(3_600_000).optional(),
})

/**
 * "I was right": a strict comparison refused an answer the learner stands
 * by. The log is append-only, so the review is not rewritten; readers see
 * it as passed.
 */
export const correctionEntrySchema = z.strictObject({
	kind: z.literal("correction"),
	...entryBase,
	corrects: z.uuid(),
	grade: z.literal("good"),
})

export const logEntrySchema = z.discriminatedUnion("kind", [
	reviewEntrySchema,
	correctionEntrySchema,
])

export type ReviewEntry = z.infer<typeof reviewEntrySchema>
export type CorrectionEntry = z.infer<typeof correctionEntrySchema>
export type LogEntry = z.infer<typeof logEntrySchema>

/**
 * Bump whenever `logEntrySchema` starts accepting more than it did: a stale
 * client drops entries it cannot parse while still advancing its pull
 * cursor, so updated code must re-pull from scratch.
 *
 * 2: the card types of the geography pack.
 */
export const LOG_WIRE_VERSION = 2
