import { describe, expect, it } from "vitest"
import { homeSummary, replayLog, startSession } from "$src/engine"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { review } from "./helpers/log"

const TODAY = "2026-03-10"
const deck = deckOf(12)

const summarise = (log: LogEntry[], today = TODAY) =>
	homeSummary({ deck, progress: replayLog(log), today })

const doneToday = (count: number): LogEntry[] =>
	Array.from({ length: count }, (_, index) =>
		review(TODAY, { note: `note-${index + 1}`, type: "listen" }),
	)

describe("homeSummary", () => {
	it("describes a first visit", () => {
		const lesson = { cardsLeft: 10, done: false, daysSinceLesson: null }
		expect(summarise([])).toEqual({
			flame: { state: "out", streak: 0 },
			lessons: [
				{ type: "listen", ...lesson },
				{ type: "write", ...lesson },
				{ type: "cloze", ...lesson },
			],
		})
	})

	it("tells a finished type from one under way and one not started", () => {
		const log = [
			...doneToday(10),
			review("2026-03-08", { note: "note-1", type: "write" }),
		]
		expect(summarise(log)).toEqual({
			flame: { state: "full", streak: 2 },
			lessons: [
				{ type: "listen", cardsLeft: 0, done: true, daysSinceLesson: 0 },
				{ type: "write", cardsLeft: 11, done: false, daysSinceLesson: 2 },
				{
					type: "cloze",
					cardsLeft: 10,
					done: false,
					daysSinceLesson: null,
				},
			],
		})
		expect(summarise(doneToday(4)).lessons[0].cardsLeft).toBe(6)
	})

	it("is not done while a failed card waits for its pass", () => {
		const log = [
			...doneToday(9),
			review(TODAY, { note: "note-10", type: "listen", grade: "again" }),
		]
		expect(summarise(log).lessons[0]).toMatchObject({
			cardsLeft: 1,
			done: false,
		})
	})

	it("announces exactly the cards the session then shows", () => {
		const progress = replayLog(doneToday(3))
		const { lessons } = homeSummary({ deck, progress, today: TODAY })
		for (const { type, cardsLeft } of lessons)
			expect(startSession({ deck, progress, type, today: TODAY }).total).toBe(
				cardsLeft,
			)
	})
})
