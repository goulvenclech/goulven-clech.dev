/**
 * A "day" is a calendar day stored as a YYYY-MM-DD string. Instants are only
 * turned into days where a review is written; everything after that is
 * date-only arithmetic, so history never shifts with travel or DST.
 */
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isDateString(value: unknown): value is string {
	if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false
	const [year, month, day] = value.split("-").map(Number)
	const date = new Date(Date.UTC(year, month - 1, day))
	// Date.UTC silently rolls over out-of-range parts (2026-02-30 → March 2).
	return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** The device's own calendar day: a lesson belongs to the learner's midnight. */
export function localDay(instant: Date): string {
	const year = String(instant.getFullYear()).padStart(4, "0")
	const month = String(instant.getMonth() + 1).padStart(2, "0")
	const day = String(instant.getDate()).padStart(2, "0")
	return `${year}-${month}-${day}`
}

const MS_PER_DAY = 86_400_000

/** Not `Date.parse`: a replay calls this for every review, and it is slower. */
const utcMidnight = (day: string): number =>
	Date.UTC(
		Number(day.slice(0, 4)),
		Number(day.slice(5, 7)) - 1,
		Number(day.slice(8)),
	)

export function addDays(day: string, count: number): string {
	return new Date(utcMidnight(day) + count * MS_PER_DAY)
		.toISOString()
		.slice(0, 10)
}

/** Signed day count from `from` to `to`; positive when `to` is later. */
export function daysBetween(from: string, to: string): number {
	return (utcMidnight(to) - utcMidnight(from)) / MS_PER_DAY
}
