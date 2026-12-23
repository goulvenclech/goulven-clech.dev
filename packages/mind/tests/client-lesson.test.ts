import { describe, expect, it, vi } from "vitest"
import { clipOf, clipsOf, createLesson, SETTLE_MS } from "$src/client/lesson"
import type { CardType } from "$src/deck/exercise"
import { startSession, type Progress } from "$src/engine"
import { replayLog } from "$src/engine/progress"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { review, uuid } from "./helpers/log"

const TODAY = "2026-03-10"
const YESTERDAY = "2026-03-09"

/** A lesson whose first card has been there long enough to take an answer. */
function lessonOf(progress: Progress, size?: number) {
	const opened = justOpened(progress, size)
	opened.wait()
	return opened
}

/** On a clock that only moves when told to. */
function justOpened(progress: Progress, size = 1) {
	let time = 0
	const entries: LogEntry[] = []
	const onChange = vi.fn()
	const lesson = createLesson({
		session: startSession({ deck: deckOf(size), progress, today: TODAY }),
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

	it("lists each clip of the lesson once", () => {
		const { lesson } = lessonOf(nothing, 3)
		expect(clipOf(lesson.session)).toBe("/a.m4a")
		expect(clipsOf(lesson.session)).toEqual(["/a.m4a"])
	})
})
