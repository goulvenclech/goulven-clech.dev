import type { LogEntry, ReviewEntry } from "$src/log/schema"

/**
 * The log as every reader must see it: reviews only, oldest first, with
 * corrections applied to their grade. The order depends on content alone, so
 * two devices holding the same entries replay the same history.
 */
export function foldReviews(log: readonly LogEntry[]): ReviewEntry[] {
	const corrected = new Set<string>()
	for (const entry of log)
		if (entry.kind === "correction") corrected.add(entry.corrects)

	return log
		.filter((entry) => entry.kind === "review")
		.map((review) => ({ review, at: sortableInstant(review.at) }))
		.sort((a, b) => compare(a.at, b.at) || compare(a.review.id, b.review.id))
		.map(({ review }) =>
			corrected.has(review.id) ? { ...review, grade: "good" } : review,
		)
}

/**
 * The schema only takes UTC but allows any precision, and "00Z" sorts after
 * "00.500Z". Without the Z, text order is time order.
 */
const sortableInstant = (at: string): string => at.slice(0, -1)

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
