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
	it("are the twenty most useful notes, heard, on the first day", () => {
		expect(queued([])).toEqual(names("listen", 1, 20))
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
		expect(queued(log).slice(0, 10)).toEqual([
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

	it("are twenty at most, the other types filling in when one runs out", () => {
		const log = passed("listen", 1, 2, 1)
		expect(queued(log)).toEqual([
			"write 1",
			"listen 3",
			"write 2",
			...names("listen", 4, 20),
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

describe("the day's cards", () => {
	// Heard before, a word alone is expected to take 14 s and a bit: 85 of
	// them fill exactly the 20 minutes a lesson is sized for.
	const FULL_LESSON = 85

	it("stop where the lesson is expected to be long enough", () => {
		const queue = queued(passed("listen", 1, 100, 5), { deck: deckOf(100) })
		expect(queue).toEqual(names("listen", 1, FULL_LESSON))
	})

	it("keep the most overdue of a backlog, whatever their rank", () => {
		const log = [...passed("listen", 1, 10, 3), ...passed("listen", 11, 100, 5)]
		const kept = queued(log, { deck: deckOf(100) })
		expect(new Set(kept)).toEqual(new Set(names("listen", 11, 95)))
	})

	it("let new cards only into the time that reviews leave", () => {
		const queue = queued(passed("listen", 1, 83, 5), { deck: deckOf(100) })
		expect(queue).toEqual([...names("listen", 1, 83), "listen 84"])
	})

	it("count a sentence to listen to for the time it takes", () => {
		// Heard right twice as the word alone: the next review plays a sentence.
		const log = [...passed("listen", 1, 50, 60), ...passed("listen", 1, 50, 40)]
		const words = queued(log, { deck: deckOf(50) })
		const sentences = queued(log, { deck: deckOf(50, { listen: [1, 3] }) })
		expect(countOf(words, "listen")).toBe(50)
		expect(countOf(sentences, "listen")).toBe(44)
	})

	it("count a sentence to write for the time it takes", () => {
		// The gap filled twice: the next review asks for the whole sentence.
		const log = [...passed("cloze", 1, 60, 60), ...passed("cloze", 1, 60, 40)]
		const gaps = queued(log, { deck: deckOf(60) })
		const sentences = queued(log, { deck: deckOf(60, { whole: [3] }) })
		expect(countOf(gaps, "cloze")).toBe(60)
		expect(countOf(sentences, "cloze")).toBe(37)
	})

	it("are not chosen again once the day has begun", () => {
		const log = [...passed("listen", 1, 40, 5), ...passed("listen", 1, 12, 0)]
		expect(queued(log)).toEqual(names("listen", 13, 60))
		expect(queued(passed("listen", 1, 12, 0))).toEqual(names("listen", 13, 20))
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
		expect(queued(attempts)).toEqual(names("listen", 2, 20))
	})

	it("start afresh the next day", () => {
		const log = passed("listen", 1, 20, 0)
		expect(queued(log)).toEqual([])
		const tomorrow = queued(log, { today: addDays(TODAY, 1) })
		expect(tomorrow).toHaveLength(20)
		expect(new Set(tomorrow)).toEqual(
			new Set([...names("write", 1, 10), ...names("listen", 21, 30)]),
		)
	})
})

describe("an answer", () => {
	const deck = deckOf(100)
	const log = [
		...passed("listen", 1, 30, 5),
		...passed("listen", 31, 40, 1),
		...passed("write", 31, 36, 1),
	]
	const whole = queued(log, { deck })
	const noon = Date.parse(`${TODAY}T12:00:00.000Z`)
	let answers = 0
	const answered = (name: string, grade: Grade = "good"): LogEntry => {
		const [type, note] = name.split(" ")
		return review(TODAY, {
			note: `note-${note}`,
			type: type as CardType,
			grade,
			ms: 9000,
			at: new Date(noon + answers++ * 1000).toISOString(),
		})
	}

	it("never changes the cards of the day, only how many are left", () => {
		expect(whole).toHaveLength(50)
		const today: LogEntry[] = []
		const passedToday: string[] = []
		for (const [index, name] of whole.entries()) {
			if (index % 4 === 0) {
				today.push(answered(name, "again"))
				expect(queued([...log, ...today], { deck }).toSorted()).toEqual(
					whole.filter((card) => !passedToday.includes(card)).toSorted(),
				)
			}
			today.push(answered(name))
			passedToday.push(name)
			expect(queued([...log, ...today], { deck }).toSorted()).toEqual(
				whole.filter((card) => !passedToday.includes(card)).toSorted(),
			)
		}
		expect(queued([...log, ...today], { deck })).toEqual([])
	})

	it("leaves the lesson as it was, whatever part of it was played", () => {
		const isNew = (name: string) => whole.indexOf(name) >= 30
		const selections: ((name: string) => boolean)[] = [
			(name) => whole.indexOf(name) % 3 === 0,
			(name) => isNew(name) && name.startsWith("listen"),
			(name) => isNew(name) && !name.startsWith("listen"),
			(name) => !isNew(name),
		]
		for (const isPlayed of selections) {
			const played = whole.filter(isPlayed)
			const entries = played.map((name) => answered(name))
			expect(queued([...log, ...entries], { deck }).toSorted()).toEqual(
				whole.filter((name) => !played.includes(name)).toSorted(),
			)
		}
	})

	it("that was wrong brings its card back until it is passed", () => {
		const missed = [...log, answered("listen 1", "again")]
		expect(queued(missed, { deck })).toEqual([
			...whole.slice(1, 30),
			"listen 1",
			...whole.slice(30),
		])
		const passedSince = [...missed, answered("listen 1")]
		expect(queued(passedSince, { deck })).not.toContain("listen 1")
		expect(queued(passedSince, { deck })).toHaveLength(whole.length - 1)
	})

	it("given elsewhere to a card the day left out adds nothing", () => {
		const backlog = passed("listen", 1, 100, 5)
		const kept = queued(backlog, { deck })
		expect(kept).not.toContain("listen 90")
		// An older client keeps its own count of thirty cards.
		const elsewhere = [...backlog, answered("listen 90")]
		expect(queued(elsewhere, { deck })).toEqual(kept)
		const missed = [...backlog, answered("listen 90", "again")]
		expect(queued(missed, { deck }).toSorted()).toEqual(
			[...kept, "listen 90"].toSorted(),
		)
	})

	it("of an earlier day that arrives late is planned around", () => {
		const today = whole.slice(0, 3).map((name) => answered(name))
		const late = passed("listen", 4, 6, 1)
		const queue = queued([...log, ...today, ...late], { deck })
		// Nothing answered today is asked again, nor what was done yesterday.
		for (const name of names("listen", 1, 6)) expect(queue).not.toContain(name)
		expect(queue).toEqual(expect.arrayContaining(names("listen", 7, 30)))
	})

	it("dated ahead by a clock that runs fast waits for its day", () => {
		const ahead = addDays(TODAY, 30)
		const missed = review(ahead, {
			note: "note-1",
			type: "listen",
			grade: "again",
		})
		// Asked today, it would come back at every visit until that day.
		expect(queued([missed])).toEqual(names("listen", 2, 21))
		expect(queued([missed], { today: ahead })).toContain("listen 1")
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
		expect(queued(log, { deck: swedish })).toEqual(names("listen", 31, 60))
		expect(queued(log, { deck: finnish })).toEqual(names("listen", 1, 20))
	})

	it("ignore a note that left the deck", () => {
		expect(queued([card("listen", 99, 5)])).toEqual(names("listen", 1, 20))
	})
})
