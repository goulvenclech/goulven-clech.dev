import { Rating } from "ts-fsrs"
import { FSRS6_DEFAULT_WEIGHTS, FSRS6Model } from "ts-fsrs/models/fsrs-6"
import type { Grade } from "$src/log/schema"

/**
 * The only module that knows FSRS. It uses the bare FSRS-6 model rather than
 * `DefaultScheduler`, whose monotonic-interval policy keeps Good at least a
 * day above Hard: with two buttons there is no Hard, and it would stretch a
 * first Good from 2 days to 3. The bare model also has no fuzz and no steps,
 * so replaying a log always gives the same dates.
 */
const DESIRED_RETENTION = 0.9

const model = FSRS6Model.create({
	config: {
		weights: [...FSRS6_DEFAULT_WEIGHTS],
		enableShortTerm: false,
		numRelearningSteps: 0,
	},
})

const RATINGS = { again: Rating.Again, good: Rating.Good } as const

export interface Memory {
	stability: number
	difficulty: number
}

export interface Scheduled {
	memory: Memory
	/** Whole days until recall is expected to fall to 90 %; at least 1. */
	interval: number
}

/** `memory` is `null` for a card's first review. */
export function schedule(
	memory: Memory | null,
	grade: Grade,
	elapsedDays: number,
): Scheduled {
	const next = model.step({
		memoryState: memory,
		rating: RATINGS[grade],
		elapsedDays,
	})
	return { memory: next, interval: model.nextInterval(next, DESIRED_RETENTION) }
}
