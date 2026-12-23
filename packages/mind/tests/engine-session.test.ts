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
import type { CardType, Deck } from "$src/deck/exercise"
import { logEntrySchema, type Grade, type LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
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

const start = (
	log: LogEntry[] = [],
	deck: Deck = deckOf(3),
	type: CardType = "write",
	today = TODAY,
) => startSession({ deck, progress: replayLog(log), type, today })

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

/** Types the right answer (the note's id) or a wrong one, then moves on. */
function answer(session: Session, right = true): Session {
	const { phase } = session
	if (phase.kind !== "test") throw new Error(`in ${phase.kind}`)
	const typed = right ? phase.exercise.noteId : "väärin"
	return continueSession(
		submitAnswer(session, { typed, stamp: stamp() }).session,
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

describe("a new card", () => {
	it("is shown with its answer, then tested once others went by", () => {
		expect(playThrough(start([], deckOf(6)))).toEqual([
			"learn note-1",
			"learn note-2",
			"learn note-3",
			"learn note-4",
			"learn note-5",
			"test note-1",
			"test note-2",
			"test note-3",
			"test note-4",
			"test note-5",
			"learn note-6",
			"test note-6",
		])
	})

	it("is tested on the very exercise it was shown with", () => {
		const session = start([], deckOf(1, { cloze: [1, 1, 1] }), "cloze")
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

describe("a failed card", () => {
	it("returns a few cards later, until it is passed once", () => {
		let session = start(dueCards(7), deckOf(7))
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
			"test note-5",
			"test note-1",
			"test note-6",
			"test note-7",
		])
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
		let session = start(
			dueCards(1, "cloze"),
			deckOf(1, { cloze: [1, 1] }),
			"cloze",
		)
		const variants: string[] = []
		for (let attempt = 0; attempt < 4; attempt++) {
			if (session.phase.kind !== "test") throw new Error("not testing")
			variants.push(session.phase.exercise.variant)
			session = answer(session, false)
		}
		// The review that made it due was on v1.
		expect(variants).toEqual(["v2", "v1", "v2", "v1"])
	})

	it("comes back in a lesson reopened the same day, without new cards", () => {
		const log = dueCards(30)
		const deck = deckOf(60)
		const { entry } = submitAnswer(start(log, deck), {
			typed: "väärin",
			stamp: stamp(),
		})
		const reopened = start([...log, entry], deck)
		expect(reopened.total).toBe(30)
		expect(playThrough(reopened).at(-1)).toBe("test note-1")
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
		let session = start(log, deck, "cloze")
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
		})
		expect(logEntrySchema.safeParse(entry).success).toBe(true)
	})

	it("date an answer after midnight on the new day", () => {
		const { entry } = submitAnswer(start(dueCards(1), deckOf(1)), {
			typed: "note-1",
			stamp: stamp(addDays(TODAY, 1)),
		})
		expect(entry.day).toBe(addDays(TODAY, 1))
	})
})

describe("I was right", () => {
	const refused = () =>
		submitAnswer(start(dueCards(2), deckOf(2)), {
			typed: "synonyymi",
			stamp: stamp(),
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
			submitAnswer(start(dueCards(1), deckOf(1)), { typed, stamp: stamp() })
				.session
		expect(feedbackOf(typing("note-1")).canOverrule).toBe(false)
		expect(feedbackOf(typing("  ")).canOverrule).toBe(false)
		const { session } = overruleAnswer(typing("x"), stamp())
		expect(() => overruleAnswer(session, stamp())).toThrow()
	})
})

describe("self-graded answers", () => {
	const listening = (count: number) =>
		start(dueCards(count, "listen"), deckOf(count), "listen")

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
})

describe("a session", () => {
	it("is done from the start when nothing is left today", () => {
		expect(start([review(TODAY, { note: "note-1" })], deckOf(1))).toMatchObject(
			{ total: 0, phase: { kind: "done" } },
		)
	})

	it("never changes the state it is given", () => {
		const session = start(dueCards(2), deckOf(2))
		const before = structuredClone(session)
		answer(session, false)
		expect(session).toEqual(before)
	})

	it("refuses actions that do not fit the phase", () => {
		const learning = start([], deckOf(1))
		expect(() =>
			submitAnswer(learning, { typed: "x", stamp: stamp() }),
		).toThrow()
		const testing = continueSession(learning)
		expect(() => continueSession(testing)).toThrow()
		expect(() =>
			gradeAnswer(testing, { grade: "good", stamp: stamp() }),
		).toThrow()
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
