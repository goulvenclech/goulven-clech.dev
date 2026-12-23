import { expect, it } from "vitest"
import { addDays, daysBetween } from "$src/dates"
import { CARD_TYPES } from "$src/deck/exercise"
import {
	continueSession,
	gradeAnswer,
	homeSummary,
	overruleAnswer,
	replayLog,
	startSession,
	submitAnswer,
} from "$src/engine"
import { logEntrySchema, type LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { uuid } from "./helpers/log"

/** Three lessons a day for a season, one answer in seven wrong. */
it("keeps its promises over a hundred days of lessons", () => {
	const deck = deckOf(400, { cloze: [1, 1, 2, 3] })
	const log: LogEntry[] = []
	const lastVariant = new Map<string, string>()
	let answers = 0

	for (let offset = 0; offset < 100; offset++) {
		const today = addDays("2026-01-01", offset)
		const stamp = () => ({
			id: uuid(log.length),
			at: new Date(
				Date.parse(`${today}T08:00:00Z`) + log.length * 10,
			).toISOString(),
			day: today,
		})
		for (const type of CARD_TYPES) {
			const progress = replayLog(log)
			let session = startSession({ deck, progress, type, today })
			const cards = new Set<string>()
			const learnt = new Set<string>()
			expect(session.total).toBeLessThanOrEqual(30)

			while (session.phase.kind !== "done") {
				const { phase } = session
				cards.add(phase.exercise.noteId)
				if (phase.kind === "learn") learnt.add(phase.exercise.noteId)
				if (phase.kind !== "test") {
					session = continueSession(session)
					continue
				}
				const { noteId, variant } = phase.exercise
				if (type === "cloze") {
					expect(variant).not.toBe(lastVariant.get(noteId))
					lastVariant.set(noteId, variant)
				}
				const right = ++answers % 7 !== 0
				if (type === "listen") {
					const grade = right ? "good" : "again"
					const graded = gradeAnswer(session, { grade, stamp: stamp() })
					log.push(graded.entry)
					session = graded.session
					continue
				}
				const typed = right ? noteId : "väärin"
				const answered = submitAnswer(session, { typed, stamp: stamp() })
				log.push(answered.entry)
				session = answered.session
				if (!right && answers % 2 === 0) {
					const overruled = overruleAnswer(session, stamp())
					log.push(overruled.entry)
					session = overruled.session
				}
			}
			expect(session.passed).toBe(session.total)
			expect(cards.size).toBe(session.total)
			expect(learnt.size).toBeLessThanOrEqual(10)
		}

		const { flame, lessons } = homeSummary({
			deck,
			progress: replayLog(log),
			today,
		})
		expect(flame).toEqual({
			state: "full",
			streak: daysBetween("2026-01-01", today) + 1,
		})
		expect(lessons.map(({ done }) => done)).toEqual([true, true, true])
	}
	expect(log.every((entry) => logEntrySchema.safeParse(entry).success)).toBe(
		true,
	)
	// Under a second alone, several on a loaded machine.
}, 30_000)
