import { describe, expect, it } from "vitest"
import { addDays } from "$src/dates"
import { expectedSeconds, paceOf } from "$src/engine/pace"
import { atDayStart, cardKey, replayLog } from "$src/engine/progress"
import { buildQueue } from "$src/engine/queue"
import type { CardType } from "$src/deck/exercise"
import type { Grade, LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { review } from "./helpers/log"

const TODAY = "2026-03-10"
const deck = deckOf(200, { listen: [1, 3], grown: [3] })
const CARDS = 40
/** What a word heard before is expected to take, its misses included. */
const WORD = expectedSeconds({
	type: "listen",
	isNew: false,
	isPresented: false,
	isSentence: false,
	words: 1,
})

const pace = (log: readonly LogEntry[], today = TODAY): number =>
	paceOf(replayLog(log), deck, today)

const cardsToday = (log: readonly LogEntry[]): number =>
	buildQueue({ deck, progress: replayLog(log), today: TODAY }).length

/**
 * Every word heard long ago: no later lesson finds one new, and those that no
 * lesson reviews are a backlog larger than a day can take.
 */
const learnt = Array.from({ length: deck.notes.length }, (_, index) =>
	review("2025-01-01", { note: `note-${index + 1}`, type: "listen" }),
)

/** A lesson of the first forty words `daysAgo`, an answer every `seconds`. */
function lesson(
	daysAgo: number,
	seconds: number,
	{
		pauseAfter = -1,
		heldOn = -1,
		missed = -1,
		variant = "v1",
		type = "listen" as CardType,
	} = {},
): LogEntry[] {
	const day = addDays(TODAY, -daysAgo)
	let at = Date.parse(`${day}T18:00:00.000Z`)
	const answer = (index: number, grade: Grade = "good"): LogEntry => {
		const held = index === heldOn
		at += (held || index === pauseAfter + 1 ? 1800 : seconds) * 1000
		return review(day, {
			note: `note-${index + 1}`,
			type,
			variant,
			grade,
			ms: (held ? 1800 : seconds) * 1000,
			at: new Date(at).toISOString(),
		})
	}
	const cards = Array.from({ length: CARDS }, (_, index) =>
		answer(index, index === missed ? "again" : "good"),
	)
	return missed === -1 ? cards : [...cards, answer(missed)]
}

const lessons = (count: number, seconds: number, from = 1): LogEntry[] =>
	Array.from({ length: count }, (_, index) =>
		lesson(from + index, seconds),
	).flat()

describe("the learner's pace", () => {
	it("is the assumed one before any lesson", () => {
		expect(pace([])).toBe(1)
	})

	it("is 1 for lessons at the assumed seconds", () => {
		expect(pace([...learnt, ...lessons(14, WORD)])).toBeCloseTo(1, 5)
	})

	it("follows a slower and a faster learner", () => {
		expect(pace([...learnt, ...lessons(14, WORD * 1.5)])).toBeCloseTo(1.46, 2)
		expect(pace([...learnt, ...lessons(14, WORD * 0.7)])).toBeCloseTo(0.72, 2)
	})

	it("stays near the assumed one while lessons are few", () => {
		const one = pace([...learnt, ...lessons(1, WORD * 1.5)])
		const five = pace([...learnt, ...lessons(5, WORD * 1.5)])
		expect(one).toBeGreaterThan(1.2)
		expect(one).toBeLessThan(five)
		expect(five).toBeLessThan(1.45)
	})

	it("stays between half and twice the assumed one", () => {
		expect(pace([...learnt, ...lessons(14, WORD * 10)])).toBe(2)
		expect(pace([...learnt, ...lessons(14, WORD / 10)])).toBe(0.5)
	})

	it("does not count a phone put down", () => {
		const steady = [...learnt, ...lessons(13, WORD, 2), ...lesson(1, WORD)]
		const paused = [
			...learnt,
			...lessons(13, WORD, 2),
			...lesson(1, WORD, { pauseAfter: 10 }),
		]
		expect(pace(paused)).toBeCloseTo(pace(steady), 5)
	})

	it("does not count a phone put down on a card either", () => {
		const steady = [...learnt, ...lessons(14, WORD)]
		const held = [
			...learnt,
			...lessons(13, WORD, 2),
			...lesson(1, WORD, { heldOn: 10 }),
		]
		expect(pace(held)).toBeGreaterThan(pace(steady))
		expect(pace(held)).toBeLessThan(pace(steady) + 0.02)
	})

	it("expects a new word to take the time of its first look", () => {
		const first = expectedSeconds({
			type: "listen",
			isNew: true,
			isPresented: true,
			isSentence: false,
			words: 1,
		})
		expect(pace(lesson(1, first))).toBeCloseTo(1, 5)
	})

	it("counts the time of a card that comes back, expected once", () => {
		const everyDay = Array.from({ length: 14 }, (_, index) =>
			lesson(1 + index, WORD, { missed: 3 }),
		).flat()
		// 41 answers a day where 40 cards were expected.
		expect(pace([...learnt, ...everyDay])).toBeCloseTo(1.023, 3)
	})

	it("reads the last fourteen lesson days, however far apart", () => {
		const old = lessons(5, WORD * 2, 60)
		const recent = Array.from({ length: 14 }, (_, index) =>
			lesson(1 + index * 3, WORD),
		).flat()
		expect(pace([...learnt, ...old, ...recent])).toBeCloseTo(1, 5)
	})

	it("expects a sentence to take longer than its word", () => {
		const words = pace([...learnt, ...lessons(14, WORD)])
		const sentences = pace([
			...learnt,
			...Array.from({ length: 14 }, (_, index) =>
				lesson(1 + index, WORD, { variant: "v2" }),
			).flat(),
		])
		expect(sentences).toBeLessThan(words)
	})

	it("expects each word more in a blank to take longer, an old sentence as four", () => {
		const written = (variant: string) =>
			pace(
				Array.from({ length: 14 }, (_, index) =>
					lesson(1 + index, WORD, { type: "cloze", variant }),
				).flat(),
			)
		expect(written("v1.0-1")).toBeLessThan(written("v1"))
		expect(written("v1.0-2")).toBeLessThan(written("v1.0-1"))
		for (const old of ["words.v1", "whole.v1"])
			expect(written(old)).toBe(written("v1.0-3"))
	})

	it("reads the gaps of a stored log the same once their blanks grow", () => {
		const gaps = Array.from({ length: 14 }, (_, index) =>
			lesson(1 + index, WORD * 1.3, { type: "cloze" }),
		).flat()
		const before = paceOf(
			replayLog(gaps),
			deckOf(200, { listen: [1, 3] }),
			TODAY,
		)
		expect(pace(gaps)).toBe(before)
		expect(before).toBeGreaterThan(1)
	})

	it("leaves out a lesson whose answers have no time", () => {
		const untimed = lesson(1, WORD * 2).map((entry) => ({
			...entry,
			ms: undefined,
		}))
		expect(pace([...learnt, ...untimed])).toBe(1)
	})

	it("reads another pack's lessons apart", () => {
		const swedish = lessons(14, WORD * 2).map((entry) => ({
			...entry,
			deck: "sv",
		}))
		expect(pace([...learnt, ...swedish])).toBe(1)
	})

	it("does not move with today's answers", () => {
		const before = [...learnt, ...lessons(14, WORD)]
		const today = lesson(0, WORD * 3)
		expect(pace([...before, ...today])).toBe(pace(before))
	})
})

describe("the day's cards, at the learner's pace", () => {
	it("are fewer for a slower learner, more for a faster one", () => {
		const assumed = cardsToday([...learnt, ...lessons(14, WORD)])
		const slower = cardsToday([...learnt, ...lessons(14, WORD * 1.5)])
		const faster = cardsToday([...learnt, ...lessons(14, WORD * 0.7)])
		expect(slower).toBeLessThan(assumed * 0.8)
		expect(faster).toBeGreaterThan(assumed * 1.2)
	})

	it("move by a few cards after one slow lesson", () => {
		const steady = cardsToday([...learnt, ...lessons(14, WORD)])
		const oneSlowDay = cardsToday([
			...learnt,
			...lessons(13, WORD, 2),
			...lesson(1, WORD * 1.5),
		])
		expect(steady - oneSlowDay).toBeGreaterThan(0)
		expect(steady - oneSlowDay).toBeLessThanOrEqual(3)
	})
})

describe("a card as the day found it", () => {
	const key = cardKey("fi", "note-1", "listen")
	const track = (log: readonly LogEntry[]) =>
		replayLog(log).tracks.get(key) ?? null
	const heard = (daysAgo: number, grade: "good" | "again" = "good") =>
		review(addDays(TODAY, -daysAgo), { note: "note-1", type: "listen", grade })

	it("is new when all its reviews are of today", () => {
		expect(atDayStart(track([heard(0, "again"), heard(0)]), TODAY)).toBeNull()
	})

	it("is the card itself when nothing was answered today", () => {
		const card = track([heard(9), heard(5)])
		expect(atDayStart(card, TODAY)).toBe(card)
	})

	it("is the card without today's answers", () => {
		const yesterday = track([heard(9), heard(5)])!
		const { earlier, ...now } = track([
			heard(9),
			heard(5),
			heard(0, "again"),
			heard(0),
		])!
		expect(now.passes).toBe(3)
		expect(earlier).toEqual({ ...yesterday, earlier: undefined })
		const { earlier: _, ...found } = yesterday
		expect(atDayStart({ ...now, earlier }, TODAY)).toEqual(found)
	})

	it("is the card itself when its last review is dated ahead", () => {
		const card = track([heard(5), heard(-30)])
		expect(atDayStart(card, TODAY)).toBe(card)
	})
})
