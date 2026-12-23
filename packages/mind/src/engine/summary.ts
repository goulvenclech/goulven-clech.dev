import type { Deck } from "$src/deck/exercise"
import { daysSinceLesson, flameOf, type Flame } from "./flame"
import type { Progress } from "./progress"
import { buildQueue } from "./queue"

export interface LessonSummary {
	/** The pack's `Deck.id`. */
	deck: string
	/** Cards still to see today, those failed and not passed since included. */
	cardsLeft: number
	/** Nothing left to do today in this pack. */
	done: boolean
	/** `null` when there was never a lesson of this pack. */
	daysSinceLesson: number | null
}

export interface HomeSummary {
	flame: Flame
	/** One lesson per pack, in the order of `decks`. */
	lessons: readonly LessonSummary[]
}

export function homeSummary({
	decks,
	progress,
	today,
}: {
	decks: readonly Deck[]
	progress: Progress
	today: string
}): HomeSummary {
	return {
		flame: flameOf(progress, today),
		lessons: decks.map((deck) => {
			const cardsLeft = buildQueue({ deck, progress, today }).length
			return {
				deck: deck.id,
				cardsLeft,
				done: cardsLeft === 0,
				daysSinceLesson: daysSinceLesson(progress, deck.id, today),
			}
		}),
	}
}
