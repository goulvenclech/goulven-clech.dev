import { expect, it } from "vitest"
import { addDays } from "$src/dates"
import { homeSummary, replayLog } from "$src/engine"
import { CARD_TYPES } from "$src/deck/exercise"
import type { LogEntry } from "$src/log/schema"
import { deckOf } from "./helpers/deck"
import { correctionOf, review, uuid } from "./helpers/log"

const REVIEWS = 50_000
const NOTES = 900

/** Years of lessons, 90 reviews a day, in the random order IndexedDB gives. */
function bigLog(): LogEntry[] {
	const log = Array.from({ length: REVIEWS }, (_, index): LogEntry => {
		const day = addDays("2024-01-01", Math.floor(index / 90))
		const seconds = String(index % 60).padStart(2, "0")
		const minutes = String(Math.floor((index % 90) / 60)).padStart(2, "0")
		return review(day, {
			// Scattered, as random ids are.
			id: uuid((index * 7919) % REVIEWS),
			at: `${day}T08:${minutes}:${seconds}.000Z`,
			note: `note-${(index % NOTES) + 1}`,
			type: CARD_TYPES[Math.floor(index / NOTES) % 3],
			grade: index % 9 === 0 ? "again" : "good",
		})
	})
	const corrections = log
		.filter((_, index) => index % 90 === 0)
		.map(({ id }) => correctionOf(id))
	return [...log, ...corrections].sort((a, b) => (a.id < b.id ? -1 : 1))
}

// About 75 ms on a laptop in 2026. The bound is loose on purpose: it catches a
// replay that turned quadratic, not a slow CI machine.
it("replays 50,000 reviews without being felt", () => {
	const log = bigLog()
	const deck = deckOf(NOTES)
	const start = performance.now()
	const progress = replayLog(log)
	const replayed = performance.now()
	homeSummary({ deck, progress, today: "2026-03-10" })
	const summarised = performance.now()

	expect(progress.reviews).toHaveLength(REVIEWS)
	expect(progress.tracks.size).toBe(NOTES * 3)
	console.info(
		`replay ${(replayed - start).toFixed(0)} ms, summary ${(summarised - replayed).toFixed(0)} ms`,
	)
	expect(summarised - start).toBeLessThan(1000)
})
