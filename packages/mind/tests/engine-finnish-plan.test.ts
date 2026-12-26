import { expect, it } from "vitest"
import { addDays } from "$src/dates"
import {
	continueSession,
	gradeAnswer,
	replayLog,
	startSession,
	submitAnswer,
} from "$src/engine"
import type { LogEntry } from "$src/log/schema"
import { asRead, deckOf } from "./helpers/deck"
import { uuid } from "./helpers/log"

/**
 * Recorded with the engine as it was when Finnish was the only pack. A pack
 * added since must leave these lessons as they were, card for card.
 */
it("plans the Finnish lessons it always planned", () => {
	const deck = deckOf(40, { listen: [1, 2], cloze: [1, 2], whole: [3] })
	const log: LogEntry[] = []
	const plans = [0, 1, 2, 5, 9].map((offset) => {
		const day = addDays("2026-01-01", offset)
		let session = startSession({ deck, progress: replayLog(log), today: day })
		const plan = session.steps.map(({ exercise }) => {
			const { noteId, type, variant } = exercise
			return `${noteId.replace("note-", "")}${type[0]}${variant.replace("v", "")}`
		})
		while (session.phase.kind !== "done") {
			const { phase } = session
			if (phase.kind !== "test") {
				session = continueSession(session)
				continue
			}
			const at = `${day}T08:00:00.000Z`
			const stamp = { id: uuid(log.length + 1), at, day }
			const isMissed = log.length % 7 === 3
			const { exercise } = phase
			const answered =
				exercise.type === "listen"
					? gradeAnswer(session, {
							grade: isMissed ? "again" : "good",
							heard: "",
							ms: 5000,
							stamp,
						})
					: submitAnswer(session, {
							typed: isMissed ? "" : exercise.answer,
							ms: 5000,
							stamp,
							judge: asRead,
						})
			log.push(answered.entry)
			session = answered.session
			if (session.phase.kind === "feedback") session = continueSession(session)
		}
		return plan.join(" ")
	})
	expect(plans).toMatchInlineSnapshot(`
		[
		  "1l1 2l1 3l1 4l1 1l1 2l1 3l1 4l1 5l1 6l1 7l1 8l1 5l1 6l1 7l1 8l1 9l1 10l1 11l1 12l1 9l1 10l1 11l1 12l1 13l1 14l1 15l1 16l1 13l1 14l1 15l1 16l1 17l1 18l1 19l1 20l1 17l1 18l1 19l1 20l1",
		  "21l1 22l1 1w1 23l1 24l1 2w1 25l1 21l1 3w1 22l1 23l1 5w1 24l1 25l1 6w1 26l1 27l1 7w1 28l1 29l1 8w1 30l1 26l1 9w1 27l1 28l1 11w1 29l1 30l1 12w1 4l2 10l2 16l2",
		  "31l1 32l1 4w1 33l1 34l1 10w1 35l1 31l1 16w1 32l1 33l1 21w1 34l1 35l1 22w1 36l1 37l1 23w1 38l1 39l1 25w1 40l1 36l1 26w1 37l1 38l1 27w1 39l1 40l1 28w1 1l1 2l1 3l1 5l1 6l1 7l1 8l1 9l1 11l1 12l1 13l1 14l1 15l1 17l1 18l1 19l1 20l1 24l2",
		  "2w1 1l2 4l1 9w1 8l2 10l1 12w1 15l2 16l1 3w1 21l1 22l1 5w1 23l1 25l1 6w1 26l1 27l1 7w1 28l1 11w1 29l1 30l1 13w1 31l2 35l2 14w1 37l2 24l1 17w1 32l1 33l1 18w1 34l1 36l1 19w1 38l1 39l1 20w1 40l1",
		  "1w1 8w1 3c1 4w1 10w1 31l1 16w1 21w1 33l2 22w1 23w1 6c1 25w1 26w1 39l2 27w1 28w1 35l1 2w1 5w1 11c1 7w1 12w1 37l1 13w1 14w1 15l1 17w1 18w1 19w1 20w1 9w1 24w1 29w1 30w1 32w1 34w1 36w1 38w1 40w1",
		]
	`)
})
