import { describe, expect, it, vi } from "vitest"
import { clipOf, clipsOf, createLesson, SETTLE_MS } from "$src/client/lesson"
import { addDays } from "$src/dates"
import { finnishCards } from "$src/client/finnishCards"
import type { FinnishDeck } from "$src/deck/compiled"
import type { CardType } from "$src/deck/exercise"
import {
	continueSession,
	startSession,
	submitAnswer,
	type Progress,
	type Session,
} from "$src/engine"
import { replayLog } from "$src/engine/progress"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { review, uuid } from "./helpers/log"

const TODAY = "2026-03-10"
const YESTERDAY = "2026-03-09"

/** A lesson whose first card has been there long enough to take an answer. */
function lessonOf(progress: Progress, size?: number, deck?: FinnishDeck) {
	const opened = justOpened(progress, size, deck)
	opened.wait()
	return opened
}

/** On a clock that only moves when told to. */
function justOpened(progress: Progress, size = 1, deck = deckOf(size)) {
	let time = 0
	const entries: LogEntry[] = []
	const onChange = vi.fn()
	const lesson = createLesson({
		session: startSession({ deck, progress, today: TODAY }),
		judge: finnishCards(deck).judge,
		record: (entry) => void entries.push(entry),
		onChange,
		now: () => time,
		stamp: () => ({
			id: uuid(entries.length + 1),
			at: `${TODAY}T10:00:00.000Z`,
			day: TODAY,
		}),
	})
	const wait = (ms = SETTLE_MS) => (time += ms)
	return { lesson, entries, onChange, wait }
}

const nothing = replayLog([])
/** Everything before `type` was passed yesterday, so `type` opens today. */
const upTo = (type: CardType) =>
	replayLog(
		(["listen", "write"] as const)
			.slice(0, type === "write" ? 1 : 2)
			.map((passed) => review(YESTERDAY, { note: "note-1", type: passed })),
	)

describe("a listen card", () => {
	it("is shown, then heard, revealed and graded", () => {
		const { lesson, entries, wait } = lessonOf(nothing)
		expect(lesson.session.phase.kind).toBe("learn")
		lesson.next()
		expect(entries).toEqual([])
		expect(lesson.session.phase.kind).toBe("test")

		wait(1000)
		lesson.reveal()
		expect(lesson.side).toBe("answer")
		wait(500)
		lesson.grade("good")
		expect(entries).toMatchObject([{ type: "listen", grade: "good", ms: 1500 }])
		expect(lesson.session.phase.kind).toBe("done")
	})

	it("keeps what was heard, and grades on the meaning alone", () => {
		const { lesson, entries, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.reveal("  not the word ")
		expect(lesson.typed).toBe("not the word")
		expect(lesson.side).toBe("answer")
		wait()
		lesson.grade("good")
		expect(entries).toMatchObject([
			{ type: "listen", grade: "good", answer: "not the word" },
		])
	})

	it("takes nothing typed for an answer too", () => {
		const { lesson, entries, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.reveal("   ")
		wait()
		lesson.grade("again")
		expect(entries).toMatchObject([{ type: "listen", grade: "again" }])
		expect(entries[0]).not.toHaveProperty("answer")
	})

	it("forgets what was heard when the card returns", () => {
		const { lesson, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.reveal("tuli")
		wait()
		lesson.grade("again")
		expect(lesson.typed).toBe("")
		wait()
		lesson.reveal()
		expect(lesson.typed).toBe("")
	})

	it("can be read when its sound is missing", () => {
		const { lesson, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.readText()
		expect(lesson.side).toBe("text")
		wait()
		lesson.reveal()
		expect(lesson.side).toBe("answer")
	})

	it("cannot be graded before its answer shows", () => {
		const { lesson, entries, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.grade("good")
		expect(entries).toEqual([])
	})

	it("hides its answer again when it returns", () => {
		const { lesson, wait } = lessonOf(nothing)
		lesson.next()
		wait()
		lesson.reveal()
		wait()
		lesson.grade("again")
		expect(lesson.session.phase.kind).toBe("test")
		expect(lesson.side).toBe("sound")
	})
})

describe("a typed card", () => {
	it("shows the correction, then returns after a miss", () => {
		const { lesson, entries, wait } = lessonOf(upTo("write"))
		lesson.check(" note 1 ")
		expect(lesson.typed).toBe("note 1")
		expect(lesson.session.phase.kind).toBe("feedback")
		expect(entries).toMatchObject([
			{ type: "write", grade: "again", answer: "note 1" },
		])
		wait()
		lesson.next()
		expect(lesson.typed).toBe("")
		expect(lesson.session).toMatchObject({
			passed: 0,
			phase: { kind: "test" },
		})
	})

	it("logs an empty answer as a miss nobody can overrule", () => {
		const { lesson, entries, wait } = lessonOf(upTo("cloze"))
		lesson.check("  ")
		wait()
		lesson.overrule()
		expect(entries).toMatchObject([{ type: "cloze", grade: "again" }])
		expect(lesson.session.phase.kind).toBe("feedback")
	})

	it("takes « I was right » and moves on at once", () => {
		const { lesson, entries, wait } = lessonOf(upTo("write"))
		lesson.check("note1")
		wait()
		lesson.overrule()
		expect(entries).toMatchObject([
			{ kind: "review", grade: "again" },
			{ kind: "correction", corrects: uuid(1) },
		])
		expect(lesson.session.phase.kind).toBe("done")
	})
})

describe("double taps", () => {
	it("drops the second tap on the pack instead of missing the first card", () => {
		const { lesson, entries, wait } = justOpened(upTo("write"))
		lesson.check("")
		expect(entries).toEqual([])
		wait()
		lesson.check("")
		expect(entries).toHaveLength(1)
	})

	it("drops the second one instead of answering the next card", () => {
		const { lesson, entries, onChange, wait } = lessonOf(nothing, 2)
		lesson.next()
		lesson.next()
		expect(onChange).toHaveBeenCalledOnce()
		wait()
		lesson.next()
		wait()
		lesson.reveal()
		lesson.grade("good")
		expect(entries).toEqual([])
		wait()
		lesson.grade("good")
		lesson.reveal()
		expect(entries).toHaveLength(1)
		expect(lesson.side).toBe("sound")
	})
})

describe("a blank that has grown", () => {
	it("is read by the pack, not letter by letter", () => {
		const twice = [-90, -60].map((days) =>
			review(addDays(TODAY, days), { note: "note-1", type: "cloze" }),
		)
		const deck: FinnishDeck = {
			...deckOf(1, { grown: [3] }),
			judge: (typed) =>
				typed === "Minä olen note-1 nyt"
					? { verdict: "wording" }
					: { verdict: "open", why: "sentence" },
		}
		const { lesson, entries, wait } = lessonOf(replayLog(twice), 1, deck)
		lesson.check("Minä olen note-1 nyt")
		expect(entries).toMatchObject([
			{ variant: "v1.0-2", grade: "good", answer: "Minä olen note-1 nyt" },
		])
		wait()
		lesson.next()
		expect(lesson.session.phase.kind).toBe("done")
	})
})

describe("clips", () => {
	it("gives a question no sound before its answer", () => {
		const deck = deckOf(1)
		const session = startSession({
			deck: {
				...deck,
				exercises: (note, type) =>
					deck
						.exercises(note, type)
						.map((exercise) => ({ ...exercise, audio: "/note.m4a" })),
			},
			progress: upTo("write"),
			today: TODAY,
		})
		expect(clipOf(session)).toBeUndefined()
		expect(clipsOf(session)).toEqual(["/note.m4a"])
	})

	it("lists the word's clip with its sentence's: a miss brings the word back", () => {
		const deck = deckOf(1, { listen: [1, 3] })
		const twice = [-90, -60].map((days) =>
			review(addDays(TODAY, days), { note: "note-1", type: "listen" }),
		)
		const session = startSession({
			deck: {
				...deck,
				exercises: (note, type) =>
					deck.exercises(note, type).map((exercise) => ({
						...exercise,
						audio: `/${exercise.variant}.m4a`,
					})),
			},
			progress: replayLog(twice),
			today: TODAY,
		})
		expect(clipOf(session)).toBe("/v2.m4a")
		expect(clipsOf(session)).toEqual(["/v2.m4a", "/v1.m4a"])
	})

	it("lists the clip of each sentence a missed gap comes back as", () => {
		const deck = deckOf(1, { cloze: [1, 1, 1] })
		const stamp = { id: uuid(1), at: `${TODAY}T10:00:00.000Z`, day: TODAY }
		const miss = (session: Session) =>
			continueSession(
				submitAnswer(session, {
					typed: "",
					stamp,
					judge: finnishCards(deck).judge,
				}).session,
			)
		const heardAfter = (session: Session) =>
			clipOf(
				submitAnswer(session, {
					typed: "note-1",
					stamp,
					judge: finnishCards(deck).judge,
				}).session,
			)
		const opened = startSession({
			deck: {
				...deck,
				exercises: (note, type) =>
					deck.exercises(note, type).map((exercise) => ({
						...exercise,
						audio: `/${exercise.variant}.m4a`,
					})),
			},
			progress: upTo("cloze"),
			today: TODAY,
		})
		const once = miss(opened)
		const twice = miss(once)
		const heard = [opened, once, twice].map(heardAfter)

		expect(new Set(heard).size).toBe(3)
		expect(clipsOf(opened)).toEqual(expect.arrayContaining(heard))
	})

	it("lists each clip of the lesson once", () => {
		const { lesson } = lessonOf(nothing, 3)
		expect(clipOf(lesson.session)).toBe("/a.m4a")
		expect(clipsOf(lesson.session)).toEqual(["/a.m4a"])
	})
})
