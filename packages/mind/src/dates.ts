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
