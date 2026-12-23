import type { CardType } from "$src/deck/exercise"
import {
	LOG_SCHEMA_VERSION,
	type CorrectionEntry,
	type Grade,
	type ReviewEntry,
} from "$src/log/schema"

/** A readable, valid entry id: `uuid(7)` is always the same one. */
export const uuid = (index: number): string =>
	`00000000-0000-4000-8000-${String(index).padStart(12, "0")}`

let nextId = 1_000_000

/** A review at noon UTC of `day` unless `at` says otherwise. */
export function review(
	day: string,
	overrides: Partial<Omit<ReviewEntry, "kind" | "schemaVersion" | "day">> = {},
): ReviewEntry {
	return {
		kind: "review",
		schemaVersion: LOG_SCHEMA_VERSION,
		id: uuid(nextId++),
		at: `${day}T12:00:00.000Z`,
		day,
		deck: "fi",
		note: "kauppa",
		type: "write" satisfies CardType,
		variant: "v1",
		grade: "good" satisfies Grade,
		...overrides,
	}
}

export function correctionOf(
	target: string,
	overrides: Partial<Pick<CorrectionEntry, "id" | "at" | "day">> = {},
): CorrectionEntry {
	return {
		kind: "correction",
		schemaVersion: LOG_SCHEMA_VERSION,
		id: uuid(nextId++),
		at: "2026-01-01T12:00:05.000Z",
		day: "2026-01-01",
		corrects: target,
		grade: "good",
		...overrides,
	}
}
