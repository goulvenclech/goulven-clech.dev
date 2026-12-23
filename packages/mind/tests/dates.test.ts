import { afterEach, describe, expect, it, vi } from "vitest"
import { addDays, daysBetween, isDateString, localDay } from "$src/dates"

afterEach(() => vi.unstubAllEnvs())

const dayIn = (timeZone: string, instant: string): string => {
	vi.stubEnv("TZ", timeZone)
	return localDay(new Date(instant))
}

describe("localDay", () => {
	it("changes at the device's midnight, not at UTC's", () => {
		expect(dayIn("Europe/Paris", "2026-12-22T22:59:59Z")).toBe("2026-12-22")
		expect(dayIn("Europe/Paris", "2026-12-22T23:00:00Z")).toBe("2026-12-23")
	})

	it("gives one instant a different day in two time zones", () => {
		const instant = "2026-12-23T22:30:00Z"
		expect(dayIn("Europe/Helsinki", instant)).toBe("2026-12-24")
		expect(dayIn("Europe/Paris", instant)).toBe("2026-12-23")
	})

	it.each([
		["spring, before midnight", "2026-03-28T22:59:59Z", "2026-03-28"],
		["spring, after midnight", "2026-03-28T23:00:00Z", "2026-03-29"],
		["the end of the 23-hour day", "2026-03-29T21:59:59Z", "2026-03-29"],
		["the day after it", "2026-03-29T22:00:00Z", "2026-03-30"],
		["autumn, after midnight", "2026-10-24T22:00:00Z", "2026-10-25"],
		["the end of the 25-hour day", "2026-10-25T22:59:59Z", "2026-10-25"],
		["the day after it", "2026-10-25T23:00:00Z", "2026-10-26"],
	])("holds across both clock changes: %s", (_case, instant, day) => {
		expect(dayIn("Europe/Paris", instant)).toBe(day)
	})

	it("writes days the schema accepts", () => {
		expect(isDateString(localDay(new Date("2026-01-02T12:00:00Z")))).toBe(true)
	})
})

describe("day arithmetic", () => {
	it.each(["Europe/Paris", "America/Los_Angeles", "Pacific/Auckland"])(
		"ignores the device's zone and its clock changes: %s",
		(timeZone) => {
			vi.stubEnv("TZ", timeZone)
			expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2)
			expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2)
			expect(addDays("2026-03-28", 2)).toBe("2026-03-30")
			expect(addDays("2026-10-24", 2)).toBe("2026-10-26")
		},
	)

	it("crosses years and counts backwards", () => {
		expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
		expect(daysBetween("2027-01-01", "2026-12-31")).toBe(-1)
		expect(daysBetween("2028-02-28", "2028-03-01")).toBe(2)
	})
})
