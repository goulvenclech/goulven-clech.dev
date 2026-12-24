import { describe, expect, it } from "vitest"
import { homeSummary, replayLog, startSession } from "$src/engine"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { review } from "./helpers/log"

const TODAY = "2026-03-10"
const finnish = deckOf(12)
const swedish = deckOf(12, {}, "sv")
const decks = [finnish, swedish]

const summarise = (log: LogEntry[]) =>
	homeSummary({ decks, progress: replayLog(log), today: TODAY })

/** The first `count` notes of a pack, heard today. */
const heardToday = (count: number, deck = "fi"): LogEntry[] =>
	Array.from({ length: count }, (_, index) =>
		review(TODAY, { deck, note: `note-${index + 1}`, type: "listen" }),
	)

describe("homeSummary", () => {
	it("describes a first visit", () => {
		const lesson = { cardsLeft: 12, done: false, daysSinceLesson: null }
		expect(summarise([])).toEqual({
			flame: { state: "out", streak: 0 },
			lessons: [
				{ deck: "fi", ...lesson },
				{ deck: "sv", ...lesson },
			],
		})
	})

	it("keeps packs apart, under one flame", () => {
		const log = [
			...heardToday(12, "sv"),
			review("2026-03-09", { note: "note-1", type: "listen" }),
		]
		expect(summarise(log)).toEqual({
			flame: { state: "full", streak: 2 },
			lessons: [
				{ deck: "fi", cardsLeft: 12, done: false, daysSinceLesson: 1 },
				{ deck: "sv", cardsLeft: 0, done: true, daysSinceLesson: 0 },
			],
		})
	})

	it("counts down during the lesson", () => {
		expect(summarise(heardToday(4)).lessons[0].cardsLeft).toBe(8)
	})

	it("is not done while a failed card waits for its pass", () => {
		const log = [
			...heardToday(11),
			review(TODAY, { note: "note-12", type: "listen", grade: "again" }),
		]
		expect(summarise(log).lessons[0]).toMatchObject({
			cardsLeft: 1,
			done: false,
		})
	})

	it("announces exactly the cards the lesson then shows", () => {
		const progress = replayLog(heardToday(3))
		const { lessons } = homeSummary({ decks, progress, today: TODAY })
		expect(
			decks.map((deck) => startSession({ deck, progress, today: TODAY }).total),
		).toEqual(lessons.map(({ cardsLeft }) => cardsLeft))
	})
})
