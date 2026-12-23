import { describe, expect, it } from "vitest"
import { clipTexts, compileDeck, parseDeckSources } from "$src/deck/compile"
import { openDeck } from "$src/deck/compiled"
import { CARD_TYPES } from "$src/deck/exercise"
import { finnishSources } from "$src/deck/finnish"
import {
	continueSession,
	gradeAnswer,
	replayLog,
	startSession,
	submitAnswer,
	type Stamp,
} from "$src/engine"
import { chooseExercise } from "$src/engine/variants"
import type { LogEntry } from "$src/log/schema"

const { entries, sentences } = clipTexts(parseDeckSources(finnishSources).notes)
const clips = Object.fromEntries(
	[...entries, ...sentences].map((text) => [text, "0123456789abcdef.m4a"]),
)
const deck = openDeck(
	compileDeck("fi", finnishSources, { voice: "test", clips }),
)

/** A card may repeat a sentence while its next tier is still locked. */
const TIERS = 4

describe("the Finnish deck in the engine", () => {
	it("passes every new card of ten lessons on the answer it gives", () => {
		const log: LogEntry[] = []
		const seen = new Set<string>()
		for (let day = 1; day <= 10; day++) {
			const today = `2027-01-${String(day).padStart(2, "0")}`
			const stamp = (): Stamp => ({
				id: `00000000-0000-4000-8000-${String(log.length).padStart(12, "0")}`,
				at: `${today}T08:00:00.000Z`,
				day: today,
			})
			let session = startSession({ deck, progress: replayLog(log), today })
			expect(session.total).toBeGreaterThanOrEqual(10)
			while (session.phase.kind !== "done") {
				const { kind, exercise } = session.phase
				if (kind !== "test") {
					session = continueSession(session)
					continue
				}
				const answered =
					exercise.type === "listen"
						? gradeAnswer(session, { grade: "good", stamp: stamp() })
						: submitAnswer(session, { typed: exercise.answer, stamp: stamp() })
				expect(answered.entry.grade).toBe("good")
				log.push(answered.entry)
				seen.add(`${exercise.noteId}:${exercise.type}`)
				session = answered.session
			}
		}
		expect(seen.size).toBe(100)
	})

	it("reaches every variant of a card", () => {
		for (const { id } of deck.notes)
			for (const type of CARD_TYPES) {
				const exercises = deck.exercises(id, type)
				const variants: string[] = []
				for (let passes = 0; passes < exercises.length + TIERS; passes++)
					variants.push(
						chooseExercise(exercises, {
							key: `fi/${id}:${type}`,
							passes,
							variants,
						}).variant,
					)
				expect(new Set(variants).size, `${id} ${type}`).toBe(exercises.length)
			}
	})
})
