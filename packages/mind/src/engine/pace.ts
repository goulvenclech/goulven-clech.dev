import { wordsAsked } from "$src/deck/blank"
import type { CardType, Deck } from "$src/deck/exercise"
import type { ReviewEntry } from "$src/log/schema"
import { cardKey, type Progress } from "./progress"
import { isSentenceVariant } from "./variants"

/**
 * What a day's cards are sized for, in expected seconds. A lesson varies
 * around it: at 20 minutes, about one in a hundred goes past 23.
 */
export const LESSON_SECONDS = 20 * 60

/**
 * Assumed seconds, from the prompt to the answer. They need not be right:
 * `paceOf` measures how far the learner is from them.
 */
const ANSWER_SECONDS = {
	listen: 12,
	write: 11,
	cloze: 14,
	find: 8,
	name: 9,
	capital: 9,
	flag: 8,
} satisfies Record<CardType, number>
/** A sentence is heard, typed and read. */
const HEARD_SENTENCE_SECONDS = 25
/** Each word a gap asks for beyond the first. */
const EXTRA_WORD_SECONDS = 5
/** Reading a new note before it is asked. */
const PRESENTATION_SECONDS = 8
/** Reading a correction before the card comes back. */
const CORRECTION_SECONDS = 3
const MISS_RATE = { new: 0.15, known: 0.12 }
/** A missed card comes back until it is passed. */
const RETRY_PASS_RATE = 0.85

export interface PricedCard {
	type: CardType
	/** Never reviewed before that day. */
	isNew: boolean
	/** Shown with its answer before it is asked. */
	isPresented: boolean
	/** A listen card that plays a sentence. */
	isSentence: boolean
	/** How many the answer has: more than one in a blank that has grown. */
	words: number
}

/** What a card is expected to take in a lesson, its misses included. */
export function expectedSeconds({
	type,
	isNew,
	isPresented,
	isSentence,
	words,
}: PricedCard): number {
	const presentation = isPresented ? PRESENTATION_SECONDS : 0
	const answer = isSentence
		? HEARD_SENTENCE_SECONDS
		: ANSWER_SECONDS[type] + (words - 1) * EXTRA_WORD_SECONDS
	// A missed card comes back as its word alone.
	const retry = CORRECTION_SECONDS + ANSWER_SECONDS[type]
	const misses = isNew ? MISS_RATE.new : MISS_RATE.known
	return presentation + answer + (misses * retry) / RETRY_PASS_RATE
}

const LESSON_DAYS = 14
/** Weighs as much as ten minutes of lessons at the assumed pace. */
const PRIOR_SECONDS = 600
/** A longer wait between two answers is time spent elsewhere. */
const PAUSE_SECONDS = 120
const SLOWEST = 2
const FASTEST = 0.5

/**
 * How long the learner takes against the assumed seconds: 1.2 is a fifth
 * slower. Read from the pack's last lesson days before `today`, so that
 * answering never changes the day's cards. The prior holds it near 1 until
 * there are lessons to read, and two weeks of them keep one odd day from
 * moving the next lesson by more than a few cards.
 */
export function paceOf(progress: Progress, deck: Deck, today: string): number {
	let active = PRIOR_SECONDS
	let expected = PRIOR_SECONDS
	const introduced = new Map(
		deck.notes.map((note) => [note.id, note.introduced]),
	)
	for (const lesson of lastLessons(progress.reviews, deck.id, today)) {
		// An entry without its time says nothing of the lesson's length.
		if (lesson.some(({ ms }) => ms === undefined)) continue
		const asked = new Set<string>()
		lesson.forEach((review, index) => {
			active += activeSeconds(review, lesson[index - 1])
			const { note, type, variant, day } = review
			const key = cardKey(deck.id, note, type)
			if (asked.has(key)) return
			asked.add(key)
			const isNew = progress.tracks.get(key)?.firstDay === day
			expected += expectedSeconds({
				type,
				isNew,
				isPresented: isNew && !!introduced.get(note)?.includes(type),
				isSentence:
					type === "listen" &&
					isSentenceVariant(deck.exercises(note, type), variant),
				words: wordsAsked(variant),
			})
		})
	}
	return Math.min(SLOWEST, Math.max(FASTEST, active / expected))
}

/**
 * The time from the answer before to this one covers all there is between
 * two cards. After a pause, or on the day's first card, only the answer's own
 * time is known.
 */
function activeSeconds(
	review: ReviewEntry,
	previous: ReviewEntry | undefined,
): number {
	if (previous) {
		const gap = (Date.parse(review.at) - Date.parse(previous.at)) / 1000
		if (gap > 0 && gap <= PAUSE_SECONDS) return gap
	}
	return Math.min((review.ms ?? 0) / 1000, PAUSE_SECONDS)
}

/** The pack's reviews of its last lesson days before `today`, oldest first. */
function lastLessons(
	reviews: readonly ReviewEntry[],
	deck: string,
	today: string,
): ReviewEntry[][] {
	const lessons = new Map<string, ReviewEntry[]>()
	for (let index = reviews.length - 1; index >= 0; index--) {
		const review = reviews[index]
		if (review.deck !== deck || review.day >= today) continue
		const lesson = lessons.get(review.day)
		if (lesson) lesson.push(review)
		else if (lessons.size === LESSON_DAYS) break
		else lessons.set(review.day, [review])
	}
	return [...lessons.values()].map((lesson) => lesson.reverse())
}
