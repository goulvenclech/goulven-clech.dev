import { describe, expect, it } from "vitest"
import { logEntrySchema } from "$src/log/schema"

const review = {
	kind: "review",
	schemaVersion: 1,
	id: "0b0e7a52-6b1c-4c58-9d0e-0d7d3f3c2a11",
	at: "2026-12-23T08:15:00.000Z",
	day: "2026-12-23",
	deck: "fi",
	note: "kauppa",
	type: "cloze",
	variant: "s1",
	grade: "again",
	answer: "kauppassa",
	ms: 5400,
}

const correction = {
	kind: "correction",
	schemaVersion: 1,
	id: "7c1f1c0e-2f0b-4b6e-8a53-5a8a1c0f9d22",
	at: "2026-12-23T08:15:04.000Z",
	day: "2026-12-23",
	corrects: review.id,
	grade: "good",
}

describe("logEntrySchema", () => {
	it("accepts a review and a correction", () => {
		expect(logEntrySchema.safeParse(review).success).toBe(true)
		expect(logEntrySchema.safeParse(correction).success).toBe(true)
	})

	it("accepts a self-graded review without a typed answer", () => {
		const { answer: _answer, ms: _ms, ...listen } = review
		expect(
			logEntrySchema.safeParse({ ...listen, type: "listen" }).success,
		).toBe(true)
	})

	it.each([
		["an unknown card type", { ...review, type: "speak" }],
		["an unknown grade", { ...review, grade: "easy" }],
		["a day that does not exist", { ...review, day: "2026-02-30" }],
		["an instant without a zone", { ...review, at: "2026-12-23T08:15:00" }],
		["a note id that is not a slug", { ...review, note: "Kauppa!" }],
		["an unknown field", { ...review, extra: true }],
		["a correction that fails the review", { ...correction, grade: "again" }],
	])("refuses %s", (_case, entry) => {
		expect(logEntrySchema.safeParse(entry).success).toBe(false)
	})
})
