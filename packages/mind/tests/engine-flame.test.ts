import { afterEach, describe, expect, it, vi } from "vitest"
import { localDay } from "$src/dates"
import { daysSinceLesson, flameOf } from "$src/engine/flame"
import { replayLog } from "$src/engine/progress"
import type { CardType } from "$src/deck/exercise"
import { correctionOf, review } from "./helpers/log"

afterEach(() => vi.unstubAllEnvs())

const flameAfter = (days: string[], today: string) =>
	flameOf(replayLog(days.map((day) => review(day))), today)

/** A review written by a device in `timeZone` at that instant. */
function reviewIn(timeZone: string, at: string, type: CardType = "write") {
	vi.stubEnv("TZ", timeZone)
	return review(localDay(new Date(at)), { at, type })
}

describe("flame", () => {
	it("is out before the first lesson", () => {
		expect(flameAfter([], "2026-01-10")).toEqual({ state: "out", streak: 0 })
	})

	it.each([
		["2026-01-03", "full", 3],
		["2026-01-04", "full", 3],
		["2026-01-05", "weakened", 3],
		["2026-01-06", "embers", 3],
		["2026-01-07", "out", 0],
		["2026-02-20", "out", 0],
	])("decays over missed days: on %s it is %s", (today, state, streak) => {
		const days = ["2026-01-01", "2026-01-02", "2026-01-03"]
		expect(flameAfter(days, today)).toEqual({ state, streak })
	})

	it("is revived by a lesson on the last day of embers", () => {
		expect(flameAfter(["2026-01-01", "2026-01-04"], "2026-01-04")).toEqual({
			state: "full",
			streak: 2,
		})
	})

	it("restarts at one once it went out", () => {
		const days = ["2026-01-01", "2026-01-02", "2026-01-06"]
		expect(flameAfter(days, "2026-01-06")).toEqual({ state: "full", streak: 1 })
	})

	it("counts lesson days, not lessons", () => {
		const days = ["2026-01-01", "2026-01-01", "2026-01-02"]
		expect(flameAfter(days, "2026-01-02").streak).toBe(2)
	})

	it("is fed by every type, and by failures", () => {
		const progress = replayLog([
			review("2026-01-01", { type: "listen" }),
			review("2026-01-02", { type: "cloze", grade: "again" }),
			review("2026-01-03", { type: "write" }),
		])
		expect(flameOf(progress, "2026-01-03").streak).toBe(3)
	})

	it("is not fed by a correction alone", () => {
		const first = review("2026-01-01")
		const late = correctionOf(first.id, {
			at: "2026-01-03T00:00:01.000Z",
			day: "2026-01-03",
		})
		expect(flameOf(replayLog([first, late]), "2026-01-03")).toEqual({
			state: "weakened",
			streak: 1,
		})
	})
})

describe("days as the learner lived them", () => {
	it("splits one evening at local midnight", () => {
		const before = reviewIn("Europe/Paris", "2026-01-05T22:59:00.000Z")
		const after = reviewIn("Europe/Paris", "2026-01-05T23:01:00.000Z")
		expect(flameOf(replayLog([before]), "2026-01-06").streak).toBe(1)
		expect(flameOf(replayLog([before, after]), "2026-01-06").streak).toBe(2)
	})

	it("keeps the day written in another time zone", () => {
		// 23:30 on the 5th in New York is already the 6th in Paris.
		const away = reviewIn("America/New_York", "2026-01-06T04:30:00.000Z")
		vi.stubEnv("TZ", "Europe/Paris")
		const today = localDay(new Date("2026-01-08T12:00:00.000Z"))
		expect(flameOf(replayLog([away]), today).state).toBe("embers")
	})

	it("stays full when today is earlier than the last lesson day", () => {
		const tokyo = reviewIn("Asia/Tokyo", "2026-01-05T16:00:00.000Z")
		expect(tokyo.day).toBe("2026-01-06")
		vi.stubEnv("TZ", "America/Los_Angeles")
		const today = localDay(new Date("2026-01-05T20:00:00.000Z"))
		expect(today).toBe("2026-01-05")
		const progress = replayLog([review("2026-01-05"), tokyo])
		expect(flameOf(progress, today)).toEqual({ state: "full", streak: 2 })
		expect(daysSinceLesson(progress, "write", today)).toBe(0)
	})

	it.each([
		["spring", ["2026-03-28T22:30:00Z", "2026-03-29T21:30:00Z"], "2026-03-30"],
		["autumn", ["2026-10-24T21:30:00Z", "2026-10-25T22:30:00Z"], "2026-10-26"],
	])("counts one day across the %s clock change", (_case, instants, today) => {
		const log = instants.map((at) => reviewIn("Europe/Paris", at))
		expect(flameOf(replayLog(log), today)).toEqual({ state: "full", streak: 2 })
	})

	it("joins the days of two devices into one run", () => {
		const phone = [review("2026-01-01"), review("2026-01-07")]
		const laptop = [review("2026-01-04"), review("2026-01-07")]
		expect(flameOf(replayLog(phone), "2026-01-07").streak).toBe(1)
		expect(flameOf(replayLog([...phone, ...laptop]), "2026-01-07").streak).toBe(
			3,
		)
	})
})

describe("days since a type's last lesson", () => {
	const progress = replayLog([
		review("2026-01-05", { type: "listen" }),
		review("2026-01-02", { type: "listen" }),
		review("2026-01-08", { type: "write" }),
	])

	it("looks at that type alone", () => {
		expect(daysSinceLesson(progress, "listen", "2026-01-08")).toBe(3)
		expect(daysSinceLesson(progress, "write", "2026-01-08")).toBe(0)
	})

	it("tells never from today", () => {
		expect(daysSinceLesson(progress, "cloze", "2026-01-08")).toBeNull()
	})
})
