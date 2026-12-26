import { afterEach, describe, expect, it, vi } from "vitest"
import { addDays } from "$src/dates"
import { replayLog } from "$src/engine/progress"
import {
	continueSession,
	createStamp,
	gradeAnswer,
	overruleAnswer,
	startSession,
	submitAnswer,
	type Session,
} from "$src/engine/session"
import type { CardType, Deck, Judgement } from "$src/deck/exercise"
import { logEntrySchema, type Grade, type LogEntry } from "$src/log/schema"
import { asRead, deckOf } from "./helpers/deck"
import { review, uuid } from "./helpers/log"

const TODAY = "2026-03-10"

let clock = 0
const stamp = (day = TODAY) => {
	clock++
	return {
		id: uuid(clock),
		at: new Date(Date.parse(`${day}T08:00:00Z`) + clock * 1000).toISOString(),
		day,
	}
}

const start = (log: LogEntry[] = [], deck: Deck = deckOf(3), today = TODAY) =>
	startSession({ deck, progress: replayLog(log), today })

/** Notes 1 to `count`, passed long enough ago to be due. */
const dueCards = (count: number, type: CardType = "write"): LogEntry[] =>
	Array.from({ length: count }, (_, index) =>
		review(addDays(TODAY, -5), { note: `note-${index + 1}`, type }),
	)

const shown = ({ phase }: Session): string =>
	"exercise" in phase ? `${phase.kind} ${phase.exercise.noteId}` : phase.kind

const feedbackOf = ({ phase }: Session) => {
	if (phase.kind !== "feedback") throw new Error(`in ${phase.kind}`)
	return phase.feedback
}

/** Grades or types the right answer (the note's id), or fails; moves on. */
function answer(session: Session, right = true): Session {
	const { phase } = session
	if (phase.kind !== "test") throw new Error(`in ${phase.kind}`)
	if (phase.exercise.type === "listen") {
		const grade = right ? "good" : "again"
		return gradeAnswer(session, { grade, stamp: stamp() }).session
	}
	const typed = right ? phase.exercise.noteId : "väärin"
	return continueSession(
		submitAnswer(session, { typed, stamp: stamp(), judge: asRead }).session,
	)
}

/** What the learner sees until the end, answering everything right. */
function playThrough(session: Session): string[] {
	const seen: string[] = []
	while (session.phase.kind !== "done") {
		seen.push(shown(session))
		session =
			session.phase.kind === "learn"
				? continueSession(session)
				: answer(session)
	}
	return seen
}

describe("a note's first card", () => {
	it("is shown with its answer, then tested once others went by", () => {
		expect(playThrough(start([], deckOf(4)))).toEqual([
			"learn note-1",
			"learn note-2",
			"learn note-3",
			"learn note-4",
			"test note-1",
			"test note-2",
			"test note-3",
			"test note-4",
		])
	})

	it("is tested on the very exercise it was shown with", () => {
		const session = start([], deckOf(1, { listen: [1, 1, 1] }))
		const tested = continueSession(session)
		expect(tested.phase).toEqual({ ...session.phase, kind: "test" })
	})

	it("logs nothing until it is tested", () => {
		// Leaving after the presentation leaves the card as new as before.
		const learnt = continueSession(start([], deckOf(1)))
		expect(shown(learnt)).toBe("test note-1")
		expect(shown(start([], deckOf(1)))).toBe("learn note-1")
	})
})

describe("a note's writing and sentence cards", () => {
	const heard = review(addDays(TODAY, -1), { note: "note-1", type: "listen" })
	const written = review(addDays(TODAY, -1), { note: "note-1", type: "write" })

	it.each([
		["write", [heard]],
		["cloze", [heard, written]],
	])("are tested cold: %s", (type, log) => {
		const { phase, total } = start(log, deckOf(1))
		expect(total).toBe(1)
		expect(phase).toMatchObject({ kind: "test", exercise: { type } })
	})
})

describe("a failed card", () => {
	it("returns three cards later, until it is passed once", () => {
		let session = start(dueCards(6), deckOf(6))
		const seen = [shown(session)]
		session = answer(session, false)
		while (session.phase.kind !== "done") {
			seen.push(shown(session))
			session = answer(session)
		}
		expect(seen).toEqual([
			"test note-1",
			"test note-2",
			"test note-3",
			"test note-4",
			"test note-1",
			"test note-5",
			"test note-6",
		])
	})

	it("returns where it keeps the types mixed", () => {
		const log = [
			...dueCards(12, "listen").slice(0, 6),
			...dueCards(12, "write").slice(6),
		]
		let session = start(log, deckOf(12))
		const types: string[] = []
		let answers = 0
		while (session.phase.kind !== "done") {
			if (session.phase.kind === "test") types.push(session.phase.exercise.type)
			session = answer(session, ++answers % 4 !== 0)
		}
		expect(types.length).toBeGreaterThan(12)
		expect(types.join(" ")).not.toMatch(
			/listen listen listen|write write write/,
		)
	})

	it("returns at once when it is the last one, as often as it takes", () => {
		let session = start(dueCards(1), deckOf(1))
		for (let attempt = 0; attempt < 3; attempt++) {
			session = answer(session, false)
			expect(shown(session)).toBe("test note-1")
			expect(session.passed).toBe(0)
		}
		session = answer(session)
		expect(session).toMatchObject({ total: 1, passed: 1 })
		expect(session.phase.kind).toBe("done")
	})

	it("returns with another variant when the note has one", () => {
		let session = start(dueCards(1, "cloze"), deckOf(1, { cloze: [1, 1] }))
		const variants: string[] = []
		for (let attempt = 0; attempt < 4; attempt++) {
			if (session.phase.kind !== "test") throw new Error("not testing")
			variants.push(session.phase.exercise.variant)
			session = answer(session, false)
		}
		// The review that made it due was on v1.
		expect(variants).toEqual(["v2", "v1", "v2", "v1"])
	})

	it("returns as the word alone when the sentence heard was missed", () => {
		const twice = [-90, -60].map((days) =>
			review(addDays(TODAY, days), { note: "note-1", type: "listen" }),
		)
		let session = start(twice, deckOf(1, { listen: [1, 3] }))
		const variants: string[] = []
		for (let attempt = 0; attempt < 3; attempt++) {
			if (session.phase.kind !== "test") throw new Error("not testing")
			variants.push(session.phase.exercise.variant)
			session = gradeAnswer(session, { grade: "again", stamp: stamp() }).session
		}
		expect(variants).toEqual(["v2", "v1", "v1"])
	})

	it("returns as the word alone in a lesson reopened after it was missed", () => {
		const heard = (days: number, variant: string, grade: Grade = "good") =>
			review(addDays(TODAY, days), {
				note: "note-1",
				type: "listen",
				variant,
				grade,
			})
		// Two words since the last sentence: without the miss, a sentence is due.
		const log = [
			heard(-90, "v1"),
			heard(-80, "v1"),
			heard(-60, "v2"),
			heard(-30, "v1"),
			heard(0, "v1", "again"),
		]
		const session = start(log, deckOf(1, { listen: [1, 3, 3] }))
		expect(session.phase).toMatchObject({
			kind: "test",
			exercise: { variant: "v1" },
		})
	})

	it("comes back in a lesson reopened the same day, among what was left", () => {
		const log = dueCards(30)
		const deck = deckOf(30)
		const { entry } = submitAnswer(start(log, deck), {
			typed: "väärin",
			stamp: stamp(),
			judge: asRead,
		})
		const reopened = playThrough(start([...log, entry], deck))
		expect(reopened).toHaveLength(30)
		expect(reopened).toContain(`test ${entry.note}`)
	})
})

describe("harder variants", () => {
	/** Tiers met by twenty cards after `grades`, one review a week. */
	const tiersAfter = (grades: readonly Grade[]): number[] => {
		const log = Array.from({ length: 20 }, (_, card) =>
			grades.map((grade, week) =>
				review(addDays("2025-01-01", week * 7), {
					note: `note-${card + 1}`,
					type: "cloze",
					grade,
				}),
			),
		).flat()
		const deck = deckOf(20, { cloze: [1, 1, 1, 2, 2, 3, 3] })
		let session = start(log, deck)
		const tiers = new Set<number>()
		while (session.phase.kind !== "done") {
			if (session.phase.kind === "test") tiers.add(session.phase.exercise.tier)
			session = answer(session)
		}
		return [...tiers].sort()
	}

	it("open as the card is passed, one tier at a time", () => {
		expect(tiersAfter(["good"])).toEqual([1, 2])
		expect(tiersAfter(["good", "good"])).toEqual([1, 2, 3])
	})

	it("stay closed while it is only failed", () => {
		expect(tiersAfter(["again", "again", "again"])).toEqual([1])
	})
})

describe("typed answers", () => {
	it("log every attempt as an entry the store accepts", () => {
		const first = submitAnswer(start(dueCards(1), deckOf(1)), {
			typed: "Note-1 ",
			ms: 5400.6,
			stamp: { id: uuid(1), at: `${TODAY}T08:00:00.000Z`, day: TODAY },
			judge: asRead,
		})
		expect(first.entry).toEqual({
			kind: "review",
			schemaVersion: 1,
			id: uuid(1),
			at: `${TODAY}T08:00:00.000Z`,
			day: TODAY,
			deck: "fi",
			note: "note-1",
			type: "write",
			variant: "v1",
			grade: "good",
			answer: "Note-1 ",
			ms: 5401,
		})
		expect(logEntrySchema.safeParse(first.entry).success).toBe(true)
	})

	it("show the gap to the canonical spelling", () => {
		const { session, entry } = submitAnswer(start(dueCards(1), deckOf(1)), {
			typed: "not-1",
			stamp: stamp(),
			judge: asRead,
		})
		expect(entry.grade).toBe("again")
		expect(feedbackOf(session)).toMatchObject({
			passed: false,
			canOverrule: true,
			comparison: {
				correct: false,
				diff: [
					{ kind: "same", text: "not" },
					{ kind: "missing", text: "e" },
					{ kind: "same", text: "-1" },
				],
			},
		})
	})

	it.each([
		["a pasted novel", "ä".repeat(5000), 10],
		["an hour away from the phone", "x", 9e9],
		["a clock that went back", "x", -50],
	])("still log after %s", (_case, typed, ms) => {
		const { entry } = submitAnswer(start(dueCards(1), deckOf(1)), {
			typed,
			ms,
			stamp: stamp(),
			judge: asRead,
		})
		expect(logEntrySchema.safeParse(entry).success).toBe(true)
	})

	it("date an answer after midnight on the new day", () => {
		const { entry } = submitAnswer(start(dueCards(1), deckOf(1)), {
			typed: "note-1",
			stamp: stamp(addDays(TODAY, 1)),
			judge: asRead,
		})
		expect(entry.day).toBe(addDays(TODAY, 1))
	})
})

describe("I was right", () => {
	const refused = () =>
		submitAnswer(start(dueCards(2), deckOf(2)), {
			typed: "synonyymi",
			stamp: stamp(),
			judge: asRead,
		})

	it("logs a correction of that review and stops the card from returning", () => {
		const { session, entry } = refused()
		const overruled = overruleAnswer(session, stamp())
		expect(overruled.entry).toMatchObject({
			kind: "correction",
			corrects: entry.id,
			grade: "good",
		})
		expect(logEntrySchema.safeParse(overruled.entry).success).toBe(true)
		expect(feedbackOf(overruled.session)).toMatchObject({
			passed: true,
			canOverrule: false,
		})

		const next = continueSession(overruled.session)
		expect(next.passed).toBe(1)
		expect(playThrough(next)).toEqual(["test note-2"])
	})

	it("leaves nothing to redo once replayed from the log", () => {
		const { session, entry } = refused()
		const { entry: correction } = overruleAnswer(session, stamp())
		const reopened = start([...dueCards(2), entry, correction], deckOf(2))
		expect(playThrough(reopened)).toEqual(["test note-2"])
	})

	it("is not offered for a right answer, an empty one, or twice", () => {
		const typing = (typed: string) =>
			submitAnswer(start(dueCards(1), deckOf(1)), {
				typed,
				stamp: stamp(),
				judge: asRead,
			}).session
		expect(feedbackOf(typing("note-1")).canOverrule).toBe(false)
		expect(feedbackOf(typing("  ")).canOverrule).toBe(false)
		const { session } = overruleAnswer(typing("x"), stamp())
		expect(() => overruleAnswer(session, stamp())).toThrow()
	})
})

describe("self-graded answers", () => {
	const listening = (count: number) =>
		start(dueCards(count, "listen"), deckOf(count))

	it("log the grade and go straight to the next card", () => {
		const { session, entry } = gradeAnswer(listening(2), {
			grade: "again",
			ms: 900,
			stamp: stamp(),
		})
		expect(entry).toMatchObject({ type: "listen", grade: "again", ms: 900 })
		expect(entry).not.toHaveProperty("answer")
		expect(logEntrySchema.safeParse(entry).success).toBe(true)
		expect(shown(session)).toBe("test note-2")
		expect(
			shown(gradeAnswer(session, { grade: "good", stamp: stamp() }).session),
		).toBe("test note-1")
	})

	it("keep what was heard beside the grade, which it never changes", () => {
		const { entry } = gradeAnswer(listening(1), {
			grade: "good",
			heard: "nothing like the word",
			stamp: stamp(),
		})
		expect(entry).toMatchObject({
			type: "listen",
			grade: "good",
			answer: "nothing like the word",
		})
		expect(logEntrySchema.safeParse(entry).success).toBe(true)
		const long = gradeAnswer(listening(1), {
			grade: "again",
			heard: "a".repeat(500),
			stamp: stamp(),
		}).entry
		expect(logEntrySchema.safeParse(long).success).toBe(true)
	})
})

describe("a session", () => {
	it("is done from the start when nothing is left today", () => {
		expect(
			start([review(TODAY, { note: "note-1", type: "listen" })], deckOf(1)),
		).toMatchObject({ total: 0, phase: { kind: "done" } })
	})

	it("never changes the state it is given", () => {
		const session = start(dueCards(2), deckOf(2))
		const before = structuredClone(session)
		answer(session, false)
		expect(session).toEqual(before)
	})

	it("refuses actions that do not fit the phase", () => {
		const grade = (session: Session) => () =>
			gradeAnswer(session, { grade: "good", stamp: stamp() })
		const type = (session: Session) => () =>
			submitAnswer(session, { typed: "x", stamp: stamp(), judge: asRead })

		const learning = start([], deckOf(1))
		expect(grade(learning)).toThrow()
		const listening = continueSession(learning)
		expect(() => continueSession(listening)).toThrow()
		expect(type(listening)).toThrow()
		expect(grade(start(dueCards(1), deckOf(1)))).toThrow()
	})
})

describe("createStamp", () => {
	afterEach(() => vi.unstubAllEnvs())

	it("keeps the instant in UTC and the day of the device", () => {
		vi.stubEnv("TZ", "Europe/Helsinki")
		expect(createStamp(new Date("2026-03-10T22:30:00Z"))).toMatchObject({
			at: "2026-03-10T22:30:00.000Z",
			day: "2026-03-11",
		})
		expect(createStamp().id).not.toBe(createStamp().id)
	})
})

describe("a blank that has grown", () => {
	/** The gap was filled twice, so the review that is due asks for more. */
	const twice = [-90, -60].map((days) =>
		review(addDays(TODAY, days), { note: "note-1", type: "cloze" }),
	)
	const deck = deckOf(1, { grown: [3] })
	const submit = (typed: string, verdict: Judgement) =>
		submitAnswer(start(twice, deck), {
			typed,
			stamp: stamp(),
			judge: () => verdict,
		})

	it("is what a gap card asks once enough was passed", () => {
		const { phase } = start(twice, deck)
		expect(phase).toMatchObject({
			kind: "test",
			exercise: { variant: "v1.0-2" },
		})
	})

	it.each<Judgement>([
		{ verdict: "exact" },
		{ verdict: "wording" },
		{ verdict: "word", slips: [] },
	])("passes on the pack's reading of it: $verdict", (verdict) => {
		const { session, entry } = submit("Minä olen note-1 nyt", verdict)
		expect(entry).toMatchObject({
			type: "cloze",
			variant: "v1.0-2",
			grade: "good",
			answer: "Minä olen note-1 nyt",
		})
		expect(logEntrySchema.safeParse(entry).success).toBe(true)
		expect(feedbackOf(session)).toMatchObject({
			passed: true,
			canOverrule: false,
			judgement: verdict,
		})
		expect(continueSession(session).phase.kind).toBe("done")
	})

	it.each<Judgement>([
		{ verdict: "missed", explanation: null },
		{ verdict: "open", why: "order" },
		{ verdict: "open", why: "sentence" },
	])("is refused until the learner says more: $verdict", (verdict) => {
		const { session, entry } = submit("Nyt olen note-1", verdict)
		expect(entry.grade).toBe("again")
		expect(feedbackOf(session)).toMatchObject({
			passed: false,
			canOverrule: true,
			judgement: verdict,
		})
		const overruled = overruleAnswer(session, stamp())
		expect(overruled.entry).toMatchObject({ corrects: entry.id, grade: "good" })
		expect(continueSession(overruled.session).phase.kind).toBe("done")
	})

	it("comes back as one word when it was missed", () => {
		const { session } = submit("", { verdict: "missed", explanation: null })
		expect(continueSession(session).phase).toMatchObject({
			kind: "test",
			exercise: { variant: "v1" },
		})
	})
})
