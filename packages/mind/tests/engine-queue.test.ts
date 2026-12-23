import { describe, expect, it } from "vitest"
import { addDays } from "$src/dates"
import { replayLog } from "$src/engine/progress"
import { buildQueue } from "$src/engine/queue"
import type { CardType } from "$src/deck/exercise"
import type { Grade, LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { correctionOf, review, uuid } from "./helpers/log"

const TODAY = "2026-03-10"

/** The lesson as `type note-number`, in the order of the queue. */
const queued = (
	log: readonly LogEntry[],
	{ deck = deckOf(60), today = TODAY } = {},
): string[] =>
	buildQueue({ deck, progress: replayLog(log), today }).map(
		({ note, type }) => `${type} ${note.rank}`,
	)

const card = (
	type: CardType,
	note: number,
	daysAgo: number,
	grade: Grade = "good",
): LogEntry =>
	review(addDays(TODAY, -daysAgo), { note: `note-${note}`, type, grade })

const range = (from: number, to: number): number[] =>
	Array.from({ length: to - from + 1 }, (_, index) => from + index)

/** Passed once `daysAgo`: due two days later. */
const passed = (type: CardType, from: number, to: number, daysAgo: number) =>
	range(from, to).map((note) => card(type, note, daysAgo))

const names = (type: CardType, from: number, to: number): string[] =>
	range(from, to).map((note) => `${type} ${note}`)

const countOf = (queue: string[], type: CardType): number =>
	queue.filter((name) => name.startsWith(type)).length

/** Known for good: every type passed recently, so nothing is due or new. */
const mastered = (from: number, to: number): LogEntry[] => [
	...passed("listen", from, to, 1),
	...passed("write", from, to, 1),
	...passed("cloze", from, to, 1),
]

describe("a lesson's new cards", () => {
	it("are the ten most useful notes, heard, on the first day", () => {
		expect(queued([])).toEqual(names("listen", 1, 10))
	})

	it("follow the rank, whatever the order of the deck", () => {
		const deck = deckOf(3)
		const shuffled = { ...deck, notes: deck.notes.toReversed() }
		expect(queued([], { deck: shuffled })).toEqual(names("listen", 1, 3))
	})

	it("open writing the day after listening was passed, not before", () => {
		const deck = deckOf(1)
		const log = [card("listen", 1, 0)]
		expect(queued(log, { deck })).toEqual([])
		expect(queued(log, { deck, today: addDays(TODAY, 1) })).toEqual(["write 1"])
	})

	it("open the sentence the day after writing was passed", () => {
		const deck = deckOf(1)
		const log = [card("listen", 1, 1), card("write", 1, 0)]
		expect(queued(log, { deck })).toEqual([])
		expect(queued(log, { deck, today: addDays(TODAY, 1) })).not.toContain(
			"write 1",
		)
		const known = [card("listen", 1, 4), card("listen", 1, 1)]
		expect(queued([...known, card("write", 1, 1)], { deck })).toEqual([
			"cloze 1",
		])
	})

	it("wait for a pass, a failure opens nothing", () => {
		const deck = deckOf(1)
		const failed = card("listen", 1, 1, "again")
		expect(queued([failed], { deck })).toEqual(["listen 1"])
		const corrected = review(addDays(TODAY, -1), {
			id: uuid(1),
			note: "note-1",
			type: "write",
			grade: "again",
		})
		const log = [card("listen", 1, 1), corrected]
		expect(queued(log, { deck })).toEqual(["write 1"])
		expect(queued([...log, correctionOf(corrected.id)], { deck })).toEqual([
			"cloze 1",
		])
	})

	it("stay closed when flying west brings the day before the pass", () => {
		const log = [card("listen", 1, 0)]
		const yesterday = addDays(TODAY, -1)
		expect(queued(log, { deck: deckOf(1), today: yesterday })).toEqual([])
	})

	it("cycle through sentence, writing, listening, by rank in each", () => {
		const log = [
			...passed("listen", 1, 5, 1),
			...passed("write", 1, 5, 1),
			...passed("listen", 6, 10, 1),
		]
		expect(queued(log)).toEqual([
			"cloze 1",
			"write 6",
			"listen 11",
			"cloze 2",
			"write 7",
			"listen 12",
			"cloze 3",
			"write 8",
			"listen 13",
			"cloze 4",
		])
	})

	it("use the whole budget when a type runs out", () => {
		const log = passed("listen", 1, 2, 1)
		expect(queued(log)).toEqual([
			"write 1",
			"listen 3",
			"write 2",
			...names("listen", 4, 10),
		])
	})
})

describe("due cards", () => {
	it("come first, most overdue first across the types", () => {
		const log = [
			card("listen", 1, 3),
			card("listen", 2, 3),
			card("write", 2, 9),
			card("listen", 3, 5),
		]
		expect(queued(log).slice(0, 4)).toEqual([
			"write 2",
			"listen 3",
			"listen 1",
			"listen 4",
		])
	})

	it("wait for their day", () => {
		const deck = deckOf(1)
		const log = [...mastered(1, 1)]
		expect(queued(log, { deck })).toEqual([])
		expect(queued(log, { deck, today: addDays(TODAY, 1) })).toHaveLength(1)
	})

	it("never bring two cards of one note into a lesson", () => {
		const log = [
			card("listen", 1, 5),
			card("write", 1, 4),
			card("cloze", 1, 6),
			card("listen", 2, 5),
		]
		const deck = deckOf(2)
		// Note 2 has a card due, so its writing card waits as well.
		expect(queued(log, { deck })).toEqual(["cloze 1", "listen 2"])

		const played = [...log, card("cloze", 1, 0), card("listen", 2, 0)]
		expect(queued(played, { deck })).toEqual([])
		expect(queued(played, { deck, today: addDays(TODAY, 1) })).toEqual([
			"listen 1",
			"write 2",
		])
	})
})

describe("the daily limits", () => {
	it("let new cards only into the room that reviews leave", () => {
		const queue = queued(passed("listen", 1, 25, 5))
		expect(queue).toEqual([
			...names("listen", 1, 25),
			...names("listen", 26, 30),
		])
	})

	it("cut a backlog at thirty cards, all types together", () => {
		const log = [
			...passed("listen", 1, 20, 5),
			...passed("write", 21, 40, 5),
			...passed("listen", 21, 40, 1),
		]
		const queue = queued(log)
		expect(queue).toHaveLength(30)
		expect(countOf(queue, "listen")).toBe(20)
		expect(countOf(queue, "write")).toBe(10)
	})

	it("keep the most overdue of a backlog, whatever their rank", () => {
		const log = [...passed("listen", 1, 10, 3), ...passed("listen", 11, 40, 5)]
		const kept = queued(log)
		expect(kept).toHaveLength(30)
		expect(new Set(kept)).toEqual(new Set(names("listen", 11, 40)))
	})

	it("count what was already done today", () => {
		const log = [...passed("listen", 1, 40, 5), ...passed("listen", 1, 12, 0)]
		expect(queued(log)).toEqual(names("listen", 13, 30))
		expect(queued(passed("listen", 1, 10, 0))).toEqual([])
	})

	it("count cards, not attempts", () => {
		const attempts = (["again", "again", "good"] as const).map((grade, index) =>
			review(TODAY, {
				note: "note-1",
				type: "listen",
				grade,
				at: `${TODAY}T12:0${index}:00.000Z`,
			}),
		)
		expect(queued(attempts)).toEqual(names("listen", 2, 10))
	})

	it("start afresh the next day", () => {
		const log = mastered(1, 10).map((entry): LogEntry => ({
			...entry,
			day: TODAY,
			at: `${TODAY}T12:00:00Z`,
		}))
		expect(queued(log)).toEqual([])
		expect(queued(log, { today: addDays(TODAY, 1) })).toEqual(
			names("listen", 11, 20),
		)
	})
})

describe("an interrupted lesson", () => {
	const log = [
		...passed("listen", 1, 12, 5),
		...passed("listen", 13, 20, 1),
		...passed("write", 13, 16, 1),
	]

	it("resumes with exactly the cards it had left, whatever was played", () => {
		const whole = queued(log)
		expect(whole).toHaveLength(22)
		const isNew = (name: string) => whole.indexOf(name) >= 12
		const selections: ((name: string) => boolean)[] = [
			(name) => whole.indexOf(name) % 3 === 0,
			(name) => isNew(name) && name.startsWith("listen"),
			(name) => isNew(name) && !name.startsWith("listen"),
			(name) => !isNew(name),
		]
		for (const isPlayed of selections) {
			const played = whole.filter(isPlayed)
			const entries = played.map((name) => {
				const [type, note] = name.split(" ")
				return card(type as CardType, Number(note), 0)
			})
			expect(queued([...log, ...entries]).toSorted()).toEqual(
				whole.filter((name) => !played.includes(name)).toSorted(),
			)
		}
	})

	it("brings back a card failed today, without using the limit again", () => {
		const failed = review(TODAY, {
			id: uuid(1),
			note: "note-1",
			type: "listen",
			grade: "again",
		})
		const full = [
			...passed("listen", 1, 40, 5),
			...passed("listen", 2, 30, 0),
			failed,
		]
		expect(queued(full)).toEqual(["listen 1"])
		expect(queued([...full, card("listen", 1, 0)])).toEqual([])
	})
})

describe("several packs", () => {
	const finnish = deckOf(60)
	const swedish = deckOf(60, {}, "sv")
	const inSwedish = (log: readonly LogEntry[]): LogEntry[] =>
		log.map((entry) =>
			entry.kind === "review" ? { ...entry, deck: "sv" } : entry,
		)

	it("each have their own cards and their own limits", () => {
		const log = [
			...inSwedish(passed("listen", 1, 40, 5)),
			...inSwedish(passed("listen", 1, 30, 0)),
		]
		expect(queued(log, { deck: swedish })).toEqual([])
		expect(queued(log, { deck: finnish })).toEqual(names("listen", 1, 10))
	})

	it("ignore a note that left the deck", () => {
		expect(queued([card("listen", 99, 5)])).toEqual(names("listen", 1, 10))
	})
})
