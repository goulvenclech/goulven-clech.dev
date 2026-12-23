import { expect, it } from "vitest"
import { addDays, daysBetween } from "$src/dates"
import {
	continueSession,
	gradeAnswer,
	homeSummary,
	overruleAnswer,
	replayLog,
	startSession,
	submitAnswer,
} from "$src/engine"
import type { CardType } from "$src/deck/exercise"
import { logEntrySchema, type LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { uuid } from "./helpers/log"

const DAYS = 100

/** A lesson a day for a season, one answer in seven wrong. */
it("keeps its promises over a hundred days of lessons", () => {
	const deck = deckOf(400, { cloze: [1, 1, 2, 3] })
	const log: LogEntry[] = []
	const lastVariant = new Map<string, string>()
	const startedOn = new Map<string, number>()
	let answers = 0

	for (let offset = 0; offset < DAYS; offset++) {
		const today = addDays("2026-01-01", offset)
		const stamp = () => ({
			id: uuid(log.length),
			at: new Date(
				Date.parse(`${today}T08:00:00Z`) + log.length * 10,
			).toISOString(),
			day: today,
		})
		let session = startSession({ deck, progress: replayLog(log), today })
		const typeOf = new Map<string, CardType>()
		let started = 0
		expect(session.total).toBeLessThanOrEqual(30)

		while (session.phase.kind !== "done") {
			const { phase } = session
			const { noteId, type, variant } = phase.exercise
			// One card per note, or one would give the other away.
			expect(typeOf.get(noteId) ?? type).toBe(type)
			typeOf.set(noteId, type)
			if (phase.kind !== "test") {
				session = continueSession(session)
				continue
			}
			if (!startedOn.has(`${noteId}:${type}`)) {
				startedOn.set(`${noteId}:${type}`, offset)
				started++
			}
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
		expect(typeOf.size).toBe(session.total)
		expect(session.passed).toBe(session.total)
		expect(started).toBeLessThanOrEqual(10)

		const { flame, lessons } = homeSummary({
			decks: [deck],
			progress: replayLog(log),
			today,
		})
		expect(flame).toEqual({
			state: "full",
			streak: daysBetween("2026-01-01", today) + 1,
		})
		expect(lessons[0].done).toBe(true)
	}

	const day = (note: string, type: CardType) =>
		startedOn.get(`${note}:${type}`) ?? DAYS
	for (const { id } of deck.notes.slice(0, 50)) {
		expect(day(id, "listen")).toBeLessThan(day(id, "write"))
		expect(day(id, "write")).toBeLessThan(day(id, "cloze"))
	}
	expect(log.every((entry) => logEntrySchema.safeParse(entry).success)).toBe(
		true,
	)
	// Under a second alone, several on a loaded machine.
}, 30_000)
