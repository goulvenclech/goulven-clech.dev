import { describe, expect, it } from "vitest"
import { cardKey, replayLog } from "$src/engine/progress"
import { schedule, type Memory } from "$src/engine/scheduler"
import type { Grade } from "$src/log/schema"
import { correctionOf, review, uuid } from "./helpers/log"

/** Reviews a card exactly when due; returns the interval after each grade. */
function intervals(grades: readonly Grade[]): number[] {
	let memory: Memory | null = null
	let elapsed = 0
	return grades.map((grade) => {
		const next = schedule(memory, grade, elapsed)
		memory = next.memory
		elapsed = next.interval
		return next.interval
	})
}

const trackOf = (log: Parameters<typeof replayLog>[0]) =>
	replayLog(log).tracks.get(cardKey("fi", "kauppa", "write"))!

// State is recomputed from the log, so a library update that moves these
// numbers would silently reschedule every card already learnt.
describe("FSRS-6 at 90 % retention", () => {
	it("spaces a card that is always passed", () => {
		expect(intervals(Array<Grade>(6).fill("good"))).toEqual([
			2, 11, 46, 163, 497, 1346,
		])
	})

	it("starts over slowly after a failure", () => {
		expect(intervals(["again", "good", "good", "good"])).toEqual([1, 2, 6, 17])
		expect(intervals(["good", "good", "again", "good", "good"])).toEqual([
			2, 11, 2, 5, 12,
		])
	})

	it("pins the memory itself, not only the rounded days", () => {
		const first = schedule(null, "good", 0)
		expect(first.memory.stability).toBeCloseTo(2.3065, 6)
		expect(schedule(first.memory, "good", 2).memory).toMatchInlineSnapshot(`
			{
			  "difficulty": 2.11121424,
			  "stability": 10.96433194,
			}
		`)
	})
})

describe("replayLog", () => {
	it("dates the next review from the stored day of the last one", () => {
		const track = trackOf([review("2026-01-01"), review("2026-01-03")])
		expect(track).toMatchObject({
			firstDay: "2026-01-01",
			lastDay: "2026-01-03",
			dueDay: "2026-01-14",
			passes: 2,
		})
	})

	it("schedules a card by its first attempt of the day alone", () => {
		const attempts = (["again", "again", "again", "good"] as const).map(
			(grade, index) =>
				review("2026-01-03", {
					grade,
					at: `2026-01-03T12:0${index}:00.000Z`,
				}),
		)
		const firstLesson = review("2026-01-01")
		const once = trackOf([firstLesson, attempts[0]])
		const retried = trackOf([firstLesson, ...attempts])
		expect(retried.memory).toEqual(once.memory)
		expect(retried.dueDay).toBe(once.dueDay)
		expect(retried).toMatchObject({ lastGrade: "good", passes: 2 })
	})

	it("takes the next day's attempt into account after a late failure", () => {
		const beforeMidnight = review("2026-01-01", { grade: "again" })
		const afterMidnight = review("2026-01-02")
		expect(trackOf([beforeMidnight, afterMidnight]).dueDay).toBe("2026-01-04")
	})

	it("counts the days between lessons, not the hours", () => {
		const evening = review("2026-01-01", { at: "2026-01-01T22:55:00.000Z" })
		const pastMidnight = review("2026-01-02", {
			at: "2026-01-01T23:05:00.000Z",
		})
		const nextNoon = review("2026-01-02", { at: "2026-01-02T12:00:00.000Z" })
		expect(trackOf([evening, pastMidnight]).memory).toEqual(
			trackOf([evening, nextNoon]).memory,
		)
	})

	it("survives a later review on an earlier day, after flying west", () => {
		const tokyo = review("2026-01-02", { at: "2026-01-01T16:00:00.000Z" })
		const paris = review("2026-01-01", { at: "2026-01-01T20:00:00.000Z" })
		const track = trackOf([paris, tokyo])
		expect(track.lastDay).toBe("2026-01-01")
		expect(track.dueDay).toBe("2026-01-04")
	})

	it("schedules a corrected failure exactly like a pass", () => {
		const failed = review("2026-01-01", { id: uuid(1), grade: "again" })
		const later = review("2026-01-04")
		expect(trackOf([failed, correctionOf(failed.id), later])).toEqual(
			trackOf([{ ...failed, grade: "good" }, later]),
		)
	})

	it("agrees on two devices that received the entries in another order", () => {
		const phone = [
			review("2026-01-01", { grade: "again" }),
			review("2026-01-03"),
		]
		const laptop = [
			review("2026-01-02"),
			review("2026-01-05", { grade: "again" }),
		]
		expect(replayLog([...phone, ...laptop])).toEqual(
			replayLog([...laptop.toReversed(), ...phone]),
		)
	})

	it("tracks each type, note and deck on its own", () => {
		const { tracks } = replayLog([
			review("2026-01-01", { type: "listen" }),
			review("2026-01-01", { type: "write", grade: "again" }),
			review("2026-01-01", { note: "talo" }),
			review("2026-01-01", { deck: "sv" }),
		])
		expect([...tracks.keys()].sort()).toEqual([
			"fi/kauppa:listen",
			"fi/kauppa:write",
			"fi/talo:write",
			"sv/kauppa:write",
		])
		expect(tracks.get("fi/kauppa:listen")!.lastGrade).toBe("good")
		expect(tracks.get("fi/kauppa:write")!.lastGrade).toBe("again")
	})
})
