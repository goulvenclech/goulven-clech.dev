import { CARD_TYPES, type CardType, type Deck } from "$src/deck/exercise"
import { daysSinceLesson, flameOf, type Flame } from "./flame"
import type { Progress } from "./progress"
import { buildQueue } from "./queue"

export interface LessonSummary {
	type: CardType
	/** Cards still to see today, interrupted ones included. */
	cardsLeft: number
	/** Nothing left to do today for this type. */
	done: boolean
	/** `null` when there was never a lesson of this type. */
	daysSinceLesson: number | null
}

export interface HomeSummary {
	flame: Flame
	/** One per type, in `CARD_TYPES` order. */
	lessons: readonly LessonSummary[]
}

export function homeSummary(input: {
	deck: Deck
	progress: Progress
	today: string
}): HomeSummary {
	const { progress, today } = input
	return {
		flame: flameOf(progress, today),
		lessons: CARD_TYPES.map((type) => {
			const cardsLeft = buildQueue({ ...input, type }).length
			return {
				type,
				cardsLeft,
				done: cardsLeft === 0,
				daysSinceLesson: daysSinceLesson(progress, type, today),
			}
		}),
	}
}
