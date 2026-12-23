import { daysBetween } from "$src/dates"
import type { CardType } from "$src/deck/exercise"
import type { Progress } from "./progress"

export type FlameState = "full" | "weakened" | "embers" | "out"

export interface Flame {
	state: FlameState
	/** Lesson days in the current run; 0 once the flame is out. */
	streak: number
}

/** By days since the last lesson; yesterday is still full, today is not over. */
const STATES: readonly FlameState[] = ["full", "full", "weakened", "embers"]

/** Never negative: flying west can make today earlier than the last lesson. */
const daysSince = (day: string, today: string): number =>
	Math.max(0, daysBetween(day, today))

/** `null` when there was never a lesson of this type. */
export function daysSinceLesson(
	{ reviews }: Progress,
	type: CardType,
	today: string,
): number | null {
	let last: string | null = null
	for (const review of reviews)
		if (review.type === type && (last === null || review.day > last))
			last = review.day
	return last === null ? null : daysSince(last, today)
}

/** One flame for all of Mind: any review of any type feeds it. */
export function flameOf({ reviews }: Progress, today: string): Flame {
	const days = [...new Set(reviews.map(({ day }) => day))].sort().reverse()
	if (days.length === 0) return { state: "out", streak: 0 }
	const state = STATES[daysSince(days[0], today)] ?? "out"
	if (state === "out") return { state, streak: 0 }

	const breakAt = days.findIndex(
		(day, index) =>
			index > 0 && daysBetween(day, days[index - 1]) >= STATES.length,
	)
	return { state, streak: breakAt === -1 ? days.length : breakAt }
}
