import { describe, expect, it } from "vitest"
import { addDays } from "$src/dates"
import { replayLog } from "$src/engine/progress"
import { buildQueue } from "$src/engine/queue"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { correctionOf, review, uuid } from "./helpers/log"

const TODAY = "2026-03-10"

const queued = (log: LogEntry[], deck = deckOf(60), today = TODAY): string[] =>
	buildQueue({ deck, progress: replayLog(log), type: "write", today }).map(
		({ note }) => note.id,
	)

/** One review of each of `note-from`…`note-to`, `daysAgo` before today. */
const reviewed = (from: number, to: number, daysAgo: number): LogEntry[] =>
	Array.from({ length: to - from + 1 }, (_, index) =>
		review(addDays(TODAY, -daysAgo), { note: `note-${from + index}` }),
	)

const names = (from: number, to: number): string[] =>
	Array.from({ length: to - from + 1 }, (_, index) => `note-${from + index}`)

describe("buildQueue", () => {
	it("starts an empty log with the ten most useful notes", () => {
		expect(queued([])).toEqual(names(1, 10))
	})

	it("introduces notes by rank, whatever their order in the deck", () => {
		const deck = deckOf(3)
		const shuffled = { ...deck, notes: deck.notes.toReversed() }
		expect(queued([], shuffled)).toEqual(names(1, 3))
	})

	it("puts due cards first, most overdue first, then new ones", () => {
		// Passed once, a card is due two days later.
		const log = [...reviewed(1, 1, 2), ...reviewed(2, 2, 9)]
		expect(queued(log)).toEqual(["note-2", "note-1", ...names(3, 12)])
	})

	it("leaves out a card until its day comes", () => {
		const log = reviewed(1, 1, 1)
		expect(queued(log, deckOf(1))).toEqual([])
		expect(queued(log, deckOf(1), addDays(TODAY, 1))).toEqual(["note-1"])
	})

	it("only lets new cards into the room that reviews leave", () => {
		expect(queued(reviewed(1, 25, 5))).toEqual([
			...names(1, 25),
			...names(26, 30),
		])
	})

	it("cuts a backlog at thirty cards, new ones excluded", () => {
		expect(queued(reviewed(1, 40, 5))).toEqual(names(1, 30))
	})

	it("counts what was already done today", () => {
		const due = reviewed(1, 40, 5)
		const doneToday = reviewed(1, 12, 0)
		expect(queued([...due, ...doneToday])).toEqual(names(13, 30))
	})

	it("counts new cards already met today", () => {
		expect(queued(reviewed(1, 4, 0))).toEqual(names(5, 10))
		expect(queued(reviewed(1, 10, 0))).toEqual([])
	})

	it("starts afresh the next day", () => {
		const log = reviewed(1, 10, 0)
		expect(queued(log, deckOf(60), addDays(TODAY, 1))).toEqual(names(11, 20))
	})

	it("counts cards, not attempts", () => {
		const attempts = (["again", "again", "good"] as const).map((grade, index) =>
			review(TODAY, {
				note: "note-1",
				grade,
				at: `${TODAY}T12:0${index}:00.000Z`,
			}),
		)
		expect(queued(attempts)).toEqual(names(2, 10))
	})

	it("brings back a card failed in an interrupted lesson, within the limit", () => {
		const failed = review(TODAY, {
			id: uuid(1),
			note: "note-1",
			grade: "again",
		})
		const log = [...reviewed(1, 40, 5), ...reviewed(2, 30, 0), failed]
		expect(queued(log)).toEqual(["note-1"])
		expect(queued([...log, correctionOf(failed.id)])).toEqual([])
	})

	it("ignores other types, other decks and notes that left the deck", () => {
		const log = [
			...reviewed(1, 1, 5).map((entry) => ({ ...entry, type: "listen" })),
			...reviewed(1, 1, 5).map((entry) => ({ ...entry, deck: "sv" })),
			...reviewed(99, 99, 5),
		] as LogEntry[]
		expect(queued(log)).toEqual(names(1, 10))
	})
})
