import { addDays, daysBetween } from "$src/dates"
import type { CardType } from "$src/deck/exercise"
import { foldReviews } from "$src/log/reviews"
import type { Grade, LogEntry, ReviewEntry } from "$src/log/schema"
import { schedule, type Memory } from "./scheduler"

export interface TrackState {
	memory: Memory
	dueDay: string
	firstDay: string
	lastDay: string
	lastGrade: Grade
	passes: number
	/** `null` until the card is passed once. */
	firstPassDay: string | null
	/** Every variant reviewed, oldest first. */
	variants: readonly string[]
}

/** What the log says about one card. Recomputed, never stored. */
export interface Track extends TrackState {
	/**
	 * The card before its last day of reviews, `null` when it had none: what a
	 * day's lesson is planned from, whatever was answered since.
	 */
	earlier: TrackState | null
}

/** The card as `today` found it, `null` when it was still new. */
export const atDayStart = (
	track: Track | null,
	today: string,
): TrackState | null =>
	// A review dated ahead, by a clock that runs fast, waits for its own day.
	track?.lastDay === today ? track.earlier : track

export interface Progress {
	reviews: readonly ReviewEntry[]
	tracks: ReadonlyMap<string, Track>
}

export const cardKey = (deck: string, note: string, type: CardType): string =>
	`${deck}/${note}:${type}`

export function replayLog(log: readonly LogEntry[]): Progress {
	const reviews = foldReviews(log)
	const histories = new Map<string, ReviewEntry[]>()
	for (const review of reviews) {
		const key = cardKey(review.deck, review.note, review.type)
		const history = histories.get(key)
		if (history) history.push(review)
		else histories.set(key, [review])
	}
	const tracks = new Map<string, Track>()
	for (const [key, history] of histories) tracks.set(key, trackOf(history))
	return { reviews, tracks }
}

/**
 * `history` holds one card's reviews, oldest first, at least one. Only the
 * first attempt of a day moves the memory, as in FSRS's own benchmark for
 * models without short-term steps: they read each retry as another long-term
 * lapse, and a word missed three times one evening would return eight times
 * in the next month.
 */
function trackOf(history: readonly ReviewEntry[]): Track {
	const first = history[0]
	const lastDay = history[history.length - 1].day
	const lastDayStart = history.findIndex(({ day }) => day === lastDay)
	let earlier: TrackState | null = null
	let scheduledDay = first.day
	let { memory, interval } = schedule(null, first.grade, 0)
	const state = (reviews: readonly ReviewEntry[]): TrackState => {
		const last = reviews[reviews.length - 1]
		const passed = reviews.filter(({ grade }) => grade === "good")
		return {
			memory,
			dueDay: addDays(scheduledDay, interval),
			firstDay: first.day,
			lastDay: last.day,
			lastGrade: last.grade,
			passes: passed.length,
			firstPassDay: passed.length > 0 ? passed[0].day : null,
			variants: reviews.map(({ variant }) => variant),
		}
	}
	history.forEach(({ day, grade }, index) => {
		if (index === lastDayStart && index > 0)
			earlier = state(history.slice(0, index))
		const elapsed = daysBetween(scheduledDay, day)
		// Negative when flying west puts a later review on an earlier day.
		if (elapsed <= 0) return
		;({ memory, interval } = schedule(memory, grade, elapsed))
		scheduledDay = day
	})
	return { ...state(history), earlier }
}
